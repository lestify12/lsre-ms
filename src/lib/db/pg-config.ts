import type { PoolConfig } from "pg";

/**
 * Connection settings for node-postgres from DATABASE_URL, shared by the app and the scripts.
 *
 * DATABASE_CA_CERT (optional): the database's CA certificate as PEM text, for hosting with no files to point
 * `sslrootcert` at (Vercel). The connection is then encrypted and the server's certificate and name verified;
 * any sslmode/sslrootcert in the URL are ignored. Escaped "\n" sequences are accepted for one-line values.
 */
export function pgConfig(connectionString: string): PoolConfig {
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n").trim();
  if (!ca) return { connectionString };
  const url = new URL(connectionString);
  for (const param of ["sslmode", "sslrootcert", "sslcert", "sslkey", "uselibpqcompat"]) url.searchParams.delete(param);
  return { connectionString: url.toString(), ssl: { ca, rejectUnauthorized: true } };
}
