import { beforeEach, expect, it, vi } from "vitest";

import { demoFetch, resetDemo } from "./demo-api";

function request(path: string, method = "GET", body?: unknown) {
  return demoFetch(`https://demo.example.test/api${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => resetDemo());

it("serves synthetic data and resets edits without sending a network request", async () => {
  const network = vi.spyOn(globalThis, "fetch");
  try {
    const stock = await (await request("/stock")).json();
    expect(stock.length).toBeGreaterThan(3);
    const category = await request("/settings/categories", "POST", {
      name: "Demo temporal",
    });
    expect(category.ok).toBe(true);
    expect(
      (await (await request("/settings/categories")).json()).some(
        ({ name }: { name: string }) => name === "Demo temporal",
      ),
    ).toBe(true);
    resetDemo();
    expect(
      (await (await request("/settings/categories")).json()).some(
        ({ name }: { name: string }) => name === "Demo temporal",
      ),
    ).toBe(false);
    expect(network).not.toHaveBeenCalled();
  } finally {
    network.mockRestore();
  }
});

it("blocks importing databases and real fiscal keys and never falls back to the network", async () => {
  const network = vi.spyOn(globalThis, "fetch");
  try {
    expect((await request("/backups/import/validate", "POST", {})).status).toBe(
      403,
    );
    expect(
      (
        await request("/billing/settings", "PATCH", {
          certificate: "dato ficticio",
        })
      ).status,
    ).toBe(403);
    expect((await request("/unsupported")).ok).toBe(false);
    expect(network).not.toHaveBeenCalled();
  } finally {
    network.mockRestore();
  }
});

it("groups demo sales by subcategory using synthetic data", async () => {
  const response = request(
    "/reports/sales-by-classification?groupBy=subcategory",
  );
  expect(response.ok).toBe(true);
  const report = await response.json();
  expect(report.groupBy).toBe("subcategory");
  expect(report.summary.units).toBeGreaterThan(0);
  expect(report.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        categoryName: expect.any(String),
        subcategoryName: expect.any(String),
        profitAmountCents: expect.any(Number),
      }),
    ]),
  );
  const filtered = request(
    "/reports/sales-by-classification?groupBy=subcategory&subcategoryId=missing-demo-subcategory",
  );
  expect(filtered.ok).toBe(true);
  expect(await filtered.json()).toMatchObject({
    summary: {
      salesCount: 0,
      units: 0,
      revenueAmountCents: 0,
      profitAmountCents: 0,
    },
    rows: [],
  });
});

it("returns the product sales detail and totals from demo sales", async () => {
  const response = request("/reports/product-sales?range=all&sort=revenue");
  expect(response.ok).toBe(true);
  const report = await response.json();
  expect(report.rows.length).toBeGreaterThan(0);
  expect(report.rows[0]).toMatchObject({
    code: expect.any(String),
    revenueAmountCents: expect.any(Number),
    netAmountCents: expect.any(Number),
    participationPct: expect.any(Number),
  });
  expect(report.summary.qty).toBeGreaterThan(0);
  const filtered = request(
    "/reports/product-sales?range=all&categoryId=no-matching-demo-rubro",
  );
  expect(filtered.ok).toBe(true);
  expect(await filtered.json()).toMatchObject({
    summary: { qty: 0, revenueAmountCents: 0, profitAmountCents: 0 },
    rows: [],
  });
});

it("uses the current stored data before saving a change in an already open tab", async () => {
  let saved: string | null = null;
  vi.stubGlobal("localStorage", {
    getItem: () => saved,
    setItem: (_key: string, value: string) => {
      saved = value;
    },
  });
  try {
    resetDemo();
    const initial = saved;
    await request("/settings/categories", "POST", {
      name: "Antes del reinicio",
    });
    saved = initial;
    await request("/settings/categories", "POST", {
      name: "Después del reinicio",
    });
    const categories = (await (
      await request("/settings/categories")
    ).json()) as { name: string }[];
    expect(categories.map(({ name }) => name)).toContain(
      "Después del reinicio",
    );
    expect(categories.map(({ name }) => name)).not.toContain(
      "Antes del reinicio",
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
