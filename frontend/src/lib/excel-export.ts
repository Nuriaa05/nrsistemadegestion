import writeExcelFile, { type SheetData } from "write-excel-file/browser";
import type { CsvCell } from "./csv";

export async function downloadExcel(
  filename: string,
  sheet: string,
  [headers = [], ...rows]: CsvCell[][],
): Promise<void> {
  const columns = headers.map((header) => ({
    width: Math.max(header === "Celular" ? 22 : 14, String(header).length + 3),
  }));
  const sheetData: SheetData = [
    headers.map((value) => ({
      value: String(value ?? ""),
      fontWeight: "bold",
    })),
    ...rows.map((row) =>
      row.map((value, index) => {
        const cell = typeof value === "boolean" ? (value ? "Sí" : "No") : value;
        if (typeof cell === "string" && columns[index]) {
          columns[index].width = Math.max(
            columns[index].width,
            Math.min(44, cell.length + 3),
          );
        }
        return cell ?? null;
      }),
    ),
  ];

  await writeExcelFile(sheetData, {
    sheet,
    columns,
    stickyRowsCount: 1,
  }).toFile(filename);
}
