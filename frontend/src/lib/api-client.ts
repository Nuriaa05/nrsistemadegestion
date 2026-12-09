type QueryValue = string | number | boolean | undefined | null;
type QueryParams = Record<string, QueryValue>;

const DEFAULT_API_BASE_URL = "http://127.0.0.1:3003/api";

declare global {
  interface Window {
    retailCore?: {
      apiBaseUrl?: string;
      printer?: {
        listPrinters: () => Promise<
          Array<{
            name: string;
            displayName: string;
            isDefault: boolean;
            recommended: boolean;
          }>
        >;
        getSettings: () => Promise<{
          mode: "system-dialog" | "silent";
          deviceName: string | null;
          paperWidthMm: 58;
        }>;
        saveSettings: (settings: {
          mode?: "system-dialog" | "silent";
          deviceName?: string | null;
          paperWidthMm?: 58;
        }) => Promise<{
          mode: "system-dialog" | "silent";
          deviceName: string | null;
          paperWidthMm: 58;
        }>;
        printSaleReceipt: (request: {
          saleId: string;
          source: "new-sale" | "history";
        }) => Promise<{ ok: true }>;
        saveSaleReceiptPdf: (request: {
          saleId: string;
          source: "new-sale" | "history";
        }) => Promise<
          | {
              ok: true;
              filePath: string;
            }
          | {
              ok: false;
              canceled: true;
            }
        >;
      };
    };
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const onlineSessionExpiredEvent = "nr:online-session-expired";
let csrfToken: string | undefined;

export function setApiCsrfToken(token: string | undefined) {
  csrfToken = token;
}

function expireOnlineSession() {
  setApiCsrfToken(undefined);
  window.dispatchEvent(new Event(onlineSessionExpiredEvent));
}

async function refreshApiCsrfToken(previousToken: string) {
  try {
    const status = await request<{ csrfToken?: string }>("/auth/session", {
      method: "GET",
    });
    if (csrfToken !== previousToken) return;
    if (status.csrfToken) setApiCsrfToken(status.csrfToken);
    else expireOnlineSession();
  } catch {
    // Preserve the original error and leave the rejected write to the user to retry.
  }
}

export function getApiBaseUrl(): string {
  if (import.meta.env.MODE === "demo") {
    return getBrowserApiBaseUrl() ?? "https://nr-demo.invalid/api";
  }
  const desktopApiBaseUrl =
    typeof window === "undefined" ? undefined : window.retailCore?.apiBaseUrl;

  return (
    desktopApiBaseUrl ??
    import.meta.env.VITE_API_BASE_URL ??
    getBrowserApiBaseUrl() ??
    DEFAULT_API_BASE_URL
  ).replace(/\/$/, "");
}

function getBrowserApiBaseUrl(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const location = (window as { location?: Location }).location;
  if (!location) return undefined;
  if (location.protocol !== "http:" && location.protocol !== "https:") {
    return undefined;
  }

  return `${location.origin}/api`;
}

function buildUrl(path: string, query?: QueryParams): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${getApiBaseUrl()}${normalizedPath}`);

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  return url.toString();
}

async function request<T>(
  path: string,
  options: RequestInit & { query?: QueryParams } = {},
  readResponse: (response: Response) => Promise<T> = (response) =>
    response.json() as Promise<T>,
): Promise<T> {
  const { query, headers, body, ...init } = options;
  const url = buildUrl(path, query);
  const requestToken = csrfToken;
  const sameOrigin =
    typeof window !== "undefined" &&
    new URL(url).origin === window.location?.origin;
  const write = init.method !== "GET" && init.method !== "HEAD";
  const request: RequestInit = {
    ...init,
    headers: {
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
      ...(requestToken && sameOrigin && write
        ? { "X-NR-CSRF-Token": requestToken }
        : {}),
    },
    body,
  };
  const response =
    import.meta.env.MODE === "demo"
      ? (await import("./demo/demo-api")).demoFetch(url, request)
      : await fetch(url, request);

  if (!response.ok) {
    let details: unknown;
    try {
      details = await response.json();
    } catch {
      details = undefined;
    }

    if (sameOrigin && requestToken && requestToken === csrfToken) {
      if (response.status === 401 && !path.startsWith("/auth/")) {
        expireOnlineSession();
      } else if (
        write &&
        response.status === 403 &&
        typeof details === "object" &&
        details !== null &&
        "code" in details &&
        details.code === "NR_SESSION_CSRF"
      ) {
        await refreshApiCsrfToken(requestToken);
      }
    }

    const message =
      typeof details === "object" && details !== null && "message" in details
        ? String((details as { message: unknown }).message)
        : `Error HTTP ${response.status}`;

    throw new ApiError(message, response.status, details);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return readResponse(response);
}

export const apiClient = {
  get<T>(path: string, query?: QueryParams): Promise<T> {
    return request<T>(path, { method: "GET", query });
  },

  getBlob(path: string): Promise<Blob> {
    return request(path, { method: "GET" }, (response) => response.blob());
  },

  post<T>(path: string, payload?: unknown): Promise<T> {
    return request<T>(path, {
      method: "POST",
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
  },

  upload<T>(
    path: string,
    file: File,
    query?: QueryParams,
    contentType = "application/vnd.sqlite3",
  ): Promise<T> {
    return request<T>(path, {
      method: "POST",
      query,
      body: file,
      headers: { "Content-Type": contentType },
    });
  },

  patch<T>(path: string, payload?: unknown): Promise<T> {
    return request<T>(path, {
      method: "PATCH",
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
  },

  delete<T>(path: string): Promise<T> {
    return request<T>(path, { method: "DELETE" });
  },
};
