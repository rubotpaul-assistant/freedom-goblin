import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { openDatabase } from "./database.js";
import { FreedomService } from "./service.js";

export function applicationDataDir(): string {
  return resolve(
    process.env.WORKSHOP_DATA_DIR ??
      process.env.FREEDOM_DATA_DIR ??
      join(homedir(), ".local", "share", "freedom-goblin"),
  );
}
export function createService(): FreedomService {
  const dir = applicationDataDir();
  return new FreedomService(openDatabase(join(dir, "freedom.sqlite3")), dir);
}
