import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { IncomingMessage } from "node:http";
import type { OnlineConfig } from "../../config/online.config";

@Injectable()
export class BillingOriginGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    return this.assertAllowed(
      context.switchToHttp().getRequest<IncomingMessage>(),
    );
  }

  assertAllowed({ headers, method }: IncomingMessage): true {
    // In online mode the global guard validates the session, origin and CSRF token.
    if (this.config.get<OnlineConfig>("online")) return true;

    if (
      !/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(headers.host ?? "")
    ) {
      throw new ForbiddenException(
        "La facturación requiere acceder desde el sistema local.",
      );
    }
    if (method === "GET") return true;

    const allowedOrigin = this.config.get<string>("frontendOrigin");
    const localOrigin = `http://127.0.0.1:${this.config.get<number>("port")}`;
    if (
      headers["sec-fetch-site"] === "cross-site" ||
      (headers.origin &&
        headers.origin !== allowedOrigin &&
        headers.origin !== localOrigin)
    ) {
      throw new ForbiddenException(
        "La operación fiscal debe iniciarse desde el sistema.",
      );
    }
    return true;
  }
}
