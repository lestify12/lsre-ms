import { CamelCasePlugin, Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { DB } from "../db-types";
import { pgConfig } from "./pg-config";

// DATE columns stay as 'YYYY-MM-DD' strings (no timezone shifting).
// NUMERIC columns stay as strings (exact money values).
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export type Database = Kysely<DB>;

export function createDb(connectionString = process.env.DATABASE_URL): Database {
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  return new Kysely<DB>({
    dialect: new PostgresDialect({
      pool: new pg.Pool(
        process.env.VERCEL
          ? // Serverless: many short-lived instances, each needing few connections (through Supabase's pooler).
            { ...pgConfig(connectionString), max: 5, idleTimeoutMillis: 10_000 }
          : { ...pgConfig(connectionString), max: 10 },
      ),
    }),
    plugins: [new CamelCasePlugin()],
  });
}
