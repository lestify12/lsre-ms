import "server-only";
import net from "node:net";
import tls from "node:tls";

/**
 * Temporary diagnostic: can this server reach the mail host's IMAP and SMTP ports? Returns the first line each
 * port answers (a greeting such as "* OK" or "220"), or the error. Sends nothing and logs in to nothing.
 */
function probe(host: string, port: number, secure: boolean): Promise<{ port: number; ok: boolean; ms: number; detail: string }> {
  const started = Date.now();
  return new Promise((resolve) => {
    const done = (ok: boolean, detail: string) => {
      socket.destroy();
      resolve({ port, ok, ms: Date.now() - started, detail: detail.slice(0, 120) });
    };
    const socket = secure ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
    socket.setTimeout(8000, () => done(false, "timeout"));
    socket.once("data", (d) => done(true, d.toString().split("\r\n")[0] ?? ""));
    socket.once("error", (e) => done(false, e.message));
  });
}

export async function runMailProbe() {
  const host = process.env.SMTP_HOST || "mail.luxesignaturerealestate.com";
  const results = await Promise.all([probe(host, 993, true), probe(host, 143, false), probe(host, 465, true), probe(host, 587, false)]);
  return { job: "mailcheck", host, results };
}
