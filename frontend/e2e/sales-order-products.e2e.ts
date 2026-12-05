import { expect, test } from "playwright/test";

test("only offers reservable products in a new order", async ({ page }) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { required: false, authenticated: true } }),
  );
  await page.route("**/api/sales-orders?*", (route) =>
    route.fulfill({ json: { items: [], hasMore: false } }),
  );
  await page.route("**/api/stock", (route) =>
    route.fulfill({
      json: [
        {
          productId: "regular",
          productName: "Funda disponible",
          barcode: "NR-001",
          saleEnabled: true,
        },
        {
          productId: "disabled",
          productName: "Lámina deshabilitada",
          barcode: "30864",
          saleEnabled: false,
        },
        {
          productId: "cut",
          productName: "Lámina para cortar",
          barcode: "NR-003",
          saleEnabled: true,
          requiresCutModel: true,
        },
      ].map((product) => ({
        category: { id: "accessories", name: "Accesorios" },
        supplier: null,
        costAmountCents: 1000,
        marginPct: 50,
        priceAmountCents: 1500,
        physicalStock: 30,
        reservedStock: 0,
        availableStock: 30,
        minStock: 1,
        archived: false,
        ...product,
      })),
    }),
  );

  await page.goto("/ventas/pedidos");
  await page.getByRole("button", { name: "Nuevo pedido" }).click();
  const dialog = page.getByRole("dialog", { name: "Nuevo pedido" });
  const search = dialog.getByRole("textbox", { name: "Agregar productos" });
  const regular = dialog.getByRole("button", { name: /Funda disponible/ });
  await expect(regular).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Lámina/ })).toHaveCount(0);

  for (const term of ["30864", "Lámina deshabilitada", "NR-003"]) {
    await search.fill(term);
    await expect(
      dialog.getByText("No hay productos disponibles para esta búsqueda."),
    ).toBeVisible();
  }

  await search.fill("NR-001");
  await regular.click();
  await expect(
    dialog.getByRole("spinbutton", { name: "Cantidad de Funda disponible" }),
  ).toHaveValue("1");
});
