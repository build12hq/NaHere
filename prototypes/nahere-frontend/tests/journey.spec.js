import { test, expect } from "@playwright/test";
test("creates private address, opens a QR guest link, and revokes it", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const outbound = [];
  page.on("request", (r) => {
    if (["fetch", "xhr"].includes(r.resourceType())) outbound.push(r.url());
  });
  await page.goto("/#/addresses/new");
  await page.getByRole("button", { name: "Use example pin" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Entrance name").fill("Red gate");
  await page.getByRole("button", { name: "Use example pin" }).click();
  await page
    .getByLabel("Entrance instructions")
    .fill("Turn right after the kiosk");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Address label").fill("Test address");
  await page.getByLabel("Street, area and city").fill("Akoka, Lagos");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Landmark (optional)").fill("Corner kiosk");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Save address" }).click();
  await page.getByRole("link", { name: "Share address" }).click();
  await page.getByRole("button", { name: "Create guest link" }).click();
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
  const sharePage = page.url();
  await page.getByRole("link", { name: "Open link" }).click();
  const guest = page.url();
  await expect(page.getByRole("heading", { name: "Red gate" })).toBeVisible();
  await page.getByRole("button", { name: "Show directions" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Live routing is unavailable",
  );
  await page.goto(sharePage);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Revoke" }).click();
  await page.goto(guest);
  await expect(page.getByText("This address is unavailable")).toBeVisible();
  expect(errors).toEqual([]);
  expect(outbound).toEqual([]);
});
test("landing and sample destination fit screen", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /actual gate/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("link", { name: "See an example" }).click();
  await expect(
    page.getByRole("heading", { name: "Yellow gate" }),
  ).toBeVisible();
});
