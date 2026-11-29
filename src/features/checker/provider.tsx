"use client";

/**
 * M4 checker — the whole screen's state.
 *
 * One provider, one context, `useState` only (the house pattern from `features/vault`). The
 * state machine mirrors the vanilla screen exactly: the editor keeps its draft across views,
 * a submitted check is an immutable snapshot, and every user-visible failure keeps the text
 * the user typed.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { createSummaryModel } from "@/lib/scam-checker/ui/public/summary.js";

import { loadConfig as fetchConfig, loadAccess, loadHistory, postCheck } from "./http";
import type { ConfigResult } from "./http";
import {
  HISTORY_LIMIT,
  SENDER_MAX,
  historyEntryFor,
  historyEntryFromServer,
  inputCap,
  isAnalysedOutcome,
  readHistory,
  summaryInstantFor,
  writeHistory,
  type CheckerConfig,
  type CheckerView,
  type HistoryEntry,
  type PlanState,
  type SessionState,
  type SubmittedCheck,
} from "./model";

export type FocusTarget = "textarea" | "sender" | "alert" | "heading";

export interface InputOptions {
  focus?: FocusTarget;
  fieldError?: string | null;
  senderError?: string | null;
  formError?: string | null;
  /**
   * A next step offered beside a form alert. `"pricing"` appears only for `access-blocked`: a
   * signed-in caller with no valid plan is told what to do instead of being left at a wall
   * (28 Nov 2026 — checks now require an account, so this is the first thing a new user hits).
   */
  formAction?: "pricing" | null;
}

interface CheckerContextValue {
  config: CheckerConfig | null;
  configLoading: boolean;
  text: string;
  sender: string;
  busy: boolean;
  view: CheckerView;
  history: HistoryEntry[];
  check: SubmittedCheck | null;
  fieldError: string | null;
  senderError: string | null;
  formError: string | null;
  /** Next-step action rendered beside the form alert; `null` means the alert stands alone. */
  formAction: "pricing" | null;
  /** Focus request; `nonce` makes two identical requests distinguishable. */
  focus: { target: FocusTarget; nonce: number } | null;
  printSummary: string;
  setText: (value: string) => void;
  setSender: (value: string) => void;
  setPrintSummary: (value: string) => void;
  dismissFieldError: () => void;
  dismissSenderError: () => void;
  submit: () => void;
  retryConfig: () => void;
  showInput: (options?: InputOptions) => void;
  showHistory: () => void;
  clearHistory: () => void;
  /** Whether a verified session is present (server history) vs the tab-session list. */
  /**
   * Whether the SERVER has identified a caller (29 Nov 2026). Set by either authenticated read —
   * `/api/history` OR `/api/subscription` — because `/api/history` answers **403** to a signed-in
   * caller with no readable entitlement, and that must not be mistaken for "signed out".
   */
  signedIn: boolean;
  /** Where the visible history list came from — labels only, never an identity claim. */
  historySource: "server" | "tab";
  /**
   * Sign-in state as the SERVER reports it (28 Nov 2026). `"unknown"` while the probe is in flight,
   * `"out"` only when the server answered 401 — the one state that shows the gate.
   */
  session: SessionState;
  /**
   * Whether the signed-in caller may run a check, from `GET /api/subscription` (29 Nov 2026).
   * `"blocked"` sends them to the plans page before a message is written; `"unknown"` never gates.
   */
  plan: PlanState;
  /** Cap in force right now (configured value, or the documented fallback). */
  cap: number;
}

const CheckerContext = createContext<CheckerContextValue | null>(null);

const CONNECT_FAILED = "We couldn’t reach the checking service or read its response. Your message is still here. Please try again.";
/** The route's own refusal wording (`ACCESS_BLOCKED_MESSAGE`), not a transport claim. */
const ACCESS_BLOCKED = "A currently valid plan or trial is required to run a check.";
/** `usage-unavailable` from the durable gate: the count could not be confirmed, so nothing ran. */
const USAGE_UNAVAILABLE = "Your plan usage could not be confirmed just now, so this check was not started. Please try again in a moment.";
export const CONFIG_UNAVAILABLE_MESSAGE = "We couldn’t load the checking service. Try connecting again before submitting your message.";

export function CheckerProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<CheckerConfig | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [text, setTextState] = useState("");
  const [sender, setSenderState] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<CheckerView>("input");
  // History lives in session storage, which does not exist during SSR. The server render reports
  // an empty list and the first client render renders the input screen, so the initializer cannot
  // cause a hydration mismatch.
  const [history, setHistory] = useState<HistoryEntry[]>(readHistory);
  // Signed-in callers read their retained server history; anonymous callers keep the tab-session
  // list. Resolved in an effect so the first client render matches the server render.
  const [signedIn, setSignedIn] = useState(false);
  // Where the visible list came from. `server` only when `/api/history` actually returned rows, so
  // the screen never labels a tab-session list as the account's.
  const [historySource, setHistorySource] = useState<"server" | "tab">("tab");
  // Server-verified session state (28 Nov 2026). A check now requires an account, so the screen
  // must know before offering the editor; `"out"` is set only by a server 401, never guessed.
  const [session, setSession] = useState<SessionState>("unknown");
  // Plan state (29 Nov 2026): a signed-in caller with no active plan learns it here rather than
  // after submitting. Server-resolved, so `"unknown"` never hides the editor on a guess.
  const [plan, setPlan] = useState<PlanState>("unknown");
  const [check, setCheck] = useState<SubmittedCheck | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [senderError, setSenderError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formAction, setFormAction] = useState<"pricing" | null>(null);
  const [focus, setFocus] = useState<{ target: FocusTarget; nonce: number } | null>(null);
  const [printSummary, setPrintSummary] = useState("");
  const focusNonce = useRef(0);
  const configRequest = useRef<AbortController | null>(null);

  // History lives in session storage, which does not exist during SSR. Loading it in an
  // effect keeps the first client render identical to the server render.

  const requestFocus = useCallback((target: FocusTarget) => {
    focusNonce.current += 1;
    setFocus({ target, nonce: focusNonce.current });
  }, []);

  /** Apply one config response. Split out so the mount effect never sets state synchronously. */
  const applyConfig = useCallback((result: ConfigResult) => {
    setConfig(result.ok ? result.config : null);
    setConfigLoading(false);
    // A successful retry clears the stale "we couldn't connect" alert; a failed one leaves the
    // derived alert in place.
    if (result.ok) setFormError(null);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    configRequest.current = controller;
    void fetchConfig(controller.signal).then((result) => {
      if (!controller.signal.aborted) applyConfig(result);
    });
    return () => controller.abort();
  }, [applyConfig]);

  /** Replace the displayed list with the signed-in caller's retained server history. */
  const refreshServerHistory = useCallback(async () => {
    const result = await loadHistory();
    if (result.ok) {
      setHistory(result.entries.map(historyEntryFromServer).slice(0, HISTORY_LIMIT));
      setHistorySource("server");
    }
  }, []);

  // Resolve the session once on mount, from the SERVER's answer rather than a client token: the
  // history route is 401 for an anonymous caller and 200 for a verified one, so its status is the
  // trustworthy signal (28 Nov 2026). An ambiguous failure keeps the editor; the check route still
  // refuses an anonymous submit with 401.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Both probes at once. `/api/history` alone is not a session signal: it refuses a signed-in
      // caller who has no active plan with 403 (ACCESS_BLOCKED_MESSAGE), so trusting it made a
      // logged-in, unplanned user look anonymous — the nav offered "Sign in" and the plan probe
      // never ran, so the no-plan redirect never fired (reported from production, 29 Nov 2026).
      const [history, access] = await Promise.all([loadHistory(), loadAccess()]);
      if (cancelled) return;

      if (history.ok || access.ok) {
        setSession("in");
        setSignedIn(true);
        if (history.ok) {
          setHistory(history.entries.map(historyEntryFromServer).slice(0, HISTORY_LIMIT));
          setHistorySource("server");
        }
        setPlan(access.ok ? (access.canRunCheck ? "active" : "blocked") : "unknown");
        return;
      }

      // Only an explicit refusal by BOTH routes means nobody is signed in. Anything else is a
      // failed read: decide nothing, keep the editor, and let the check route refuse honestly.
      const refused = history.status === 401 || access.status === 401;
      setSession(refused ? "out" : "unknown");
      setSignedIn(false);
      setPlan("unknown");
      if (refused) setHistorySource("tab");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const showInput = useCallback(
    (options: InputOptions = {}) => {
      setView("input");
      setPrintSummary("");
      setFieldError(options.fieldError ?? null);
      setSenderError(options.senderError ?? null);
      setFormError(options.formError ?? null);
      setFormAction(options.formError ? (options.formAction ?? null) : null);
      if (options.focus) requestFocus(options.focus);
    },
    [requestFocus],
  );

  const showHistory = useCallback(() => {
    setView("history");
    setPrintSummary("");
  }, []);

  const setText = useCallback((value: string) => {
    setTextState(value);
    setFieldError(null);
  }, []);

  const setSender = useCallback((value: string) => {
    setSenderState(value);
    setSenderError(null);
  }, []);

  const dismissFieldError = useCallback(() => setFieldError(null), []);
  const dismissSenderError = useCallback(() => setSenderError(null), []);

  const clearHistory = useCallback(() => {
    setHistory(writeHistory([]));
  }, []);

  const cap = inputCap(config);

  const submit = useCallback(() => {
    if (busy || config === null) return;
    if (sender.length > SENDER_MAX) {
      showInput({ focus: "sender", senderError: "Shorten sender information to 254 characters or fewer." });
      return;
    }
    const submittedText = text;
    if (submittedText.trim().length === 0 || submittedText.length > cap) {
      showInput({
        focus: "textarea",
        fieldError:
          submittedText.trim().length === 0
            ? "Paste a message before checking."
            : `Shorten your message to ${cap.toLocaleString("en-US")} characters or fewer.`,
      });
      return;
    }

    setBusy(true);
    setFormError(null);
    setFieldError(null);
    setSenderError(null);

    void postCheck(submittedText, sender.trim()).then((result) => {
      if (!result.ok) {
        setBusy(false);
        if (result.status === 401) {
          // The session ended between load and submit. The screen redirects to sign-in from the
          // `out` state; the typed text cannot follow it, and it is deliberately never stored.
          setSession("out");
          setSignedIn(false);
          setPlan("unknown");
          return;
        }
        if (result.status === 403) {
          // `gateRequestAccess` answers 403 for a signed-in caller with no valid plan or trial
          // (`ACCESS_BLOCKED_MESSAGE`). That is the plan refusal, not a transport failure: drive
          // the same redirect instead of claiming the service was unreachable (reported live 29 Nov).
          setPlan("blocked");
          showInput({ focus: "alert", formError: ACCESS_BLOCKED });
          return;
        }
        if (result.status === 503) {
          // `usage-unavailable`: the counting layer could not confirm the plan usage, so the check
          // was refused rather than run uncounted. Say exactly that.
          showInput({ focus: "alert", formError: USAGE_UNAVAILABLE });
          return;
        }
        showInput({ focus: "alert", formError: CONNECT_FAILED });
        return;
      }
      const payload = result.payload;
      if (payload.outcome.kind === "rejected") {
        setBusy(false);
        const invalid = payload.outcome.reason === "invalid-input";
        // A blocked access is not the user's typing mistake: name the next step. The checker needs a
        // plan or trial, and the control that starts one lives on /pricing.
        const blocked = payload.outcome.reason === "access-blocked";
        showInput(
          invalid
            ? { focus: "textarea", fieldError: payload.outcome.message }
            : { focus: "alert", formError: payload.outcome.message, formAction: blocked ? "pricing" : null },
        );
        return;
      }
      if (!isAnalysedOutcome(payload.outcome)) {
        setBusy(false);
        showInput({ focus: "alert", formError: CONNECT_FAILED });
        return;
      }

      // The snapshot is what the result view renders; later edits to the editor never reach it.
      const submitted: SubmittedCheck = {
        text: submittedText,
        payload,
        summary: createSummaryModel(payload, submittedText, summaryInstantFor(payload)),
      };
      if (signedIn) {
        // The server persisted the completed check under the verified subject; show the retained
        // account history rather than a local copy.
        void refreshServerHistory();
      } else {
        const entry = historyEntryFor(payload, submittedText, Date.now());
        setHistory((previous) => writeHistory([entry, ...previous].slice(0, HISTORY_LIMIT)));
        setHistorySource("tab");
      }
      setCheck(submitted);
      setBusy(false);
      setView("result");
      setPrintSummary("");
      requestFocus("heading");
    });
  }, [busy, cap, config, refreshServerHistory, requestFocus, sender, showInput, signedIn, text]);

  const retryConfig = useCallback(() => {
    setFieldError(null);
    setSenderError(null);
    setFormError(null);
    setConfigLoading(true);
    configRequest.current?.abort();
    const controller = new AbortController();
    configRequest.current = controller;
    void fetchConfig(controller.signal).then((result) => {
      if (!controller.signal.aborted) applyConfig(result);
    });
  }, [applyConfig]);

  const value = useMemo<CheckerContextValue>(
    () => ({
      config,
      configLoading,
      text,
      sender,
      busy,
      view,
      history,
      signedIn,
      historySource,
      session,
      plan,
      check,
      fieldError,
      senderError,
      formError,
      formAction,
      focus,
      printSummary,
      setText,
      setSender,
      setPrintSummary,
      dismissFieldError,
      dismissSenderError,
      submit,
      retryConfig,
      showInput,
      showHistory,
      clearHistory,
      cap,
    }),
    [
      busy,
      cap,
      check,
      clearHistory,
      config,
      configLoading,
      dismissFieldError,
      dismissSenderError,
      fieldError,
      focus,
      formAction,
      formError,
      history,
      signedIn,
      historySource,
      plan,
      printSummary,
      retryConfig,
      sender,
      senderError,
      session,
      setSender,
      setText,
      showHistory,
      showInput,
      submit,
      text,
      view,
    ],
  );

  return <CheckerContext.Provider value={value}>{children}</CheckerContext.Provider>;
}

export function useChecker(): CheckerContextValue {
  const context = useContext(CheckerContext);
  if (!context) throw new Error("CheckerProvider is missing");
  return context;
}
