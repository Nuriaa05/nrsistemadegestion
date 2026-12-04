import { readOnlineConfig, type OnlineConfig } from "./online.config";

export type AppConfig = {
  host: string;
  port: number;
  frontendOrigin: string;
  frontendDistDir?: string;
  databaseUrl: string;
  backupDir: string;
  backupSchedulerEnabled: boolean;
  online: OnlineConfig | null;
};

function toPort(value: string | undefined): number {
  const port = Number(value);
  return Number.isInteger(port) && port >= 0 && port <= 65535 ? port : 3003;
}

export const appConfig = (): AppConfig => {
  const host = process.env.HOST ?? "127.0.0.1";
  const frontendOrigin = process.env.FRONTEND_ORIGIN ?? "http://127.0.0.1:8082";
  const online = readOnlineConfig(frontendOrigin);
  if (online && (!process.env.DATABASE_URL?.trim() || !process.env.BACKUP_DIR?.trim())) {
    throw new Error("Configurá DATABASE_URL y BACKUP_DIR para los datos del servidor online.");
  }
  return {
    host,
    port: toPort(process.env.PORT),
    frontendOrigin: online?.origin ?? frontendOrigin,
    frontendDistDir: process.env.FRONTEND_DIST_DIR?.trim() || undefined,
    databaseUrl: process.env.DATABASE_URL ?? "file:./core.db",
    backupDir: process.env.BACKUP_DIR ?? "backups",
    backupSchedulerEnabled: process.env.NODE_ENV !== "test",
    online,
  };
};
