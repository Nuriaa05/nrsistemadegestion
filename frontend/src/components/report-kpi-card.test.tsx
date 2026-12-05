import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ReportKpiCard } from "./report-kpi-card";

it.each([
  [9, 85, "-89,4"],
  [30, 20, "+50"],
  [-10, -20, "+50"],
  [20, 0, "Sin base anterior"],
  [0, 0, "0"],
  [null, 100, "Sin comparación"],
])("shows the comparison for %s versus %s", (current, previous, expected) => {
  const html = renderToStaticMarkup(
    <ReportKpiCard
      label="Unidades vendidas"
      value={String(current)}
      current={current}
      previous={previous}
      previousDates={{
        from: "2026-11-01T03:00:00.000Z",
        to: "2026-11-05T03:00:00.000Z",
      }}
    />,
  );
  expect(html).toContain(expected);
  expect(html).toContain("01/11/2026 al 04/11/2026");
});
