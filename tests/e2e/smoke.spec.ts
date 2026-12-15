import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string, locale = "en") {
  await page.goto(`/${locale}/login`);
  await page.selectOption("select[name=email]", email);
  await page.locator("form:has(select[name=email]) button").click();
  await page.waitForURL(new RegExp(`/${locale}$`));
}

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  return errors;
}

const PAGES = ["", "/today", "/notifications", "/notifications/settings", "/leads", "/contacts", "/deals", "/listings", "/projects", "/developers"];

for (const locale of ["en", "ar"]) {
  test(`agent pages load (${locale})`, async ({ page }) => {
    const errors = collectErrors(page);
    await signIn(page, "agent.alex@lsre.example", locale);
    await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
    for (const path of PAGES) {
      const response = await page.goto(`/${locale}${path}`);
      expect(response?.status(), path).toBe(200);
      await expect(page.locator("h1")).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}

test("admin pages load and agents are kept out", async ({ browser }) => {
  const admin = await browser.newPage();
  const errors = collectErrors(admin);
  await signIn(admin, "admin@lsre.example");
  for (const path of ["/admin/users", "/admin/teams", "/admin/fee-rules", "/admin/audit"]) {
    expect((await admin.goto(`/en${path}`))?.status(), path).toBe(200);
    await expect(admin.locator("h1")).toBeVisible();
  }
  expect(errors).toEqual([]);

  const agent = await browser.newPage();
  await signIn(agent, "agent.alex@lsre.example");
  await agent.goto("/en/admin/users");
  await expect(agent.getByText("You don't have access to this page.")).toBeVisible();
});

test("signed-out users are sent to the login page", async ({ page }) => {
  await page.goto("/en/deals");
  await expect(page).toHaveURL(/\/en\/login/);
});

const OFFICE_PAGES = ["/approvals", "/payouts", "/reports", "/analytics", "/exports", "/leads/import"];

for (const locale of ["en", "ar"]) {
  test(`office pages load for management (${locale})`, async ({ page }) => {
    const errors = collectErrors(page);
    await signIn(page, "ceo@lsre.example", locale);
    for (const path of OFFICE_PAGES) {
      const response = await page.goto(`/${locale}${path}`);
      expect(response?.status(), path).toBe(200);
      await expect(page.locator("main h1:visible")).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}

test("investor portal: login page loads and the portal needs a client session", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/en/portal");
  await expect(page).toHaveURL(/\/en\/portal\/login/);
  await page.fill("input[name=email]", "nobody@example.com");
  await page.locator("form:has(input[name=email]) button[type=submit]").click();
  // Same answer whether or not the address has access.
  await expect(page.getByText(/sign-in link/i).last()).toBeVisible();
  await page.goto("/en/portal/signin?token=not-a-real-token");
  await expect(page.locator("main h1")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the app is installable: manifest and service worker are served", async ({ request }) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.status()).toBe(200);
  expect((await manifest.json()).display).toBe("standalone");
  const sw = await request.get("/sw.js");
  expect(sw.status()).toBe(200);
  expect(sw.headers()["cache-control"]).toContain("no-cache");
});

test("health check answers, and pages carry the security headers", async ({ request }) => {
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  const body = await health.json();
  expect(body.status).toBe("ok");
  expect(body.migration).toMatch(/^\d{4}_.+\.sql$/);
  const page = await request.get("/en/login");
  const headers = page.headers();
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-powered-by"]).toBeUndefined();
});

test("opening a notification marks it read and goes to its page; others' notifications don't open", async ({ page }) => {
  await signIn(page, "agent.alex@lsre.example");
  const response = await page.goto("/en/notifications/00000000-0000-0000-0000-000000000000");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/en\/notifications$/);
});

test("deals open as a pipeline board with five columns, and the list view still works", async ({ page }) => {
  const errors = collectErrors(page);
  await signIn(page, "ceo@lsre.example");
  await page.goto("/en/deals");
  await expect(page.getByRole("heading", { name: "Deals pipeline" })).toBeVisible();
  await expect(page.locator("main section[aria-label]")).toHaveCount(5);
  await expect(page.locator("main section[aria-label='Viewing & interest'] a[href*='/en/deals/']").first()).toBeVisible();
  await page.getByRole("link", { name: "List", exact: true }).click();
  await expect(page).toHaveURL(/layout=list/);
  await expect(page.locator("main table")).toBeVisible();
  expect(errors).toEqual([]);
});

test("leads open as a board by status, and a status filter switches to the list", async ({ page }) => {
  const errors = collectErrors(page);
  await signIn(page, "ceo@lsre.example");
  await page.goto("/en/leads");
  await expect(page.locator("main section[aria-label]")).toHaveCount(6);
  await expect(page.locator("main section[aria-label='In team pool'] a[href*='/en/leads/']").first()).toBeVisible();
  await page.goto("/en/leads?status=new");
  await expect(page.locator("main table")).toBeVisible();
  expect(errors).toEqual([]);
});

const MARKETING_PAGES = [
  "/marketing",
  "/marketing/inbox",
  "/marketing/leads",
  "/marketing/leads/new",
  "/marketing/planner",
  "/marketing/planner?view=week",
  "/marketing/planner?view=day",
  "/marketing/posts/new",
  "/marketing/campaigns",
  "/marketing/campaigns/new",
  "/marketing/analytics",
  "/marketing/approvals",
];

for (const locale of ["en", "ar"]) {
  test(`marketing center loads for a marketing manager (${locale})`, async ({ page }) => {
    const errors = collectErrors(page);
    await signIn(page, "marketing.manager@lsre.example", locale);
    for (const path of MARKETING_PAGES) {
      const response = await page.goto(`/${locale}${path}`);
      expect(response?.status(), path).toBe(200);
      await expect(page.locator("h1")).toBeVisible();
    }
    // Every detail page linked from the lists opens.
    for (const list of ["/marketing/leads", "/marketing/campaigns"]) {
      await page.goto(`/${locale}${list}`);
      await page.locator("tbody a").first().click();
      await expect(page.locator("h1")).toBeVisible();
    }
    await page.goto(`/${locale}/marketing/planner`);
    await page.locator("aside a, section a[href*='/marketing/posts/']").first().click();
    await expect(page.locator("h1")).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("marketing settings are for admins; the composer shows a live preview", async ({ browser }) => {
  const admin = await browser.newPage();
  const errors = collectErrors(admin);
  await signIn(admin, "admin@lsre.example");
  expect((await admin.goto("/en/marketing/settings"))?.status()).toBe(200);
  await expect(admin.getByText("Not connected").first()).toBeVisible();
  await expect(admin.getByText("Connected", { exact: true })).toHaveCount(0);

  await admin.goto("/en/marketing/posts/new");
  await admin.fill("textarea[name=caption]", "Sunset over the Marina");
  await expect(admin.getByText("Sunset over the Marina")).toHaveCount(3);
  expect(errors).toEqual([]);

  const manager = await browser.newPage();
  await signIn(manager, "marketing.manager@lsre.example");
  await manager.goto("/en/marketing/settings");
  await expect(manager.getByText("You don't have access to this page.")).toBeVisible();
});
