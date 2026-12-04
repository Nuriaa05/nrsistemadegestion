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
