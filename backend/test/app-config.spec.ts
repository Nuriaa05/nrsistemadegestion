import { appConfig } from "../src/config/app.config";

describe("appConfig", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("allows PORT=0 so desktop can receive an OS-assigned loopback port", () => {
    process.env.PORT = "0";

    expect(appConfig().port).toBe(0);
  });

  it("enables the backup scheduler in the runtime and disables it during tests", () => {
    process.env.NODE_ENV = "development";
    expect(appConfig().backupSchedulerEnabled).toBe(true);

    process.env.NODE_ENV = "test";
    expect(appConfig().backupSchedulerEnabled).toBe(false);
  });

  it("rejects online mode with an HTTP origin or missing secrets", () => {
    process.env.NR_DEPLOYMENT_MODE = "online";
    process.env.FRONTEND_ORIGIN = "http://nr.example.test";
    expect(() => appConfig()).toThrow("FRONTEND_ORIGIN");

    process.env.FRONTEND_ORIGIN = "https://nr.example.test";
    process.env.NR_AUTH_USERNAME = "operador";
    delete process.env.NR_AUTH_PASSWORD_HASH;
    expect(() => appConfig()).toThrow("NR_AUTH_PASSWORD_HASH");

    process.env.NR_AUTH_PASSWORD_HASH = `scrypt:${"11".repeat(16)}:${"22".repeat(32)}`;
    delete process.env.NR_FISCAL_ENCRYPTION_KEY;
    expect(() => appConfig()).toThrow("NR_FISCAL_ENCRYPTION_KEY");
  });
});
