import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // `server-only` throws outside React Server Components; tests call server code directly.
      "server-only": path.resolve(import.meta.dirname, "tests/server-only-stub.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://lsre:lsre@localhost:5432/lsre_test",
      // Uploaded test files go to a throwaway folder, encrypted with a fixed test-only key.
      STORAGE_DIR: path.join(os.tmpdir(), "lsre-test-storage"),
      DOCUMENT_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      AUTH_SECRET: "test-only-auth-secret",
    },
    // Integration tests share one database; run files one at a time.
    fileParallelism: false,
  },
});
