/**
 * The S3 storage driver, against an S3-compatible server. Runs only when S3_TEST_ENDPOINT is set, e.g. with
 * a local moto server:
 *   pip install "moto[server]" && moto_server -p 5005 &
 *   S3_TEST_ENDPOINT=http://127.0.0.1:5005 npx vitest run tests/unit/storage-s3.test.ts
 */
import { AwsClient } from "aws4fetch";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const endpoint = process.env.S3_TEST_ENDPOINT;

describe.skipIf(!endpoint)("S3 storage driver", () => {
  const saved = { ...process.env };
  let storage: typeof import("@/lib/storage");
  let uploads: typeof import("@/lib/uploads");

  beforeAll(async () => {
    Object.assign(process.env, {
      STORAGE_DRIVER: "s3",
      S3_ENDPOINT: endpoint,
      S3_BUCKET: "lsre-test",
      S3_REGION: "us-east-1",
      S3_ACCESS_KEY_ID: "test",
      S3_SECRET_ACCESS_KEY: "test",
      AUTH_SECRET: "test-secret",
    });
    const admin = new AwsClient({ accessKeyId: "test", secretAccessKey: "test", service: "s3", region: "us-east-1" });
    await admin.fetch(`${endpoint}/lsre-test`, { method: "PUT" });
    storage = await import("@/lib/storage");
    uploads = await import("@/lib/uploads");
  });
  afterAll(() => {
    process.env = saved;
  });

  it("stores, reads, sizes and deletes a file", async () => {
    const key = await storage.putObject(Buffer.from("hello"), { encrypt: false, contentType: "text/plain" });
    expect((await storage.getObject(key, { encrypted: false })).toString()).toBe("hello");
    expect(await storage.objectSize(key)).toBe(5);
    await storage.deleteObject(key);
    expect(await storage.objectSize(key)).toBeNull();
    await storage.deleteObject(key); // already gone: no error
  });

  it("stores sensitive files encrypted and decrypts them on read", async () => {
    const key = await storage.putObject(Buffer.from("passport scan"), { encrypt: true });
    const raw = await storage.getObject(key, { encrypted: false });
    expect(raw.toString()).not.toContain("passport");
    expect((await storage.getObject(key, { encrypted: true })).toString()).toBe("passport scan");
    const res = await storage.fileResponse({ key, encrypted: true, mimeType: "application/pdf", fileName: "p.pdf", cacheControl: "private, no-store" });
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe("passport scan");
  });

  it("redirects unencrypted downloads to a signed address that stays the same within the hour", async () => {
    const key = await storage.putObject(Buffer.from("jpeg bytes"), { encrypt: false, contentType: "image/jpeg" });
    const first = await storage.fileResponse({ key, encrypted: false, mimeType: "image/jpeg", cacheControl: "public, max-age=3600" });
    const second = await storage.fileResponse({ key, encrypted: false, mimeType: "image/jpeg", cacheControl: "public, max-age=3600" });
    expect(first.status).toBe(302);
    expect(first.headers.get("cache-control")).toBe("public, max-age=600");
    const location = first.headers.get("location")!;
    expect(second.headers.get("location")).toBe(location);
    const fetched = await fetch(location);
    expect(fetched.status).toBe(200);
    expect(fetched.headers.get("content-type")).toBe("image/jpeg");
    expect(await fetched.text()).toBe("jpeg bytes");
  });

  it("lets a browser upload straight to storage", async () => {
    const target = (await storage.directUploadTarget("incoming/user-1", "application/pdf"))!;
    expect(target.key.startsWith("incoming/user-1/")).toBe(true);
    const put = await fetch(target.url, { method: "PUT", headers: target.headers, body: "%PDF-1.7" });
    expect(put.ok).toBe(true);
    expect(await storage.objectSize(target.key)).toBe(8);
  });

  it("caps encrypted files at 4 MB, since the app decrypts them on every download", () => {
    expect(storage.maxEncryptedBytes()).toBe(4 * 1024 * 1024);
  });

  it("turns uploaded files back into form files for the action, for the uploader only", async () => {
    const [target] = (await uploads.prepareDirectUploads("user-1", [{ name: "deed.pdf", type: "application/pdf", size: 8 }]))!;
    expect((await fetch(target.url, { method: "PUT", headers: target.headers, body: "%PDF-1.7" })).ok).toBe(true);

    const form = new FormData();
    form.append("docType", "title_deed");
    form.append("file__upload", target.token);
    const keys: string[] = [];
    await uploads.resolveDirectUploads(form, "user-1", keys);
    const file = form.get("file") as File;
    expect(file.name).toBe("deed.pdf");
    expect(file.type).toBe("application/pdf");
    expect(await file.text()).toBe("%PDF-1.7");
    expect(form.has("file__upload")).toBe(false);
    await uploads.discardUploads(keys);
    expect(await storage.objectSize(keys[0])).toBeNull();

    const other = new FormData();
    other.append("file__upload", target.token);
    await expect(uploads.resolveDirectUploads(other, "user-2", [])).rejects.toMatchObject({ code: "invalid_input" });
    const forged = new FormData();
    forged.append("file__upload", target.token.replace(/.$/, (c) => (c === "A" ? "B" : "A")));
    await expect(uploads.resolveDirectUploads(forged, "user-1", [])).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("refuses an upload larger than announced", async () => {
    const [target] = (await uploads.prepareDirectUploads("user-1", [{ name: "a.jpg", type: "image/jpeg", size: 3 }]))!;
    await fetch(target.url, { method: "PUT", headers: target.headers, body: "more than three bytes" });
    const form = new FormData();
    form.append("photos__upload", target.token);
    const keys: string[] = [];
    await expect(uploads.resolveDirectUploads(form, "user-1", keys)).rejects.toMatchObject({ code: "file_too_large" });
    await uploads.discardUploads(keys);
  });
});
