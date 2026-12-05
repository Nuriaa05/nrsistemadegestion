import { NestFactory } from "@nestjs/core";
import { bootstrap } from "../src/main";

describe("server startup", () => {
  const originalEnv = process.env;
  let create: jest.SpyInstance;

  beforeEach(() => {
    process.env = { ...originalEnv };
    create = jest.spyOn(NestFactory, "create").mockRejectedValue(
      new Error("Nest initialization was requested"),
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = originalEnv;
  });

  it.each([undefined, "local"])(
    "requires online access before initializing the server with mode %s",
    async (mode) => {
      if (mode === undefined) delete process.env.NR_DEPLOYMENT_MODE;
      else process.env.NR_DEPLOYMENT_MODE = mode;
      process.env.NODE_ENV = "production";
      process.env.HOST = "127.0.0.1";

      await expect(bootstrap()).rejects.toThrow("NR_DEPLOYMENT_MODE=online");
      expect(create).not.toHaveBeenCalled();
    },
  );

  it("allows the explicit local launcher to initialize the local app", async () => {
    process.env.NR_DEPLOYMENT_MODE = "local";

    await expect(bootstrap({ allowLocal: true })).rejects.toThrow(
      "Nest initialization was requested",
    );
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid online credentials before initializing the server", async () => {
    process.env.NR_DEPLOYMENT_MODE = "online";
    process.env.FRONTEND_ORIGIN = "https://nr.example.test";
    process.env.NR_AUTH_USERNAME = "operador";
    delete process.env.NR_AUTH_PASSWORD_HASH;

    await expect(bootstrap()).rejects.toThrow("NR_AUTH_PASSWORD_HASH");
    expect(create).not.toHaveBeenCalled();
  });
});
