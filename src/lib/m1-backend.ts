import crypto from "node:crypto";
import { eventNames, type EventName } from "../features/landing/events.ts";
import { safeReferral } from "../features/landing/model.ts";

export const HANDOFF_MAX_WINDOW_MS = 30 * 60 * 1000;
const ALLOWED_INTERESTS = ["messages", "passwords", "both"] as const;
const ALLOWED_PLACEMENTS = ["header", "hero", "footer"] as const;
const ALLOWED_VARIANTS = ["A", "B"] as const;

export type Interest = (typeof ALLOWED_INTERESTS)[number];

export interface ValidM1Handoff {
  version: 1;
  source: "module-01";
  onboardingCompleted: true;
  interest: Interest;
  referral: string | null;
  createdAt: number;
  expiresAt: number;
}

export interface ValidM1Event {
  version: 1;
  name: EventName;
  step: 1 | 2 | 3 | null;
  variant: "A" | "B" | null;
  placement: "header" | "hero" | "footer" | null;
  hasReferral: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Defensive server validation for `scamshield.m1.handoff.v1` payloads sent after signup/login.
 * Rejects unknown fields, expired records, future timestamps, and non-allowlisted values.
 */
export function parseM1Handoff(raw: unknown, now = Date.now()): ValidM1Handoff | null {
  if (!isPlainRecord(raw)) return null;
  const expectedKeys = [
    "version",
    "source",
    "onboardingCompleted",
    "interest",
    "referral",
    "createdAt",
    "expiresAt",
  ];
  const keys = Object.keys(raw);
  if (keys.length !== expectedKeys.length || !expectedKeys.every((k) => k in raw)) {
    return null;
  }
  if (raw.version !== 1 || raw.source !== "module-01" || raw.onboardingCompleted !== true) {
    return null;
  }
  if (typeof raw.interest !== "string" || !ALLOWED_INTERESTS.includes(raw.interest as Interest)) {
    return null;
  }
  if (raw.referral !== null && safeReferral(raw.referral) === null) {
    return null;
  }
  if (
    typeof raw.createdAt !== "number" ||
    typeof raw.expiresAt !== "number" ||
    !Number.isFinite(raw.createdAt) ||
    !Number.isFinite(raw.expiresAt)
  ) {
    return null;
  }
  if (raw.createdAt > now + 60_000) return null;
  if (raw.expiresAt <= raw.createdAt || raw.expiresAt - raw.createdAt > HANDOFF_MAX_WINDOW_MS) {
    return null;
  }
  if (raw.expiresAt <= now) return null;

  return {
    version: 1,
    source: "module-01",
    onboardingCompleted: true,
    interest: raw.interest as Interest,
    referral: raw.referral === null ? null : (raw.referral as string),
    createdAt: raw.createdAt,
    expiresAt: raw.expiresAt,
  };
}

/**
 * Strict allowlist parser for M1 anonymous funnel events (`X-02` / `M1-06`).
 * Rejects any unexpected field so PII, answers, referral codes, or URLs cannot enter storage.
 */
export function parseM1Event(raw: unknown): ValidM1Event | null {
  if (!isPlainRecord(raw)) return null;
  const allowedTop = ["version", "name", "timestamp", "context"];
  for (const key of Object.keys(raw)) {
    if (!allowedTop.includes(key)) return null;
  }
  if (raw.version !== 1) return null;
  if (typeof raw.name !== "string" || !eventNames.includes(raw.name as EventName)) {
    return null;
  }

  let step: 1 | 2 | 3 | null = null;
  let variant: "A" | "B" | null = null;
  let placement: "header" | "hero" | "footer" | null = null;
  let hasReferral = false;

  if (raw.context !== undefined) {
    if (!isPlainRecord(raw.context)) return null;
    const allowedCtx = ["step", "variant", "placement", "referral"];
    for (const key of Object.keys(raw.context)) {
      if (!allowedCtx.includes(key)) return null;
    }
    if (raw.context.step !== undefined) {
      if (raw.context.step !== 1 && raw.context.step !== 2 && raw.context.step !== 3) {
        return null;
      }
      step = raw.context.step;
    }
    if (raw.context.variant !== undefined) {
      if (
        typeof raw.context.variant !== "string" ||
        !ALLOWED_VARIANTS.includes(raw.context.variant as "A" | "B")
      ) {
        return null;
      }
      variant = raw.context.variant as "A" | "B";
    }
    if (raw.context.placement !== undefined) {
      if (
        typeof raw.context.placement !== "string" ||
        !ALLOWED_PLACEMENTS.includes(raw.context.placement as "header" | "hero" | "footer")
      ) {
        return null;
      }
      placement = raw.context.placement as "header" | "hero" | "footer";
    }
    if (raw.context.referral !== undefined) {
      if (typeof raw.context.referral !== "boolean") return null;
      hasReferral = raw.context.referral;
    }
  }

  return {
    version: 1,
    name: raw.name as EventName,
    step,
    variant,
    placement,
    hasReferral,
  };
}

/** Generate a URL-safe referral code matching `safeReferral`. */
export function generateServerReferralCode(): string {
  return crypto.randomBytes(6).toString("base64url");
}
