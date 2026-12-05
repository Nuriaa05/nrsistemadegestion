import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { downloadCSV } from "@/lib/csv";
import { downloadAuditedCSV } from "@/lib/export-audit";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/api-client", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api-client")>();
  return { ...original, apiClient: { post: vi.fn() } };
});
vi.mock("@/lib/csv", () => ({ downloadCSV: vi.fn() }));

describe("audited CSV downloads", () => {
  const rows = [["Producto"], ["Funda"]];

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("waits for the audit and sends only section and count", async () => {
    vi.mocked(apiClient.post).mockImplementation(async () => {
      expect(downloadCSV).not.toHaveBeenCalled();
      return undefined as never;
    });
    await downloadAuditedCSV("products", "productos.csv", rows);
    expect(apiClient.post).toHaveBeenCalledWith("/data-exports/audit", {
      section: "products",
      rowCount: 1,
    });
    expect(downloadCSV).toHaveBeenCalledWith("productos.csv", rows);
  });

  it("blocks the download when the server cannot record it", async () => {
    vi.mocked(apiClient.post).mockRejectedValue(
      new Error("Servidor sin conexión"),
    );
    await downloadAuditedCSV("products", "productos.csv", rows);
    expect(downloadCSV).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledOnce();
  });
});
