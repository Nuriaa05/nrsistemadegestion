import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardToolbar } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { salesRepository } from "@/lib/repositories/sales-repository";

export function SaleCutReport() {
  const [search, setSearch] = useState("");
  const cuts = useQuery({
    queryKey: ["reports", "sale-cuts"],
    queryFn: salesRepository.findCuts,
  });
  const query = search.trim().toLocaleLowerCase("es-AR");
  const rows = cuts.data?.filter(({ model, productName }) =>
    `${productName} ${model}`.toLocaleLowerCase("es-AR").includes(query),
  );

  return (
    <Card aria-busy={cuts.isPending}>
      <CardToolbar className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold app-card-title">
            Cortes por lámina y modelo
          </h2>
          <p className="text-xs text-muted-foreground">Todo el tiempo</p>
        </div>
        <Input
          className="max-w-xs"
          aria-label="Buscar lámina o modelo de celular"
          placeholder="Buscar lámina o modelo"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </CardToolbar>
      {rows?.length ? (
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th scope="col" className="px-5 py-2 text-left">
                  Lámina
                </th>
                <th scope="col" className="px-5 py-2 text-left">
                  Modelo
                </th>
                <th scope="col" className="px-5 py-2 text-right">
                  Vendidas
                </th>
                <th scope="col" className="px-5 py-2 text-right">
                  Descartadas
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map(
                ({ productId, productName, model, sold, discarded }) => (
                  <tr key={JSON.stringify([productId ?? productName, model])}>
                    <td className="px-5 py-2">{productName}</td>
                    <td className="px-5 py-2">{model}</td>
                    <td className="px-5 py-2 text-right tabular-nums">
                      {sold}
                    </td>
                    <td className="px-5 py-2 text-right tabular-nums">
                      {discarded}
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-5 py-4 text-sm text-muted-foreground" role="status">
          {cuts.isError
            ? "No se pudo cargar el reporte de cortes."
            : cuts.isPending
              ? "Cargando cortes..."
              : query
                ? "No hay cortes que coincidan con la búsqueda."
                : "Todavía no hay cortes registrados."}
        </p>
      )}
    </Card>
  );
}
