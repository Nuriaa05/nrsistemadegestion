import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardToolbar } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getReportRangeLabel } from "@/lib/report-exports";
import { cn } from "@/lib/utils";
import {
  reportsRepository,
  type ReportDateRange,
} from "@/lib/repositories/reports-repository";

function UnitsRanking({
  title,
  columnLabel,
  rows = [],
  message,
}: {
  title: string;
  columnLabel: string;
  rows?: Array<{ name: string; qty: number }>;
  message: string;
}) {
  return (
    <Card>
      <CardToolbar>
        <h2 className="font-semibold app-card-title">{title}</h2>
      </CardToolbar>
      {rows.length ? (
        <div className="max-h-96 overflow-auto">
          <table aria-label={title} className="w-full text-sm">
            <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th scope="col" className="px-5 py-2 text-left">
                  {columnLabel}
                </th>
                <th scope="col" className="px-5 py-2 text-right">
                  Unidades
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map(({ name, qty }, index) => (
                <tr key={`${name}-${index}`}>
                  <td className="px-5 py-2">{name}</td>
                  <td className="px-5 py-2 text-right tabular-nums">{qty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-5 py-4 text-sm text-muted-foreground" role="status">
          {message}
        </p>
      )}
    </Card>
  );
}

export function CustomerPurchasesReport({
  dates,
}: {
  dates?: ReportDateRange;
}) {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>();
  const customers = useQuery({
    queryKey: ["reports", "customer-purchases-list", dates],
    queryFn: () => reportsRepository.getPurchasingCustomers(dates),
  });
  const query = search.trim().toLocaleLowerCase("es-AR");
  const phone = /^[\d()+.\s-]+$/.test(query) ? query.replace(/\D/g, "") : "";
  const visibleCustomers = (customers.data ?? []).filter((entry) =>
    phone
      ? entry.phone?.replace(/\D/g, "").includes(phone)
      : entry.name.toLocaleLowerCase("es-AR").includes(query),
  );
  const customer = customers.data?.find(({ id }) => id === selectedId);
  const customerId = customer?.id;
  const purchases = useQuery({
    queryKey: ["reports", "customer-purchases", customerId, dates],
    queryFn: () =>
      reportsRepository.getBestSellingProducts({ ...dates, customerId }),
    enabled: Boolean(customerId),
  });

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card>
        <CardToolbar className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold app-card-title">
              Clientes que compraron
            </h2>
            <p className="text-xs text-muted-foreground">
              {getReportRangeLabel(dates ?? "all")}
            </p>
          </div>
          <Input
            className="w-full sm:max-w-56"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Buscar cliente por nombre o teléfono"
            placeholder="Nombre o teléfono"
          />
        </CardToolbar>
        {visibleCustomers.length > 0 ? (
          <div className="max-h-96 overflow-auto">
            <table
              aria-label="Clientes que compraron"
              className="w-full text-sm"
            >
              <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th scope="col" className="px-5 py-2 text-left">
                    Cliente
                  </th>
                  <th scope="col" className="px-5 py-2 text-right">
                    Compras
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleCustomers.map((entry) => (
                  <tr
                    key={entry.id}
                    className={cn(entry.id === customerId && "bg-muted")}
                  >
                    <td>
                      <button
                        type="button"
                        className="w-full px-5 py-2 text-left hover:underline focus-visible:outline-ring"
                        aria-pressed={entry.id === customerId}
                        onClick={() => setSelectedId(entry.id)}
                      >
                        <span className="block font-medium">{entry.name}</span>
                        {entry.phone && (
                          <span className="text-xs text-muted-foreground">
                            {entry.phone}
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="px-5 py-2 text-right tabular-nums">
                      {entry.purchases}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-5 py-4 text-sm text-muted-foreground" role="status">
            {customers.isError
              ? "No se pudo cargar la lista de clientes."
              : customers.isPending
                ? "Cargando clientes..."
                : query
                  ? "No hay clientes que coincidan con la búsqueda."
                  : "No hay compras vinculadas a clientes en este período."}
          </p>
        )}
      </Card>
      <UnitsRanking
        title={customer ? `Compras de ${customer.name}` : "Compras por cliente"}
        columnLabel="Producto o combo"
        rows={purchases.data}
        message={
          !customer
            ? "Seleccioná un cliente para consultar sus compras."
            : purchases.isError
              ? "No se pudo cargar el reporte."
              : purchases.isPending
                ? "Cargando compras..."
                : "El cliente no tiene compras confirmadas en este período."
        }
      />
    </div>
  );
}

export function PhoneModelSalesReport({ dates }: { dates?: ReportDateRange }) {
  const rankings = useQuery({
    queryKey: ["reports", "model-rankings", dates],
    queryFn: () => reportsRepository.getPhoneModelRankings(dates),
  });
  const message = rankings.isError
    ? "No se pudo cargar el ranking."
    : rankings.isPending
      ? "Cargando ventas..."
      : undefined;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <UnitsRanking
        title="Accesorios por modelo del cliente"
        columnLabel="Modelo"
        rows={rankings.data?.accessories.map(({ model, qty }) => ({
          name: model,
          qty,
        }))}
        message={
          message ??
          "No hay compras de accesorios de clientes con modelo de celular registrado en este período."
        }
      />
      <UnitsRanking
        title="Láminas cortadas por modelo"
        columnLabel="Modelo"
        rows={rankings.data?.cuts.map(({ model, qty }) => ({
          name: model,
          qty,
        }))}
        message={message ?? "No hay cortes vendidos en este período."}
      />
    </div>
  );
}
