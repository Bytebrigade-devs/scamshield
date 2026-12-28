/**
 * M5 runs against the shared Supabase backend by default. Set
 * NEXT_PUBLIC_M5_MODE=demo at build time to restore the synthetic preview.
 */
export const m5DemoMode = process.env.NEXT_PUBLIC_M5_MODE === "demo";
export const m5BackendMode = !m5DemoMode;
