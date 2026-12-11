import { expect, test } from "playwright/test";

test("only offers reservable products in the order search and catalog", async ({
  page,
}) => {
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
          availableStock: 1,
          subcategory: { id: "cases", name: "Fundas" },
        },
        {
          productId: "cable",
          productName: "Cable disponible",
          barcode: "NR-002",
          saleEnabled: true,
          subcategory: { id: "cables", name: "Cables" },
        },
        {
          productId: "charger",
          productName: "Cargador disponible",
          barcode: "NR-004",
          saleEnabled: true,
          category: { id: "electronics", name: "Electrónica" },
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
        {
          productId: "no-stock",
          productName: "Funda sin stock disponible",
          barcode: "NR-005",
          saleEnabled: true,
          reservedStock: 30,
          availableStock: 0,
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
  await page.route("**/api/price-lists/preview", (route) =>
    route.fulfill({
      json: {
        catalogPrices: ["regular", "cable", "charger"].map((itemId) => ({
          itemType: "Product",
          itemId,
          appliedPriceAmountCents: 1500,
          basePriceAmountCents: 1500,
        })),
      },
    }),
  );

  await page.goto("/ventas/pedidos");
  await page.getByRole("button", { name: "Nuevo pedido" }).click();
  const dialog = page.getByRole("dialog", { name: "Nuevo pedido" });
  const directSearch = dialog.getByRole("textbox", {
    name: "Agregar productos",
  });
  const add = dialog.getByRole("button", { name: "Buscar productos" });
  const notes = dialog.getByLabel("Observaciones (opcional)");
  const catalog = page.getByRole("dialog", { name: "Buscar productos" });
  const search = catalog.getByRole("textbox", { name: /Buscar por nombre/ });
  await notes.fill("Conservar las observaciones");

  for (const term of ["30864", "NR-003", "NR-005"]) {
    await directSearch.fill(term);
    await expect(
      dialog.getByText("No hay productos disponibles para esta búsqueda."),
    ).toBeVisible();
  }

  await directSearch.fill("Cable");
  await expect(
    dialog.getByRole("button", { name: /Cable disponible/ }),
  ).toBeVisible();
  await expect(catalog).toHaveCount(0);
  await add.click();
  await expect(search).toHaveValue("Cable");
  await search.press("Escape");
  await expect(directSearch).toBeFocused();
  await expect(directSearch).toHaveValue("Cable");
  await dialog.getByRole("button", { name: /Cable disponible/ }).click();
  await expect(
    dialog.getByRole("spinbutton", { name: "Cantidad de Cable disponible" }),
  ).toHaveValue("1");
  await expect(directSearch).toHaveValue("");

  await directSearch.fill("NR-004");
  await directSearch.press("Enter");
  await expect(
    dialog.getByRole("spinbutton", { name: "Cantidad de Cargador disponible" }),
  ).toHaveValue("1");
  await expect(catalog).toHaveCount(0);

  await add.click();
  const regular = catalog.getByRole("button", { name: "Funda disponible" });
  await expect(search).toBeFocused();
  await expect(regular).toBeVisible();
  await expect(
    catalog.getByRole("columnheader", { name: "Precio c/IVA" }),
  ).toBeVisible();
  await expect(
    catalog.getByRole("row", { name: /Funda disponible/ }),
  ).toContainText("$18,15");
  await expect(catalog.getByRole("button", { name: /Lámina/ })).toHaveCount(0);

  for (const term of ["30864", "Lámina deshabilitada", "NR-003", "NR-005"]) {
    await search.fill(term);
    await expect(
      catalog.getByText(/No hay productos que coincidan/),
    ).toBeVisible();
  }

  await search.fill("");
  await catalog
    .getByRole("combobox", { name: "Filtrar por rubro", exact: true })
    .click();
  await page.getByRole("option", { name: "Accesorios", exact: true }).click();
  await expect(
    catalog.getByRole("button", { name: "Cargador disponible" }),
  ).toHaveCount(0);
  await catalog
    .getByRole("combobox", { name: "Filtrar por subrubro", exact: true })
    .click();
  await page.getByRole("option", { name: "Fundas", exact: true }).click();
  await expect(
    catalog.getByRole("button", { name: "Cable disponible" }),
  ).toHaveCount(0);
  await search.fill("NR-001");
  await search.press("Enter");
  await expect(catalog).toHaveCount(0);
  await expect(directSearch).toBeFocused();
  await expect(
    dialog.getByRole("spinbutton", { name: "Cantidad de Funda disponible" }),
  ).toHaveValue("1");

  await add.click();
  await search.fill("NR-001");
  await expect(regular).toHaveCount(0);
  await search.press("Escape");
  await expect(catalog).toHaveCount(0);
  await expect(notes).toHaveValue("Conservar las observaciones");
  await directSearch.fill("NR-001");
  await expect(
    dialog.getByText("No hay productos disponibles para esta búsqueda."),
  ).toBeVisible();
});
