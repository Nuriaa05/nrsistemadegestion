import type { Product } from "@/lib/contracts";
import { stockRepository } from "@/lib/repositories";
import { StatusBadge } from "./app-shell";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  ArrowUp,
  MoreHorizontal,
  Settings2,
  SlidersHorizontal,
  Tags,
} from "lucide-react";

export function StockInventoryTable({
  products,
  classify,
  increase,
  adjust,
  editLevels,
}: {
  products: Product[];
  classify: (product: Product) => void;
  increase: (id: string) => void;
  adjust: (id: string) => void;
  editLevels: (product: Product) => void;
}) {
  return (
    <div className="max-h-[640px] overflow-auto">
      <table className="w-full min-w-[800px] text-sm">
        <thead className="sticky top-0 z-10 border-b border-border bg-card">
          <tr>
            <th className="app-table-heading text-left font-medium">
              Producto
            </th>
            {["Físico", "Reservado", "Disponible", "Mínimo", "Stock ideal"].map(
              (label) => (
                <th
                  key={label}
                  className="app-table-heading whitespace-nowrap text-right font-medium"
                >
                  {label}
                </th>
              ),
            )}
            <th className="app-table-heading text-center font-medium">
              Estado
            </th>
            <th className="app-table-heading text-center font-medium">
              Acciones
            </th>
          </tr>
        </thead>
        <tbody>
          {products.map((product) => {
            const status = stockRepository.getStatus(product);
            return (
              <tr
                key={product.id}
                className="border-b border-border/60 last:border-0 hover:bg-muted/30"
              >
                <td className="px-5 py-3">
                  <div className="font-medium">{product.name}</div>
                  {product.barcode && (
                    <div className="text-xs text-muted-foreground">
                      {product.barcode}
                    </div>
                  )}
                  {(product.unclassifiedQty ?? 0) > 0 ? (
                    <p className="mt-1 text-xs text-warning-foreground">
                      {product.unclassifiedQty} con pago sin indicar
                    </p>
                  ) : null}
                </td>
                <td className="px-5 py-3 text-right font-semibold tabular-nums">
                  {product.stock}
                </td>
                <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">
                  {product.reservedStock ?? 0}
                </td>
                <td className="px-5 py-3 text-right font-semibold tabular-nums">
                  {stockRepository.getAvailableStock(product)}
                </td>
                <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">
                  {product.minStock}
                </td>
                <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">
                  {product.idealStock ?? "—"}
                </td>
                <td className="px-5 py-3 text-center">
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                </td>
                <td className="px-5 py-3 text-center">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" aria-label="Acciones">
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuGroup>
                        <DropdownMenuItem
                          disabled={product.archived}
                          onSelect={() => increase(product.id)}
                        >
                          <ArrowUp />
                          Aumentar stock
                        </DropdownMenuItem>
                        {(product.unclassifiedQty ?? 0) > 0 ? (
                          <DropdownMenuItem onSelect={() => classify(product)}>
                            <Tags aria-hidden="true" />
                            Clasificar
                          </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem onSelect={() => adjust(product.id)}>
                          <Settings2 />
                          Ajustar stock
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => editLevels(product)}>
                          <SlidersHorizontal />
                          Editar niveles de stock
                        </DropdownMenuItem>
                      </DropdownMenuGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            );
          })}
          {products.length === 0 ? (
            <tr>
              <td
                colSpan={8}
                className="px-5 py-8 text-center text-muted-foreground"
              >
                No hay productos que coincidan con la búsqueda.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
