export type Health = "strong" | "weak" | "reused";
export type Login = { id: string; title: string; website: string; username: string; password: string; folderId: string; notes: string; favorite: boolean; updatedAt: string };
export type SecureNote = { id: string; title: string; content: string; folderId: string; updatedAt: string };
export type Folder = { id: string; name: string };
export type Activity = { id: string; action: string; description: string; at: string; category: "login" | "note" | "folder" | "copy" | "session" };
export type GeneratorOptions = { length: number; uppercase: boolean; lowercase: boolean; numbers: boolean; symbols: boolean; avoidAmbiguous: boolean };
export const defaultGeneratorOptions: GeneratorOptions = { length: 16, uppercase: true, lowercase: true, numbers: true, symbols: true, avoidAmbiguous: true };
export const unfiled = "unfiled";

function randomBelow(limit: number): number {
  const cap = Math.floor(0x100000000 / limit) * limit;
  const buffer = new Uint32Array(1);
  do { globalThis.crypto.getRandomValues(buffer); } while (buffer[0] >= cap);
  return buffer[0] % limit;
}
export function generatePassword(options: GeneratorOptions): string {
  if (!Number.isInteger(options.length) || options.length < 8 || options.length > 64) throw new Error("Choose a length between 8 and 64.");
  const groups = [options.uppercase ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ" : "", options.lowercase ? "abcdefghijklmnopqrstuvwxyz" : "", options.numbers ? "0123456789" : "", options.symbols ? "!@#$%&*+-=?" : ""]
    .filter(Boolean).map(group => options.avoidAmbiguous ? group.replace(/[O0Il1]/g, "") : group);
  if (!groups.length) throw new Error("Choose at least one character type.");
  const pool = groups.join("");
  const chars = groups.map(group => group[randomBelow(group.length)]);
  while (chars.length < options.length) chars.push(pool[randomBelow(pool.length)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = randomBelow(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join("");
}
// Lightweight local heuristic; this is not a calibrated password-strength estimator.
export function strength(password: string): "strong" | "weak" {
  if (password.length < 14 || /(.)\1{3}|1234|qwerty|password/i.test(password)) return "weak";
  return "strong";
}
export function healthOf(login: Login, all: Login[]): Health {
  const estimate = strength(login.password);
  if (all.some(other => other.id !== login.id && other.password === login.password)) return "reused";
  return estimate;
}
export function removeFolder<T extends { folderId: string }>(items: T[], folderId: string): T[] {
  return items.map(item => item.folderId === folderId ? { ...item, folderId: unfiled } : item);
}
export function safeWebsite(value: string): string | null {
  try { const url = new URL(value); return ["https:", "http:"].includes(url.protocol) ? url.href : null; } catch { return null; }
}
