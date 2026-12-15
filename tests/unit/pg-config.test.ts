import { afterEach, describe, expect, it } from "vitest";
import { pgConfig } from "@/lib/db/pg-config";

describe("database connection settings", () => {
  afterEach(() => {
    delete process.env.DATABASE_CA_CERT;
  });

  it("uses the URL as it is without a CA certificate", () => {
    expect(pgConfig("postgres://u:p@db:5432/lsre?sslmode=require")).toEqual({ connectionString: "postgres://u:p@db:5432/lsre?sslmode=require" });
  });

  it("verifies the server against DATABASE_CA_CERT and drops conflicting URL settings", () => {
    process.env.DATABASE_CA_CERT = "-----BEGIN CERTIFICATE-----\\nAAAA\\n-----END CERTIFICATE-----";
    const config = pgConfig("postgres://postgres.ref:p%40ss@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require&sslrootcert=/x.crt");
    expect(config.connectionString).toBe("postgres://postgres.ref:p%40ss@aws-0-ap-south-1.pooler.supabase.com:6543/postgres");
    expect(config.ssl).toEqual({ ca: "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----", rejectUnauthorized: true });
  });
});
