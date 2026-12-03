import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser", fullyParallel: false, workers: 1, timeout: 120000,
  use: { baseURL:"http://127.0.0.1:3000", browserName:"chromium", channel:"msedge", viewport:{width:1440,height:1000}, trace:"retain-on-failure" },
  reporter: "list",
  webServer: {
    command: "node node_modules/next/dist/bin/next dev --webpack --hostname 127.0.0.1 --port 3000",
    url: "http://127.0.0.1:3000/vault",
    reuseExistingServer: !process.env.CI,
    timeout: 180000,
    env: {
      NEXT_TELEMETRY_DISABLED: "1",
      // Client-only placeholders so account-page specs can run in CI without real credentials:
      // every Supabase network call they make is stubbed in the spec, and no server auth path
      // reads these two values.
      NEXT_PUBLIC_SUPABASE_URL: "https://test-project.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
    },
  },
});
