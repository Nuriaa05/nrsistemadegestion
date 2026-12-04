import { ConfigService } from "@nestjs/config";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BillingCredentials } from "../src/modules/billing/billing-credentials";

it("stores online fiscal profiles encrypted and rejects the wrong key", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "nr-fiscal-test-"));
  const storage = (key: string) =>
    new BillingCredentials(
      new ConfigService({
        backupDir: join(dataDir, "backups"),
        online: { fiscalEncryptionKey: Buffer.from(key.repeat(32), "hex") },
      }),
    );
  const state = { environment: "production", profiles: {} } as const;
  try {
    const credentials = storage("ab");
    await credentials.write(state);
    const file = join(dataDir, ".nr-fiscal", "credentials.enc");
    const encrypted = await readFile(file, "utf8");
    expect(encrypted).not.toContain("production");
    await storage("ab").write(state);
    expect(await readFile(file, "utf8")).not.toBe(encrypted);
    await expect(storage("ab").read()).resolves.toEqual(state);
    await expect(storage("cd").read()).rejects.toThrow(
      "No se pudieron descifrar las credenciales fiscales del servidor.",
    );
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
