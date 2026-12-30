// Backend mode is the default build (NEXT_PUBLIC_M5_MODE unset or backend).
// Use --disabled only with a NEXT_PUBLIC_M5_MODE=demo build to check the customer support release guard.
const { spawn } = require("node:child_process");
const { createServer, request } = require("node:http");
const { createReadStream } = require("node:fs");
const { readFile } = require("node:fs/promises");
const { join } = require("node:path");
const assert = require("node:assert/strict");
const { chromium, expect } = require("@playwright/test");


const id = "00000000-0000-0000-0000-000000000001";
const user = {
  id, display_name: "Directory Test User", email: "directory@example.test",
  plan: "guardian", status: "active", joined_at: "2026-11-02T10:00:00Z", renews_at: null,
};
const audit = {
  id, created_at: "2026-12-05T10:00:00Z", admin_email: "audit@example.test",
  admin_role: "admin", action: "CSV_METRICS_EXPORT", target_identifier: "Audit log",
  details: "=1+1",
};
const calls = [];
let authRequests = 0;
const disabled = process.argv.includes("--disabled");
const preview = process.argv.includes("--preview");
const cloudPreview = process.argv.includes("--cloud-preview");
const threadMessages = [];
const ticket = {
  id, ticket_number: "SUP-001", user_email: "directory@example.test", subject: "Synthetic support request",
  category: "Billing", status: "Open", priority: "Medium", created_at: new Date().toISOString(),
};

function stubSupabase() {
  return createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const support = req.headers.authorization === "Bearer test-support";
    if (req.url === "/auth/v1/user") {
      authRequests += 1;
      const customer = req.headers.authorization === "Bearer test-customer";
      if (!support && !customer && req.headers.authorization !== "Bearer test-admin") {
        return send(401, { message: "Invalid local test session" });
      }
      return send(200, { id, app_metadata: { role: customer ? "none" : support ? "support" : "admin" }, user_metadata: {} });
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    const rpc = req.url.split("/").at(-1);
    calls.push({ rpc, body });
    if (rpc === "m5_user_directory") {
      if (body.p_search === "error") return send(500, { code: "XX000", message: "Local read error" });
      if (body.p_search === "missing") return send(200, []);
      if (body.p_page === 1) {
        return send(200, Array.from({ length: 51 }, (_, index) => ({
          ...user, id: String(index), display_name: index ? `Fixture ${index}` : user.display_name,
        })));
      }
      return send(200, [{ ...user, display_name: "Second Page User" }]);
    }
    if (rpc === "m5_signup_report" || rpc === "m5_export_overview") {
      const asOf = new Date();
      const signups = {
        signupCount: body.p_days, asOf: asOf.toISOString(),
        buckets: Array.from({ length: Math.ceil(body.p_days / 5) }, (_, index) => {
          const start = asOf.getTime() - (body.p_days - index * 5) * 86400000;
          return {
            startAt: new Date(start).toISOString(),
            endAt: new Date(Math.min(asOf.getTime(), start + 5 * 86400000)).toISOString(),
            count: Math.min(5, body.p_days - index * 5),
          };
        }),
        statuses: { active: 1, not_subscribed: body.p_days - 1 },
      };
      return send(200, rpc === "m5_signup_report" ? signups : {
        signups, subscriptions: { guardian: 1, sentinel: 0, aegis: 0 },
      });
    }
    if (rpc === "m5_moderate_subscription") {
      if (req.headers.authorization !== "Bearer local-test-service") return send(403, { code: "42501" });
      return send(200, body.p_permitted ? "updated" : "denied");
    }
    if (rpc === "m5_open_ticket") return send(200, id);
    if (rpc === "m5_my_tickets") return send(200, [{ id, subject: "Customer test", status: "Open" }]);
    if (rpc === "m5_product_metrics") return send(200, {
      checker: { count: 8, groups: [] }, billing: { count: 1, totalLkr: 990 },
    });
    if ((rpc === "m5_support_thread" || rpc === "m5_reply_ticket") && !body.p_staff && body.p_ticket !== id) {
      return send(403, { code: "42501" });
    }
    if (rpc === "m5_support_thread") return send(200, threadMessages);
    if (rpc === "m5_reply_ticket") {
      threadMessages.push({ id: `${id}-${threadMessages.length}`, author_type: body.p_staff ? "staff" : "customer", body: body.p_body, created_at: new Date().toISOString() });
      if (body.p_staff) ticket.status = "In Progress";
      return send(200, id);
    }
    if (rpc === "m5_list_support_tickets") {
      return send(200, !body.p_status || body.p_status === ticket.status ? [ticket] : []);
    }
    if (rpc === "m5_resolve_support_ticket") {
      ticket.status = "Resolved";
      return send(200, true);
    }
    if (rpc === "m5_active_subscription_mix") return send(200, { guardian: 1, sentinel: 0, aegis: 0 });
    if (rpc === "m5_operations_summary") {
      return send(200, { openSupportRequests: 5, auditEventsToday: 3, asOf: new Date().toISOString() });
    }
    if (rpc === "m5_read_audit_logs") return send(200, [audit]);
    if (rpc === "m5_record_export_denial") return send(200, null);
    if (rpc === "m5_export_user_directory") return send(200, [user]);
    return send(404, { message: "Unknown test RPC" });
  });
}

async function waitForApp(app, appUrl) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (app.exitCode !== null) throw new Error("Local Next.js process exited");
    try {
      if ((await fetch(`${appUrl}/pricing`)).ok) return;
    } catch {
      // The server is starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Local Next.js process did not become ready");
}

// The owner-only Cloud portal fronts this gateway. Next and the fixture service
// both stay on loopback. Only the test gateway injects the fictional account.
function previewGateway(appUrl) {
  return createServer((incoming, outgoing) => {
    const path = new URL(incoming.url, appUrl).pathname;
    if (path === "/") {
      outgoing.writeHead(302, { Location: "/admin" }).end();
      return;
    }
    const bundle = path === "/download/scamshield-m5.bundle";
    const handoff = path === "/download/M5-TECHNICAL-HANDOFF.md";
    const download = bundle ? process.env.M5_PREVIEW_BUNDLE : handoff ? process.env.M5_PREVIEW_HANDOFF : null;
    if (incoming.method === "GET" && download) {
      const stream = createReadStream(download);
      stream.once("error", () => outgoing.writeHead(404).end());
      stream.once("open", () => {
        outgoing.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": bundle
            ? 'attachment; filename="scamshield-m5.bundle"'
            : 'attachment; filename="M5-TECHNICAL-HANDOFF.md"',
          "Cache-Control": "no-store",
        });
        stream.pipe(outgoing);
      });
      return;
    }
    if (path !== "/admin" && !path.startsWith("/admin/") &&
        !path.startsWith("/api/admin/") && !path.startsWith("/_next/") && path !== "/favicon.ico") {
      outgoing.writeHead(404).end();
      return;
    }
    const upstream = request(appUrl, {
      method: incoming.method,
      path: incoming.url,
      headers: {
        ...incoming.headers,
        host: new URL(appUrl).host,
        authorization: "",
        cookie: "scamshield_access_token=test-admin",
      },
    }, (response) => {
      const headers = { ...response.headers, "x-m5-preview": "synthetic-test-data" };
      delete headers["set-cookie"];
      outgoing.writeHead(response.statusCode, headers);
      response.pipe(outgoing);
    });
    upstream.on("error", () => outgoing.writeHead(502).end());
    incoming.pipe(upstream);
  });
}

async function run() {
  const stub = stubSupabase();
  await new Promise((resolve, reject) => {
    stub.once("error", reject);
    stub.listen(0, "127.0.0.1", resolve);
  });
  const reservation = createServer();
  await new Promise((resolve, reject) => {
    reservation.once("error", reject);
    reservation.listen(0, "127.0.0.1", resolve);
  });
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const appUrl = `http://127.0.0.1:${port}`;
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
    stdio: "inherit",
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${stub.address().port}`,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-test-key",
      SUPABASE_SERVICE_ROLE_KEY: "local-test-service",
      NEXT_TELEMETRY_DISABLED: "1",
      M5_SYNTHETIC_PREVIEW: "1",
    },
  });
  let browser;
  try {
    await waitForApp(app, appUrl);
    if (cloudPreview) {
      const gateway = previewGateway(appUrl);
      await new Promise((resolve, reject) => {
        gateway.once("error", reject);
        gateway.listen(3000, "0.0.0.0", resolve);
      });
      console.log("Synthetic M5 preview is listening on port 3000.");
      await new Promise((resolve) => {
        process.once("SIGINT", resolve);
        process.once("SIGTERM", resolve);
        app.once("exit", resolve);
      });
      gateway.closeAllConnections();
      gateway.close();
      return;
    }
    browser = await chromium.launch({
      headless: !preview,
      ...(process.platform === "win32" && !process.env.M5_CHROMIUM
        ? { channel: "msedge" }
        : { executablePath: process.env.M5_CHROMIUM || "/usr/bin/chromium" }),
    });
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const supportApi = `${appUrl}/api/support/tickets`;
    const customerHeaders = { Authorization: "Bearer test-customer" };
    const ticketInput = { subject: "Customer test", category: "General", body: "Help, please" };
    if (disabled) {
      const before = { authRequests, calls: calls.length };
      const supportRequests = [];
      page.on("request", (outgoing) => {
        if (outgoing.url().startsWith(supportApi)) supportRequests.push(outgoing.url());
      });
      await page.goto(`${appUrl}/account/support`);
      await expect(page.getByRole("heading", { name: "Customer support is currently unavailable" })).toBeVisible();
      await expect(page.locator("main form")).toHaveCount(0);
      assert.deepEqual(supportRequests, []);
      for (const path of [supportApi, `${supportApi}/${id}/messages`]) {
        for (const method of ["GET", "POST"]) {
          const response = await context.request.fetch(path, {
            method, headers: customerHeaders,
            ...(method === "POST" ? { data: { ...ticketInput } } : {}),
          });
          assert.equal(response.status(), 404);
          assert.equal(response.headers()["cache-control"], "no-store");
        }
      }
      assert.deepEqual({ authRequests, calls: calls.length }, before);
      console.log("Disabled support checks passed without Auth or RPC calls.");
      return;
    }
    if (preview) {
      await context.addCookies([{ name: "scamshield_access_token", value: "test-admin", url: appUrl }]);
      await page.goto(`${appUrl}/admin`);
      console.log(`Synthetic M5 preview at ${appUrl}/admin. Use this browser window. Close it to stop the preview.`);
      await page.waitForEvent("close", { timeout: 0 });
      return;
    }
    await page.goto(`${appUrl}/admin/users`);
    await expect(page.getByText("You do not have access to the admin console")).toBeVisible();
    await context.addCookies([{ name: "scamshield_access_token", value: "test-admin", url: appUrl }]);
    await page.goto(`${appUrl}/admin/users`);
    await expect(page.getByText("directory@example.test").first()).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText("Second Page User").first()).toBeVisible();

    const search = page.getByPlaceholder("Search by name or email");
    await search.fill("missing");
    await expect(page.getByRole("status").getByText("No users match these filters.")).toBeVisible();
    await search.fill("error");
    await expect(page.getByText("Could not load users. Try again.")).toBeVisible();
    await search.fill("");
    await expect(page.getByText("Directory Test User").first()).toBeVisible();
    const directoryDownload = page.waitForEvent("download", { timeout: 8000 }).catch(() => null);
    const directoryResponse = page.waitForResponse((response) =>
      response.url().includes("/api/admin/users?") && response.request().method() === "POST",
      { timeout: 8000 }).catch(() => null);
    await page.getByRole("button", { name: "Export CSV" }).click();
    const exported = await directoryResponse;
    assert(exported, "Browser did not send a directory export request");
    assert.equal(exported.status(), 200, await exported.text());
    const downloadedDirectory = await directoryDownload;
    assert(downloadedDirectory, "Directory response did not produce a browser download");
    assert.match(await readFile(await downloadedDirectory.path(), "utf8"), /Directory Test User/);

    await page.goto(`${appUrl}/admin/audit-log`);
    await expect(page.getByText("audit@example.test")).toBeVisible();
    const auditDownload = page.waitForEvent("download", { timeout: 8000 }).catch(() => null);
    await page.getByRole("button", { name: "Export CSV" }).click();
    const downloadedAudit = await auditDownload;
    assert(downloadedAudit, "Audit response did not produce a browser download");
    assert.match(await readFile(await downloadedAudit.path(), "utf8"), /"'=1\+1"/);
    assert(calls.some(({ rpc, body }) => rpc === "m5_read_audit_logs" && body.p_export === true));

    await context.addCookies([{ name: "scamshield_access_token", value: "test-support", url: appUrl }]);
    await page.reload();
    await expect(page.getByText("Administrator access is required to read the audit log.")).toBeVisible();
    await expect(page.getByText("audit@example.test")).toHaveCount(0);
    assert.equal((await context.request.get(`${appUrl}/api/admin/audit-logs`)).status(), 403);
    assert.equal((await context.request.post(`${appUrl}/api/admin/audit-logs`)).status(), 403);
    assert(calls.some(({ rpc }) => rpc === "m5_record_export_denial"));

    await page.goto(`${appUrl}/admin`);
    await expect(page.getByText("LKR 990", { exact: true })).toBeVisible();
    await expect(page.getByText("Registered customer accounts (staff excluded)", { exact: true })).toBeVisible();
    await expect(page.getByText("Created in the last 30 Sri Lanka calendar days")).toBeVisible();
    await expect(page.locator('[aria-live="polite"]').filter({ hasText: /^30$/ })).toBeVisible();
    await page.getByRole("main").getByRole("combobox").selectOption("Last 7 days");
    await expect(page.getByText("Created in the last 7 Sri Lanka calendar days")).toBeVisible();
    await expect(page.locator('[aria-live="polite"]').filter({ hasText: /^7$/ })).toBeVisible();
    await expect(page.getByText("Open support requests", { exact: true }).locator("..").getByText("5", { exact: true })).toBeVisible();

    await expect(page.getByText("Current subscription status of accounts created in the selected period.")).toBeVisible();
    await context.addCookies([{ name: "scamshield_access_token", value: "test-admin", url: appUrl }]);
    const overviewDownload = page.waitForEvent("download", { timeout: 8000 }).catch(() => null);
    await page.getByRole("button", { name: "Export CSV" }).click();
    const downloadedOverview = await overviewDownload;
    assert(downloadedOverview, "Overview response did not produce a browser download");
    const overviewCsv = await readFile(await downloadedOverview.path(), "utf8");
    assert.match(overviewCsv, /Signups total/);
    assert.match(overviewCsv, /Estimated monthly revenue/);

    const moderation = `${appUrl}/api/admin/users/${id}/suspend`;
    assert.equal((await context.request.post(moderation, { data: {} })).status(), 400);
    assert.equal((await context.request.post(moderation, { data: { reason: "Local moderation test" } })).status(), 200);
    assert(calls.some(({ rpc, body }) => rpc === "m5_moderate_subscription" &&
      body.p_actor === id && body.p_permitted === true));
    await context.addCookies([{ name: "scamshield_access_token", value: "test-support", url: appUrl }]);
    assert.equal((await context.request.post(moderation, { data: { reason: "Denied" } })).status(), 403);
    await context.addCookies([{ name: "scamshield_access_token", value: "test-admin", url: appUrl }]);

    assert.equal((await context.request.get(supportApi)).status(), 401);
    const opened = await context.request.post(supportApi, {
      headers: customerHeaders, data: ticketInput,
    });
    assert.equal(opened.status(), 201);
    assert.equal((await opened.json()).id, id);
    assert.equal((await context.request.get(supportApi, { headers: customerHeaders })).status(), 200);
    assert.equal((await context.request.post(`${supportApi}/${id}/messages`, {
      headers: customerHeaders, data: { body: "Customer follow-up" },
    })).status(), 201);
    const thread = await context.request.get(`${supportApi}/${id}/messages`, { headers: customerHeaders });
    assert.equal(thread.status(), 200);
    assert((await thread.json()).messages.some(({ body }) => body === "Customer follow-up"));
    const foreignThread = `${supportApi}/00000000-0000-0000-0000-000000000002/messages`;
    assert.equal((await context.request.get(foreignThread, { headers: customerHeaders })).status(), 404);
    assert.equal((await context.request.post(foreignThread, {
      headers: customerHeaders, data: { body: "Foreign reply" },
    })).status(), 404);
    await page.goto(`${appUrl}/admin/analytics`);
    const selectedRange = page.getByRole("button", { name: "30 days", exact: true });
    for (const [theme, primary, onPrimary, surface] of [
      ["light", "rgb(15, 118, 110)", "rgb(255, 255, 255)", "rgb(255, 255, 255)"],
      ["dark", "rgb(45, 212, 191)", "rgb(15, 23, 42)", "rgb(30, 41, 59)"],
    ]) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      await expect(selectedRange).toHaveCSS("background-color", primary);
      await expect(selectedRange).toHaveCSS("color", onPrimary);
      await expect(page.getByRole("button", { name: "Export CSV" })).toHaveCSS("background-color", surface);
      if (process.env.M5_SCREENSHOT_DIR) {
        await page.screenshot({ path: join(process.env.M5_SCREENSHOT_DIR, `m5-analytics-${theme}.png`), fullPage: true });
      }
    }
    await page.goto(`${appUrl}/admin/support-inbox`);
    await expect(page.getByText("Synthetic support request").first()).toBeVisible();
    await page.getByPlaceholder("Write a reply...").fill("Local in-app reply");
    await page.getByRole("button", { name: "Send reply" }).click();
    await expect(page.getByText("Local in-app reply", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Mark resolved" }).click();
    await expect(page.getByText("No tickets match these filters.")).toBeVisible();
    await page.getByRole("main").getByRole("combobox").first().selectOption("Resolved");
    await expect(page.getByText("Synthetic support request").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark resolved" })).toBeDisabled();
    assert(calls.some(({ rpc }) => rpc === "m5_resolve_support_ticket"));

    await page.goto(`${appUrl}/admin/safety-scores`);
    await expect(page.getByText("Not scored yet. No approved score data is available.")).toBeVisible();
    await expect(page.getByText("Nimal P.")).toHaveCount(0);
    await page.goto(`${appUrl}/admin/audit-log`);
    await expect(page.getByText("audit@example.test")).toBeVisible();
    await context.clearCookies();
    await page.getByPlaceholder("Search by admin, action or target").fill("expired");
    await expect(page.getByText("Staff access is required. Sign in with an authorized account.")).toBeVisible();
    console.log("M5 browser checks passed with local auth and RPC stubs.");
  } finally {
    app.kill();
    stub.close();
    await browser?.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
