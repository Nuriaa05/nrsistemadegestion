import { Button } from "@/components/ui/button";

export function DemoBanner() {
  async function restart() {
    if (
      !window.confirm(
        "¿Reiniciar los datos ficticios de la demo en este navegador?",
      )
    )
      return;
    const { resetDemo } = await import("@/lib/demo/demo-api");
    resetDemo();
    window.location.assign("/");
  }

  return (
    <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-muted px-4 py-1.5 text-sm text-foreground print:hidden">
      <span>
        <strong>Demo NR</strong> · Datos ficticios y facturación simulada
      </span>
      <Button variant="ghost" size="sm" onClick={() => void restart()}>
        Reiniciar demo
      </Button>
    </div>
  );
}
