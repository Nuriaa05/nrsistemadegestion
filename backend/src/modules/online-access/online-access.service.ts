import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

import type { OnlineConfig } from "../../config/online.config";
import { verifyOnlinePassword } from "./online-password";

const cookieName = "__Host-nr-session";
const sessionLifetimeSeconds = 12 * 60 * 60;
const sessionLimit = 8;
const attemptLimit = 6;
const totalAttemptLimit = 60;
const concurrentAttemptLimit = 2;
const attemptWindowMs = 60_000;
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;

type Session = { expiresAt: number; csrfToken: string };
type LoginWindow = {
  endsAt: number;
  total: number;
  byAddress: Map<string, number>;
};

function loginAddress(request: IncomingMessage): string {
  const peer = request.socket.remoteAddress ?? "unknown";
  const address = request.headers["x-nr-client-ip"];
  // The local HTTPS proxy must overwrite this header with the connection's address.
  if (
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer) &&
    typeof address === "string" &&
    isIP(address)
  )
    return address;
  return peer;
}

function sessionKey(cookie: string | undefined) {
  const prefix = `${cookieName}=`;
  const value = cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
  return value && tokenPattern.test(value) ? digest(value) : undefined;
}

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function onlineSessionCookie(token = "") {
  const lifetime = token ? sessionLifetimeSeconds : 0;
  return `${cookieName}=${token}; Max-Age=${lifetime}; Path=/; HttpOnly; Secure; SameSite=Strict`;
}

export function matchesCsrfToken(
  input: string | string[] | undefined,
  expected: string,
) {
  return (
    typeof input === "string" &&
    tokenPattern.test(input) &&
    timingSafeEqual(Buffer.from(input), Buffer.from(expected))
  );
}

@Injectable()
export class OnlineAccessService {
  private readonly sessions = new Map<string, Session>();
  private loginWindow: LoginWindow = {
    endsAt: 0,
    total: 0,
    byAddress: new Map(),
  };
  private authenticating = 0;

  constructor(private readonly config: ConfigService) {}

  getSession(cookie: string | undefined): Session | undefined {
    const key = sessionKey(cookie);
    if (!key) return undefined;
    const session = this.sessions.get(key);
    if (session && session.expiresAt > Date.now()) return session;
    this.sessions.delete(key);
    return undefined;
  }

  status(cookie: string | undefined) {
    if (!this.config.get<OnlineConfig>("online")) {
      return { required: false, authenticated: true };
    }
    const session = this.getSession(cookie);
    return session
      ? { required: true, authenticated: true, csrfToken: session.csrfToken }
      : { required: true, authenticated: false };
  }

  async login(username: string, password: string, request: IncomingMessage) {
    const online = this.config.get<OnlineConfig>("online");
    if (!online) throw new NotFoundException();

    const now = Date.now();
    if (this.loginWindow.endsAt <= now) {
      this.loginWindow = {
        endsAt: now + attemptWindowMs,
        total: 0,
        byAddress: new Map(),
      };
    }
    const window = this.loginWindow;
    const address = loginAddress(request);
    const attempts = window.byAddress.get(address) ?? 0;
    if (
      this.authenticating >= concurrentAttemptLimit ||
      window.total >= totalAttemptLimit ||
      attempts >= attemptLimit
    ) {
      throw new HttpException(
        "Demasiados intentos de acceso. Esperá un minuto y volvé a intentar.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.authenticating++;
    window.total++;
    window.byAddress.set(address, attempts + 1);
    try {
      const matches = await verifyOnlinePassword(password, online.passwordHash);
      if (!matches || username.trim() !== online.username) {
        throw new UnauthorizedException("Usuario o contraseña incorrectos.");
      }
      window.byAddress.delete(address);
      this.logout(request.headers.cookie);
      for (const [key, session] of this.sessions) {
        if (session.expiresAt <= now) this.sessions.delete(key);
      }
      if (this.sessions.size >= sessionLimit) {
        const oldest = this.sessions.keys().next().value;
        if (oldest) this.sessions.delete(oldest);
      }
      const token = randomBytes(32).toString("base64url");
      const csrfToken = randomBytes(32).toString("base64url");
      this.sessions.set(digest(token), {
        expiresAt: Date.now() + sessionLifetimeSeconds * 1000,
        csrfToken,
      });
      return { token, csrfToken };
    } finally {
      this.authenticating--;
    }
  }

  logout(cookie: string | undefined) {
    const key = sessionKey(cookie);
    if (key) this.sessions.delete(key);
  }
}
