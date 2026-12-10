import { ChevronUp, LogOut, Moon, Sun } from "lucide-react";
import { useContext, useRef, useState } from "react";
import { useAppearance } from "./appearance-context";
import { OnlineAccessContext } from "./online-access-context";
import { SaleDraftContext } from "./sale-draft-context";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export function SidebarUserMenu() {
  const { appearance, setAppearance } = useAppearance();
  const onlineAccess = useContext(OnlineAccessContext);
  const sale = useContext(SaleDraftContext)?.draft;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);

  function requestLogout() {
    if (!onlineAccess || onlineAccess.loggingOut) return;
    if (
      sale &&
      (sale.lines.length > 0 ||
        sale.customerId ||
        sale.customerName.trim() ||
        sale.customerPhone.trim())
    ) {
      setConfirmLogout(true);
      return;
    }
    void onlineAccess.logout();
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            ref={triggerRef}
            aria-label="Menú de usuario"
            className="mt-auto flex w-full shrink-0 items-center gap-2.5 rounded-lg border border-sidebar-border bg-card p-2.5 text-left transition-colors hover:bg-sidebar-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-sidebar-hover"
          >
            <img
              src="/brand/nr-logo.png?v=2"
              alt=""
              width={32}
              height={32}
              className="size-8 shrink-0 object-contain"
            />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-sm font-semibold text-sidebar-foreground">
                NR Sistema de Gestión
              </span>
              <span className="block text-xs text-sidebar-muted">
                {onlineAccess ? "Acceso privado" : "Uso local"}
              </span>
            </span>
            <ChevronUp
              aria-hidden="true"
              className="size-4 shrink-0 text-sidebar-muted"
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          sideOffset={8}
          className="min-w-[var(--radix-dropdown-menu-trigger-width)]"
        >
          <DropdownMenuLabel>Tema</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            aria-label="Tema"
            value={appearance}
            onValueChange={(value) =>
              setAppearance(value === "dark" ? "dark" : "light")
            }
          >
            <DropdownMenuRadioItem
              value="light"
              onSelect={(event) => event.preventDefault()}
            >
              <Sun aria-hidden="true" className="size-4" /> Claro
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem
              value="dark"
              onSelect={(event) => event.preventDefault()}
            >
              <Moon aria-hidden="true" className="size-4" /> Oscuro
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          {onlineAccess && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={requestLogout}
                disabled={onlineAccess.loggingOut}
              >
                <LogOut aria-hidden="true" /> Cerrar sesión
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {onlineAccess && (
        <AlertDialog open={confirmLogout} onOpenChange={setConfirmLogout}>
          <AlertDialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              triggerRef.current?.focus();
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>Cerrar sesión</AlertDialogTitle>
              <AlertDialogDescription>
                Tenés una venta sin terminar, ¿querés salir igual?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Seguir en el sistema</AlertDialogCancel>
              <AlertDialogAction
                disabled={onlineAccess.loggingOut}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => void onlineAccess.logout()}
              >
                Salir igual
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}
