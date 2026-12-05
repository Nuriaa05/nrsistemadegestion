import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

const metricPalette = {
  indigo: {
    card: "border-t-accent from-accent/10 dark:from-accent/15",
    icon: "bg-accent/10 text-accent dark:bg-accent/15",
  },
  violet: {
    card: "border-t-violet-600 from-violet-500/10 dark:border-t-violet-400 dark:from-violet-400/15",
    icon: "bg-violet-500/10 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300",
  },
  teal: {
    card: "border-t-teal-600 from-teal-500/10 dark:border-t-teal-400 dark:from-teal-400/15",
    icon: "bg-teal-500/10 text-teal-700 dark:bg-teal-400/15 dark:text-teal-300",
  },
  green: {
    card: "border-t-green-600 from-green-500/10 dark:border-t-green-400 dark:from-green-400/15",
    icon: "bg-green-500/10 text-green-700 dark:bg-green-400/15 dark:text-green-300",
  },
  amber: {
    card: "border-t-amber-600 from-amber-500/10 dark:border-t-amber-400 dark:from-amber-400/15",
    icon: "bg-amber-500/10 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
  },
  red: {
    card: "border-t-red-600 from-red-500/10 dark:border-t-red-400 dark:from-red-400/15",
    icon: "bg-red-500/10 text-red-700 dark:bg-red-400/15 dark:text-red-300",
  },
} as const;

export type MetricColor = keyof typeof metricPalette;

export function Card({
  className,
  metricColor,
  ...props
}: ComponentProps<"div"> & { metricColor?: MetricColor }) {
  return (
    <div
      className={cn(
        "app-card flex min-w-0 flex-col rounded-lg border border-border bg-card",
        metricColor && "border-t-2 bg-linear-to-b to-card to-80% print:bg-none",
        metricColor && metricPalette[metricColor].card,
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "app-card-header flex flex-wrap items-center justify-between gap-2",
        className,
      )}
    >
      <div className="min-w-0">
        <h2 className="app-card-title font-semibold text-foreground">
          {title}
        </h2>
        {description && (
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        )}
      </div>
      {action}
    </div>
  );
}

export function CardBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("app-card-body", className)} {...props} />;
}

export function CardToolbar({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "app-card-toolbar flex flex-wrap items-center justify-between gap-3 border-b border-border",
        className,
      )}
      {...props}
    />
  );
}

export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "app-card-footer flex flex-wrap items-center justify-between gap-3 border-t border-border",
        className,
      )}
      {...props}
    />
  );
}

export function KpiCard({
  icon,
  badge,
  label,
  value,
  hint,
  tone,
  metricColor = tone === "warning" ? "amber" : "indigo",
  accent,
  className,
}: {
  icon?: ReactNode;
  badge?: ReactNode;
  label: string;
  value: string;
  hint?: ReactNode;
  tone?: "warning";
  metricColor?: MetricColor;
  accent?: boolean;
  className?: string;
}) {
  return (
    <Card metricColor={metricColor} className={cn("app-metric", className)}>
      <div className="flex items-center justify-between gap-2 text-foreground">
        <span className="app-metric-label font-medium">{label}</span>
        {(icon || badge) && (
          <div className="flex shrink-0 items-center gap-2">
            {badge}
            {icon && (
              <span
                className={cn(
                  "grid size-8 place-items-center rounded-md",
                  metricPalette[metricColor].icon,
                )}
              >
                {icon}
              </span>
            )}
          </div>
        )}
      </div>
      <div
        className={cn(
          "app-metric-value break-words font-semibold text-foreground tracking-tight tabular-nums",
          accent && "text-accent",
        )}
      >
        {value}
      </div>
      {hint && (
        <div className="app-metric-hint text-muted-foreground">{hint}</div>
      )}
    </Card>
  );
}
