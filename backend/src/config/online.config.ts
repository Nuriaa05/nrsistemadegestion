import { onlinePasswordHashPattern } from "../modules/online-access/online-password";

export type OnlineConfig = {
  origin: string;
  publicHost: string;
  username: string;
  passwordHash: string;
  fiscalEncryptionKey: Buffer;
};

export function readOnlineConfig(frontendOrigin: string): OnlineConfig | null {
  const mode = process.env.NR_DEPLOYMENT_MODE ?? "local";
  if (mode === "local") return null;
  if (mode !== "online") {
    throw new Error("NR_DEPLOYMENT_MODE debe ser local u online.");
  }

  const url = URL.parse(frontendOrigin);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("FRONTEND_ORIGIN debe indicar el origen HTTPS de NR.");
  }

  const username = process.env.NR_AUTH_USERNAME?.trim();
  if (!username || username.length > 120) {
    throw new Error("Configurá NR_AUTH_USERNAME para el modo online.");
  }

  const passwordHash = process.env.NR_AUTH_PASSWORD_HASH ?? "";
  if (!onlinePasswordHashPattern.test(passwordHash)) {
    throw new Error(
      "Configurá NR_AUTH_PASSWORD_HASH con el hash generado para NR.",
    );
  }

  const fiscalKey = process.env.NR_FISCAL_ENCRYPTION_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(fiscalKey)) {
    throw new Error(
      "Configurá NR_FISCAL_ENCRYPTION_KEY con una clave hexadecimal de 32 bytes.",
    );
  }

  return {
    origin: url.origin,
    publicHost: url.host,
    username,
    passwordHash,
    fiscalEncryptionKey: Buffer.from(fiscalKey, "hex"),
  };
}
