import { expect, test, type Page } from "playwright/test";

async function mockOnlineSession(page: Page) {
  let logoutRequests = 0;
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({
      json: { required: true, authenticated: true, csrfToken: "e2e-session" },
    }),
  );
  await page.route("**/api/auth/logout", (route) => {
    logoutRequests += 1;
    return route.fulfill({ json: { ok: true } });
  });
  return () => logoutRequests;
}

test("shows theme and sign-out in the sidebar and signs out an empty sale directly", async ({
  page,
}) => {
  const logoutRequests = await mockOnlineSession(page);
  await page.goto("/");
  const topBar = page.locator("header");
  await expect(
    topBar.getByRole("heading", { name: "Dashboard" }),
  ).toBeVisible();
  await expect(
    topBar.getByRole("button", { name: "Cerrar sesión" }),
  ).toHaveCount(0);
  await expect(
    topBar.getByRole("button", { name: "Oscuro", exact: true }),
  ).toHaveCount(0);

  const userMenu = page.getByRole("button", { name: "Menú de usuario" });
  await userMenu.click();
  await page.getByRole("menuitemradio", { name: "Oscuro" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);

  await userMenu.click();
  await page.getByRole("menuitemradio", { name: "Claro" }).click();
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  await expect(userMenu).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click();
  await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(logoutRequests()).toBe(1);
});

test("asks before leaving an unfinished sale from another screen on mobile", async ({
  page,
}) => {
  const logoutRequests = await mockOnlineSession(page);
  await page.route(/\/api\/products(?:\?.*)?$/, (route) =>
    route.fulfill({
      json: [
        {
          id: "menu-test-product",
          barcode: "NR-MENU-TEST",
          name: "Funda de prueba",
          category: { id: "accessories", name: "Accesorios" },
          supplier: null,
          costAmountCents: 50000,
          priceAmountCents: 100000,
          marginPct: 100,
          physicalStock: 5,
          minStock: 0,
          saleEnabled: true,
          archived: false,
        },
      ],
    }),
  );
  await page.route("**/api/stock", (route) => route.fulfill({ json: [] }));
  await page.goto("/nueva-venta");
  const code = page.getByRole("textbox", { name: "Código del producto" });
  await code.fill("NR-MENU-TEST");
  await code.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Carrito (1)" }),
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 780 });
  const openNavigation = page.getByRole("button", { name: "Abrir menú" });
  await openNavigation.click();
  await page
    .getByRole("navigation", { name: "Navegación principal" })
    .getByRole("button", { name: "Compras", exact: true })
    .click();
  await expect(page).toHaveURL(/\/compras$/);
  await openNavigation.click();
  const userMenu = page.getByRole("button", { name: "Menú de usuario" });
  const signOut = page.getByRole("menuitem", { name: "Cerrar sesión" });
  await userMenu.click();
  await signOut.click();
  const confirmation = page.getByRole("alertdialog", { name: "Cerrar sesión" });
  await expect(
    confirmation.getByText(
      "Tenés una venta sin terminar, ¿querés salir igual?",
    ),
  ).toBeVisible();
  await confirmation
    .getByRole("button", { name: "Seguir en el sistema" })
    .click();
  await expect(confirmation).toHaveCount(0);
  expect(logoutRequests()).toBe(0);

  await page
    .getByRole("navigation", { name: "Navegación principal" })
    .getByRole("button", { name: "Nueva venta", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Carrito (1)" }),
  ).toBeVisible();
  await openNavigation.click();
  await userMenu.click();
  await signOut.click();
  await confirmation.getByRole("button", { name: "Salir igual" }).click();
  await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
  expect(logoutRequests()).toBe(1);
});
