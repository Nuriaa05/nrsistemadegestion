import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { spawn } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  randomBytes,
  randomUUID,
  X509Certificate,
} from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { OnlineConfig } from "../../config/online.config";
import type { FiscalEnvironment, FiscalIssuer } from "./fiscal-document";

export type AccessTicket = { token: string; sign: string; expiresAt: string };
export type BillingProfile = {
  enabled: boolean;
  automatic?: boolean;
  issuer: FiscalIssuer;
  certificate: string;
  privateKey: string;
  ticket?: AccessTicket;
  registryTicket?: AccessTicket;
};
export type BillingState = {
  environment: FiscalEnvironment;
  profiles: Partial<Record<FiscalEnvironment, BillingProfile>>;
};

export function validateCertificate(certificate: string, key: string) {
  try {
    const cert = new X509Certificate(certificate);
    const privateKey = createPrivateKey(key);
    const now = Date.now();
    if (
      privateKey.asymmetricKeyType !== "rsa" ||
      !cert.checkPrivateKey(privateKey) ||
      now < Date.parse(cert.validFrom) ||
      now >= Date.parse(cert.validTo)
    ) {
      throw new Error("Invalid key, certificate or validity");
    }
    return {
      certificate: cert.toString(),
      privateKey: privateKey
        .export({ format: "pem", type: "pkcs8" })
        .toString(),
    };
  } catch {
    throw new BadRequestException(
      "El certificado y la clave RSA deben coincidir y estar vigentes. Usá una clave PEM sin contraseña.",
    );
  }
}

function dpapi(input: string, action: "Protect" | "Unprotect") {
  return new Promise<string>((resolveResult, reject) => {
    const script =
      "Add-Type -AssemblyName System.Security; " +
      "$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd()); " +
      "[Console]::Out.Write([Convert]::ToBase64String(" +
      `[Security.Cryptography.ProtectedData]::${action}($bytes, $null, 'CurrentUser')))`;
    const powershell = resolve(
      process.env.SystemRoot ?? "C:/Windows",
      "System32/WindowsPowerShell/v1.0/powershell.exe",
    );
    const child = spawn(
      powershell,
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$ErrorActionPreference='Stop'; " + script,
      ],
      {
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
        timeout: 15_000,
      },
    );
    const unavailable = () =>
      new ServiceUnavailableException(
        "No se pudo acceder a las credenciales fiscales protegidas de este usuario de Windows.",
      );
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      output += chunk;
    });
    child.stdin.on("error", () => reject(unavailable()));
    child.on("error", () => reject(unavailable()));
    child.on("close", (code) =>
      code === 0 && output ? resolveResult(output) : reject(unavailable()),
    );
    child.stdin.end(input);
  });
}

const storedCredentialsContext = Buffer.from("NR/fiscal-credentials/v1");

function encryptCredentials(state: BillingState, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  cipher.setAAD(storedCredentialsContext);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(state), "utf8"), cipher.final()]);
  return ["v1", ...[iv, cipher.getAuthTag(), encrypted].map((value) => value.toString("base64url"))].join(".");
}

function decryptCredentials(value: string, key: Buffer): BillingState {
  try {
    const parts = value.split(".");
    if (parts.length !== 4 || parts[0] !== "v1" ||
      !parts.slice(1).every((part) => /^[a-zA-Z0-9_-]+$/.test(part))) {
      throw new Error("Invalid envelope");
    }
    const [, nonce, tag, body] = parts.map((part) => Buffer.from(part, "base64url"));
    if (nonce.length !== 12 || tag.length !== 16) throw new Error("Invalid envelope");
    const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 });
    decipher.setAAD(storedCredentialsContext);
    decipher.setAuthTag(tag);
    const data = Buffer.concat([decipher.update(body), decipher.final()]);
    return JSON.parse(data.toString("utf8")) as BillingState;
  } catch {
    throw new ServiceUnavailableException(
      "No se pudieron descifrar las credenciales fiscales del servidor.",
    );
  }
}

@Injectable()
export class BillingCredentials {
  constructor(private readonly config: ConfigService) {}

  private get encryptionKey() {
    return this.config.get<OnlineConfig>("online")?.fiscalEncryptionKey;
  }

  private file(online: boolean) {
    const dataDir = dirname(
      resolve(this.config.getOrThrow<string>("backupDir")),
    );
    return resolve(dataDir, ".nr-fiscal", online ? "credentials.enc" : "credentials.dpapi");
  }

  async read(): Promise<BillingState> {
    const key = this.encryptionKey;
    let protectedData: string;
    try {
      protectedData = await readFile(this.file(Boolean(key)), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return { environment: "homologation", profiles: {} };
    }
    if (key) return decryptCredentials(protectedData, key);
    const data = await dpapi(protectedData, "Unprotect");
    return JSON.parse(
      Buffer.from(data, "base64").toString("utf8"),
    ) as BillingState;
  }

  async write(state: BillingState): Promise<void> {
    const key = this.encryptionKey;
    const data = key
      ? encryptCredentials(state, key)
      : await dpapi(Buffer.from(JSON.stringify(state)).toString("base64"), "Protect");
    const file = this.file(Boolean(key));
    const staging = file + "." + randomUUID();
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    try {
      await writeFile(staging, data, { flag: "wx", mode: 0o600 });
      await rename(staging, file);
    } finally {
      await rm(staging, { force: true });
    }
  }
}
