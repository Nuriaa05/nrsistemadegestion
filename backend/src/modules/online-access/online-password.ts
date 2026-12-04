import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const onlinePasswordHashPattern =
  /^scrypt:([a-f0-9]{32}):([a-f0-9]{64})$/;

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      32,
      {
        N: 32768,
        r: 8,
        p: 3,
        maxmem: 48 * 1024 * 1024,
      },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

export async function verifyOnlinePassword(password: string, hash: string) {
  const match = onlinePasswordHashPattern.exec(hash);
  if (!match) return false;
  const actual = await deriveKey(password, Buffer.from(match[1], "hex"));
  return timingSafeEqual(actual, Buffer.from(match[2], "hex"));
}

async function generateOnlineSecrets() {
  const password = randomBytes(24).toString("base64url");
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  console.log("Contraseña de acceso:", password);
  console.log(
    `NR_AUTH_PASSWORD_HASH=scrypt:${salt.toString("hex")}:${key.toString("hex")}`,
  );
  console.log(`NR_FISCAL_ENCRYPTION_KEY=${randomBytes(32).toString("hex")}`);
}

if (require.main === module) {
  void generateOnlineSecrets().catch(() => {
    console.error("No se pudieron generar los secretos online.");
    process.exitCode = 1;
  });
}
