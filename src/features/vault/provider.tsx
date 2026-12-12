"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import { vaultBackend } from "./backend";
import { removeFolder, unfiled, type Login, type SecureNote, type Folder, type Activity } from "./model";

type BackendStatus = "checking" | "signed-out" | "setup" | "locked" | "unlocked" | "unavailable";
type VaultData = { logins: Login[]; notes: SecureNote[]; folders: Folder[]; activity: Activity[] };
type StoredItem = { kind: "login"; value: Login } | { kind: "note"; value: SecureNote } | { kind: "folder"; value: Folder };
const emptyData = (): VaultData => ({ logins: [], notes: [], folders: [{ id: unfiled, name: "Unfiled" }], activity: [] });

type VaultContext = VaultData & {
  locked: boolean; backendStatus: BackendStatus; backendError: string; generatedDraft: string;
  setGeneratedDraft: (value: string) => void; lock: () => void; setupVault: (passphrase: string) => Promise<void>;
  unlock: (passphrase: string) => Promise<void>; saveLogin: (login: Login) => Promise<void>; saveNote: (note: SecureNote) => Promise<void>;
  deleteItems: (ids: string[]) => Promise<void>; moveItems: (ids: string[], folderId: string) => Promise<void>;
  saveFolder: (folder: Folder) => Promise<void>; deleteFolder: (id: string) => Promise<void>;
  toggleFavorite: (id: string) => Promise<void>; copy: (value: string, label: string) => Promise<boolean>;
  toast: string; notify: (message: string) => void; folderName: (id: string) => string;
};
const Context = createContext<VaultContext | null>(null);

export function VaultProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [data, setData] = useState<VaultData>(emptyData);
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [backendError, setBackendError] = useState("");
  const [toast, setToast] = useState("");
  const [generatedDraft, setGeneratedDraft] = useState("");
  const keyRef = useRef<CryptoKey | null>(null);
  const saltRef = useRef<string | null>(null);
  const vaultExists = useRef(false);
  const persistedIds = useRef(new Set<string>());
  const copiedValue = useRef<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const locked = backendStatus !== "unlocked";
  const notify = useCallback((message: string) => setToast(message), []);

  const clearCopiedValue = useCallback(async () => {
    const value = copiedValue.current;
    copiedValue.current = null;
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = null;
    if (!value || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      if (await navigator.clipboard.readText() === value) await navigator.clipboard.writeText("");
    } catch { /* Clipboard cleanup is best effort. */ }
  }, []);

  const clearVault = useCallback(() => {
    keyRef.current = null;
    saltRef.current = null;
    persistedIds.current.clear();
    setData(emptyData());
    setGeneratedDraft("");
    void clearCopiedValue();
  }, [clearCopiedValue]);

  const loadState = useCallback(async () => {
    try {
      const { exists } = await vaultBackend.inspect();
      clearVault();
      vaultExists.current = exists;
      setBackendError("");
      setBackendStatus(exists ? "locked" : "setup");
    } catch (error) {
      clearVault();
      vaultExists.current = false;
      const message = error instanceof Error ? error.message : "Vault service is unavailable.";
      setBackendError(message);
      setBackendStatus(message.includes("Sign in") ? "signed-out" : "unavailable");
    }
  }, [clearVault]);

  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | undefined;
    const initialize = async () => {
      try {
        const supabase = getSupabase();
        const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
          if (!mounted) return;
          if (!session) {
            clearVault();
            vaultExists.current = false;
            setBackendStatus("signed-out");
          } else if (event === "SIGNED_IN") {
            setTimeout(() => { if (mounted) void loadState(); }, 0);
          }
        });
        unsubscribe = () => subscription.subscription.unsubscribe();
        const { data: sessionData, error } = await supabase.auth.getSession();
        if (!mounted) return;
        if (error || !sessionData.session) {
          clearVault();
          vaultExists.current = false;
          setBackendStatus("signed-out");
          return;
        }
        void loadState();
      } catch (error) {
        if (mounted) {
          setBackendError(error instanceof Error ? error.message : "Supabase is not configured.");
          setBackendStatus("unavailable");
        }
      }
    };
    void Promise.resolve().then(initialize);
    return () => { mounted = false; unsubscribe?.(); };
  }, [clearVault, loadState]);

  const record = useCallback((action: string, category: Activity["category"], description = "") => {
    setData(old => ({ ...old, activity: [{ id: crypto.randomUUID(), action, description, category, at: new Date().toISOString() }, ...old.activity] }));
  }, []);

  const persist = useCallback(async <T,>(kind: StoredItem["kind"], value: T, id: string) => {
    if (!keyRef.current || !saltRef.current || backendStatus !== "unlocked") throw new Error("Unlock your vault before saving.");
    const stored = { kind, value } as StoredItem;
    if (persistedIds.current.has(id)) await vaultBackend.update(keyRef.current, saltRef.current, id, stored);
    else { await vaultBackend.create(keyRef.current, saltRef.current, stored, id); persistedIds.current.add(id); }
    vaultExists.current = true;
  }, [backendStatus]);

  const lock = useCallback(() => {
    const nextStatus = vaultExists.current ? "locked" : "setup";
    clearVault();
    setBackendStatus(nextStatus);
    setToast("");
    router.replace("/vault/locked");
  }, [clearVault, router]);

  const setupVault = useCallback(async (passphrase: string) => {
    try {
      const inspected = await vaultBackend.inspect();
      if (inspected.exists) { vaultExists.current = true; setBackendStatus("locked"); throw new Error("A vault already exists. Unlock it instead."); }
      const { key, salt } = await vaultBackend.setup(passphrase);
      keyRef.current = key;
      saltRef.current = salt;
      vaultExists.current = true;
      persistedIds.current.clear();
      setData(emptyData());
      setBackendError("");
      setBackendStatus("unlocked");
      router.replace("/vault");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Vault setup failed.";
      try {
        const current = await vaultBackend.inspect();
        if (current.exists) { vaultExists.current = true; setBackendStatus("locked"); }
      } catch { /* Keep the original setup error visible. */ }
      setBackendError(message);
      throw error;
    }
  }, [router]);

  const unlock = useCallback(async (passphrase: string) => {
    try {
      const result = await vaultBackend.unlock<StoredItem>(passphrase);
      const next = emptyData();
      for (const row of result.records) {
        persistedIds.current.add(row.id);
        if (row.value?.kind === "login") next.logins.push({ ...row.value.value, id: row.id });
        else if (row.value?.kind === "note") next.notes.push({ ...row.value.value, id: row.id });
        else if (row.value?.kind === "folder") next.folders.push({ ...row.value.value, id: row.id });
        else throw new Error("A saved vault item has an unsupported format.");
      }
      keyRef.current = result.key;
      saltRef.current = result.salt;
      vaultExists.current = true;
      setData(next);
      setBackendError("");
      setBackendStatus("unlocked");
      router.replace("/vault");
    } catch (cause) {
      clearVault();
      const message = cause instanceof Error ? cause.message : "The vault could not be opened.";
      setBackendError(message);
      setBackendStatus("locked");
      throw cause instanceof Error ? cause : new Error(message);
    }
  }, [clearVault, router]);

  useEffect(() => {
    if (backendStatus !== "unlocked") return;
    let timeout: ReturnType<typeof setTimeout>;
    const reset = () => { clearTimeout(timeout); timeout = setTimeout(lock, 5 * 60 * 1000); };
    const lockWhenHidden = () => { if (document.visibilityState === "hidden") lock(); };
    reset(); const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach(event => window.addEventListener(event, reset, { passive: true }));
    document.addEventListener("visibilitychange", lockWhenHidden);
    return () => { clearTimeout(timeout); events.forEach(event => window.removeEventListener(event, reset)); document.removeEventListener("visibilitychange", lockWhenHidden); };
  }, [backendStatus, lock]);
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(""), 5000); return () => clearTimeout(id); }, [toast]);
  useEffect(() => () => { void clearCopiedValue(); }, [clearCopiedValue]);

  const value: VaultContext = {
    ...data, locked, backendStatus, backendError, lock, setupVault, unlock, toast, notify, generatedDraft, setGeneratedDraft,
    folderName: id => data.folders.find(folder => folder.id === id)?.name ?? "Unfiled",
    async saveLogin(login) { await persist("login", login, login.id); setData(old => ({ ...old, logins: old.logins.some(item => item.id === login.id) ? old.logins.map(item => item.id === login.id ? login : item) : [login, ...old.logins] })); record("Login saved", "login"); },
    async saveNote(note) { await persist("note", note, note.id); setData(old => ({ ...old, notes: old.notes.some(item => item.id === note.id) ? old.notes.map(item => item.id === note.id ? note : item) : [note, ...old.notes] })); record("Secure note saved", "note"); },
    async deleteItems(ids) { await Promise.all(ids.filter(id => persistedIds.current.has(id)).map(id => vaultBackend.remove(id))); ids.forEach(id => persistedIds.current.delete(id)); setData(old => ({ ...old, logins: old.logins.filter(item => !ids.includes(item.id)), notes: old.notes.filter(item => !ids.includes(item.id)) })); record(`${ids.length} ${ids.length === 1 ? "item" : "items"} deleted`, "login"); },
    async moveItems(ids, folderId) {
      const logins = data.logins.filter(item => ids.includes(item.id)).map(item => ({ ...item, folderId }));
      const notes = data.notes.filter(item => ids.includes(item.id)).map(item => ({ ...item, folderId }));
      await Promise.all([...logins.map(item => persist("login", item, item.id)), ...notes.map(item => persist("note", item, item.id))]);
      setData(old => ({ ...old, logins: old.logins.map(item => ids.includes(item.id) ? { ...item, folderId } : item), notes: old.notes.map(item => ids.includes(item.id) ? { ...item, folderId } : item) }));
      record(`${ids.length} ${ids.length === 1 ? "item" : "items"} moved`, "folder");
    },
    async saveFolder(folder) { if (folder.id !== unfiled) await persist("folder", folder, folder.id); setData(old => ({ ...old, folders: old.folders.some(item => item.id === folder.id) ? old.folders.map(item => item.id === folder.id ? folder : item) : [...old.folders, folder] })); record("Folder saved", "folder"); },
    async deleteFolder(id) {
      const movedLogins = data.logins.filter(item => item.folderId === id).map(item => ({ ...item, folderId: unfiled }));
      const movedNotes = data.notes.filter(item => item.folderId === id).map(item => ({ ...item, folderId: unfiled }));
      await Promise.all([...movedLogins.map(item => persist("login", item, item.id)), ...movedNotes.map(item => persist("note", item, item.id))]);
      const logins = removeFolder(data.logins, id); const notes = removeFolder(data.notes, id);
      if (persistedIds.current.has(id)) { await vaultBackend.remove(id); persistedIds.current.delete(id); }
      setData(old => ({ ...old, folders: old.folders.filter(folder => folder.id !== id), logins, notes })); record("Folder deleted", "folder", "Items moved to Unfiled");
    },
    async toggleFavorite(id) { const login = data.logins.find(item => item.id === id); if (!login) return; const updated = { ...login, favorite: !login.favorite }; await persist("login", updated, id); setData(old => ({ ...old, logins: old.logins.map(item => item.id === id ? updated : item) })); },
    async copy(value, label) {
      try {
        await navigator.clipboard.writeText(value); record(`${label} copied`, "copy", "");
        if (copyTimer.current) clearTimeout(copyTimer.current);
        copiedValue.current = value;
        copyTimer.current = setTimeout(() => { void clearCopiedValue(); }, 30000);
        return true;
      } catch { notify("Clipboard access was denied. You can reveal and select the value instead."); return false; }
    },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useVault() { const context = useContext(Context); if (!context) throw new Error("VaultProvider is missing"); return context; }
