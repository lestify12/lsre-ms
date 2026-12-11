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

const PAGES = ["", "/leads", "/contacts", "/deals", "/listings", "/projects", "/developers"];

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

const OFFICE_PAGES = ["/approvals", "/payouts", "/reports", "/exports", "/leads/import"];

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
