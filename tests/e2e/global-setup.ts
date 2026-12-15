import { execFileSync } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export default async function globalSetup() {
  // Ensure schema is applied to the e2e sqlite DB before tests run.
  // This uses Prisma "db push" to keep it fast and deterministic.
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const cwd = path.resolve(__dirname, "../.."); // project root
  const databasePath = path.join(cwd, "prisma", "e2e.db");
  closeSync(openSync(databasePath, "a"));
  const options = {
    cwd,
    stdio: "inherit" as const,
    env: {
      ...process.env,
      DATABASE_URL: `file:${databasePath.replace(/\\/g, "/")}`,
    },
  };
  execFileSync(process.execPath, [path.join(cwd, "scripts/use-db-schema.mjs"), "sqlite"], options);
  execFileSync(process.execPath, [path.join(cwd, "node_modules/prisma/build/index.js"), "db", "push", "--force-reset"], options);
}
