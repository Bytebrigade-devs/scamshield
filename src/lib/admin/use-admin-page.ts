"use client";

import { useEffect, useState } from "react";
import { m5BackendMode } from "@/lib/m5-mode";

export const adminBackendMode = m5BackendMode;

type PageResult<T> =
  | { state: "loading" | "unauthorized" | "error" }
  | { state: "ready"; rows: T[]; nextPage: number | null };

export function useAdminPage<T>(path: string, field: string, revision = 0): PageResult<T> {
  const [loaded, setLoaded] = useState<{ key: string; result: PageResult<T> }>();
  const key = `${path}#${revision}`;

  useEffect(() => {
    if (!adminBackendMode || !path) return;
    const controller = new AbortController();
    const save = (result: PageResult<T>) => {
      if (!controller.signal.aborted) setLoaded({ key, result });
    };
    async function read() {
      try {
        const response = await fetch(path, { cache: "no-store", signal: controller.signal });
        if (response.status === 401 || response.status === 403) {
          save({ state: "unauthorized" });
          return;
        }
        if (!response.ok) throw new Error("Admin read failed");
        const body = await response.json();
        if (!Array.isArray(body[field]) ||
            (body.nextPage !== null && !Number.isSafeInteger(body.nextPage))) {
          throw new Error("Invalid admin response");
        }
        save({ state: "ready", rows: body[field], nextPage: body.nextPage });
      } catch {
        save({ state: "error" });
      }
    }
    void read();
    return () => controller.abort();
  }, [path, field, key]);

  return loaded?.key === key ? loaded.result : { state: "loading" };
}

export function adminPageMessage(state: string, item: string) {
  if (state === "loading") return `Loading ${item}…`;
  if (state === "unauthorized") return "Staff access is required. Sign in with an authorized account.";
  if (state === "error") return `Could not load ${item}. Try again.`;
  return `No ${item} match these filters.`;
}
