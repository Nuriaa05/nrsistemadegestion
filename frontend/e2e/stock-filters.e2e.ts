import { expect, test } from "playwright/test";

test("combines code, rubro and subrubro filters in Stock", async ({ page }) => {
  const accessories = { id: "accessories", name: "Accesorios" };
  const electronics = { id: "electronics", name: "Electrónica" };
  const cases = { id: "cases", name: "Fundas" };
  await page.route("**/api/stock", (route) =>
    route.fulfill({
      json: [
        {
          productId: "p1",
          productName: "Funda azul",
          barcode: "NR-001",
          category: accessories,
          subcategory: cases,
        },
        {
          productId: "p2",
          productName: "Funda negra",
          barcode: "NR-002",
          category: accessories,
          subcategory: cases,
        },
        {
          productId: "p3",
          productName: "Soporte de escritorio",
          barcode: "NR-003",
          category: accessories,
          subcategory: { id: "stands", name: "Soportes" },
        },
        {
          productId: "p4",
          productName: "Cargador USB",
          barcode: "NR-004",
          category: electronics,
          subcategory: null,
        },
      ].map((product) => ({
        supplier: null,
        costAmountCents: 1000,
        marginPct: 50,
        priceAmountCents: 1500,
        physicalStock: 5,
        reservedStock: 0,
        availableStock: 5,
        minStock: 1,
        archived: false,
        ...product,
      })),
    }),
  );
  await page.goto("/stock");

  const search = page.getByRole("textbox", {
    name: "Buscar por nombre o código",
  });
  const rubro = page.getByRole("combobox", { name: "Filtrar por rubro" });
  const subrubro = page.getByRole("combobox", { name: "Filtrar por subrubro" });
  const productRows = page.getByRole("table").locator("tbody tr");
  await expect(productRows).toHaveCount(4);

  await subrubro.click();
  await page.getByRole("option", { name: "Accesorios / Fundas" }).click();
  await expect(productRows).toHaveCount(2);
  await rubro.click();
  await page.getByRole("option", { name: "Accesorios", exact: true }).click();
  await expect(productRows).toHaveCount(3);
  await subrubro.click();
  await page.getByRole("option", { name: "Fundas", exact: true }).click();

  await search.fill(" nr-001 ");
  await expect(productRows).toHaveCount(1);
  await expect(productRows.first()).toContainText("Funda azul");
  await search.fill("NR-004");
  await expect(productRows.first()).toContainText("No hay productos");

  await rubro.click();
  await page.getByRole("option", { name: "Electrónica", exact: true }).click();
  await expect(subrubro).toBeDisabled();
  await expect(productRows.first()).toContainText("Cargador USB");
});
