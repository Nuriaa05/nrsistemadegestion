import { useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ApiError,
  apiClient,
  onlineSessionExpiredEvent,
  setApiCsrfToken,
} from "@/lib/api-client";
import { OnlineAccessContext } from "./online-access-context";

type OnlineSession = { required: true; authenticated: true; csrfToken: string };
type SessionStatus =
  | OnlineSession
  | { required: true; authenticated: false }
  | { required: false; authenticated: true };

function LoginForm({ onLogin }: { onLogin: (session: OnlineSession) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const session = await apiClient.post<OnlineSession>("/auth/login", {
        username,
        password,
      });
      onLogin(session);
    } catch (error) {
      setError(
        error instanceof ApiError
          ? error.message
          : "No se pudo iniciar sesión. Volvé a intentar.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-background p-4">
      <section className="w-full max-w-sm space-y-6 rounded-xl border border-border bg-card p-6 text-card-foreground sm:p-8">
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <img
              src="/brand/nr-logo.png?v=2"
              alt=""
              width={56}
              height={56}
              className="size-14 shrink-0 object-contain"
            />
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">
                NR Sistema de Gestión
              </p>
              <h1 className="text-xl font-semibold">Iniciar sesión</h1>
            </div>
          </div>
          {import.meta.env.MODE === "demo" && (
            <p className="text-sm text-muted-foreground">
              Usuario <strong>demo</strong> · Contraseña{" "}
              <strong>DemoNR2026</strong>
            </p>
          )}
        </div>
        <form className="space-y-4" onSubmit={submit}>
          <div className="space-y-2">
            <Label htmlFor="online-username">Usuario</Label>
            <Input
              id="online-username"
              autoComplete="username"
              required
              maxLength={120}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="online-password">Contraseña</Label>
            <Input
              id="online-password"
              type="password"
              autoComplete="current-password"
              required
              maxLength={512}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button className="w-full" type="submit" disabled={busy}>
            {busy ? "Ingresando…" : "Ingresar"}
          </Button>
        </form>
      </section>
    </main>
  );
}

export function OnlineAccess({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<SessionStatus | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);

  const applySession = useCallback((next: SessionStatus) => {
    setApiCsrfToken(
      next.required && next.authenticated ? next.csrfToken : undefined,
    );
    setSession(next);
  }, []);

  const clearSession = useCallback(() => {
    applySession({ required: true, authenticated: false });
    queryClient.clear();
  }, [applySession, queryClient]);

  useEffect(() => {
    let active = true;
    void apiClient.get<SessionStatus>("/auth/session").then(
      (status) => {
        if (active) applySession(status);
      },
      () => {
        if (active) setLoadError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [applySession, attempt]);

  useEffect(() => {
    window.addEventListener(onlineSessionExpiredEvent, clearSession);
    return () =>
      window.removeEventListener(onlineSessionExpiredEvent, clearSession);
  }, [clearSession]);

  async function logout() {
    setLoggingOut(true);
    try {
      await apiClient.post("/auth/logout");
      clearSession();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearSession();
      } else {
        toast.error("No se pudo cerrar la sesión. Volvé a intentar.");
      }
    } finally {
      setLoggingOut(false);
    }
  }

  if (!session) {
    return (
      <main className="grid min-h-dvh place-items-center bg-background p-4 text-center text-sm">
        {loadError ? (
          <div className="space-y-3">
            <p role="alert">No se pudo conectar con el sistema.</p>
            <Button
              variant="outline"
              onClick={() => {
                setLoadError(false);
                setAttempt((value) => value + 1);
              }}
            >
              Reintentar
            </Button>
          </div>
        ) : (
          <p role="status" className="text-muted-foreground">
            Cargando sistema…
          </p>
        )}
      </main>
    );
  }

  if (!session.required) return children;
  if (!session.authenticated) return <LoginForm onLogin={applySession} />;
  return (
    <OnlineAccessContext.Provider value={{ logout, loggingOut }}>
      {children}
    </OnlineAccessContext.Provider>
  );
}
