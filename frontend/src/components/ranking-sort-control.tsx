import type { TopProductsSort } from "@/lib/repositories/reports-repository";
import { cn } from "@/lib/utils";

export function RankingSortControl({
  value,
  onChange,
}: {
  value: TopProductsSort;
  onChange: (value: TopProductsSort) => void;
}) {
  const options: Array<{ value: TopProductsSort; label: string }> = [
    { value: "quantity", label: "Más vendidos" },
    { value: "revenue", label: "Más ingresos" },
  ];

  return (
    <div
      className="inline-flex rounded-md border border-border bg-muted/40 p-0.5"
      aria-label="Criterio del ranking"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "rounded px-2.5 py-1.5 text-xs font-medium transition-colors",
            value === option.value
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
