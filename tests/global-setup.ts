import { execFileSync } from "node:child_process";
import path from "node:path";

/** Migrates the test database and loads the demo data before the test run. */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://lsre:lsre@localhost:5432/lsre_test";
  const root = path.resolve(import.meta.dirname, "..");
  const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: url, NODE_ENV: "test" };
  for (const args of [["scripts/migrate.ts"], ["scripts/seed.ts", "--reset"]]) {
    execFileSync(process.execPath, ["--import", "tsx", ...args], { cwd: root, env, stdio: "pipe" });
  }
}
