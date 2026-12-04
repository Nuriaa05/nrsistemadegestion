import { afterEach, describe, expect, it, vi } from "vitest";

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;

function mockJsonResponse(body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

describe("api client runtime configuration", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("uses the apiBaseUrl exposed by desktop preload when available", async () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        retailCore: {
          apiBaseUrl: "http://127.0.0.1:48123/api",
        },
      },
    });
    const fetchMock = vi.fn(() => mockJsonResponse({ ok: true }));
    globalThis.fetch = fetchMock;

    const { apiClient } = await import("./api-client");
    await apiClient.get("/health");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:48123/api/health",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("uses the current HTTP origin when running in a local browser", async () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        location: {
          origin: "http://localhost:4100",
          protocol: "http:",
        },
      },
    });

    const { getApiBaseUrl } = await import("./api-client");

    expect(getApiBaseUrl()).toBe("http://localhost:4100/api");
  });

  it("falls back safely when a partial browser mock has no location", async () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {},
    });

    const { getApiBaseUrl } = await import("./api-client");

    expect(getApiBaseUrl()).toBe("http://127.0.0.1:3003/api");
  });

  it("attaches the online CSRF token only to same-origin writes", async () => {
    const location = { origin: "https://nr.example.test", protocol: "https:" };
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { location },
    });
    const fetchMock = vi.fn<typeof fetch>(() => mockJsonResponse({ ok: true }));
    globalThis.fetch = fetchMock;
    const { apiClient, setApiCsrfToken } = await import("./api-client");

    setApiCsrfToken("session-csrf-test");
    await apiClient.get("/products");
    await apiClient.post("/backups", {});
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        location,
        retailCore: { apiBaseUrl: "https://other.example.test/api" },
      },
    });
    await apiClient.post("/backups", {});

    expect(fetchMock.mock.calls.map(([, init]) => init?.headers)).toEqual([
      { Accept: "application/json" },
      {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-NR-CSRF-Token": "session-csrf-test",
      },
      { Accept: "application/json", "Content-Type": "application/json" },
    ]);
  });

  it("resynchronizes a stale CSRF token without replaying the denied write", async () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        location: { origin: "https://nr.example.test", protocol: "https:" },
      },
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "NR_SESSION_CSRF",
            message: "La sesión cambió. Volvé a intentar.",
          }),
          { status: 403 },
        ),
      )
      .mockImplementationOnce(() =>
        mockJsonResponse({ csrfToken: "new-session" }),
      )
      .mockImplementationOnce(() => mockJsonResponse({ ok: true }));
    globalThis.fetch = fetchMock;
    const { apiClient, setApiCsrfToken } = await import("./api-client");
    setApiCsrfToken("old-session");

    await expect(apiClient.post("/backups", {})).rejects.toMatchObject({
      status: 403,
    });
    expect(
      fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname),
    ).toEqual(["/api/backups", "/api/auth/session"]);
    await apiClient.post("/backups", {});
    expect(fetchMock).toHaveBeenLastCalledWith(
      "https://nr.example.test/api/backups",
      expect.objectContaining({
        headers: expect.objectContaining({ "X-NR-CSRF-Token": "new-session" }),
      }),
    );
  });
});
