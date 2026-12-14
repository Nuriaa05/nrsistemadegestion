import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import type { IncomingMessage, ServerResponse } from "node:http";

import type { OnlineConfig } from "../../config/online.config";
import { matchesCsrfToken, OnlineAccessService } from "./online-access.service";

const guestAccess = "nr:online-guest";
type GuestEndpoint = "auth" | "health" | "shared-invoice";

export const AllowOnlineGuest = (endpoint: GuestEndpoint) =>
  SetMetadata(guestAccess, endpoint);

@Injectable()
export class OnlineAccessGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService,
    private readonly access: OnlineAccessService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const { headers, method } = http.getRequest<IncomingMessage>();
    const guest = this.reflector.get<GuestEndpoint | undefined>(
      guestAccess,
      context.getHandler(),
    );
    if (guest === "health") return true;

    const online = this.config.get<OnlineConfig>("online");
    if (!online) {
      const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
      const forwardedHost = headers["x-forwarded-host"];
      if (
        !loopback.test(headers.host ?? "") ||
        (forwardedHost !== undefined &&
          (typeof forwardedHost !== "string" || !loopback.test(forwardedHost)))
      ) {
        throw new ForbiddenException(
          "Accedé desde la dirección local del sistema.",
        );
      }
      return true;
    }

    http.getResponse<ServerResponse>().setHeader("Cache-Control", "no-store");
    const write = method !== "GET" && method !== "HEAD";
    if (
      headers.host?.toLowerCase() !== online.publicHost ||
      (write &&
        (headers.origin !== online.origin ||
          headers["sec-fetch-site"] === "cross-site"))
    ) {
      throw new ForbiddenException(
        "Accedé desde la dirección oficial del sistema.",
      );
    }
    if (guest === "auth" || guest === "shared-invoice") return true;

    const session = this.access.getSession(headers.cookie);
    if (!session)
      throw new UnauthorizedException("Iniciá sesión para continuar.");
    if (
      write &&
      !matchesCsrfToken(headers["x-nr-csrf-token"], session.csrfToken)
    ) {
      throw new ForbiddenException({
        code: "NR_SESSION_CSRF",
        message: "La sesión cambió. Volvé a intentar.",
      });
    }
    return true;
  }
}
