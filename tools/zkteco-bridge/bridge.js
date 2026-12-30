/**
 * LSRE HRIS — fingerprint machine bridge.
 *
 * Runs on an office computer on the same network as the ZKTeco machine. Each run reads everyone enrolled on the
 * machine and its punches, and sends them to the HRIS with the machine key (HRIS → Settings → Fingerprint machine).
 * The HRIS skips punches it already has, so running it again is safe. No database password lives on this computer.
 *
 *   npm install
 *   cp .env.example .env      (fill in HRIS_MACHINE_KEY)
 *   node bridge.js
 */
const fs = require("node:fs");
const path = require("node:path");
const ZKLib = require("node-zklib");

// Minimal .env reader (no extra packages).
const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const {
  ZK_IP = "192.168.1.240",
  ZK_PORT = "4370",
  ZK_TIMEOUT = "10000",
  ZK_INPORT = "4000",
  HRIS_URL = "https://hris.luxesignaturerealestate.com",
  HRIS_MACHINE_KEY = "",
  DAYS_BACK = "45",
} = process.env;

const pad = (n) => String(n).padStart(2, "0");
// The machine keeps local (Dubai) time and this computer reads it as local time: send it as it is.
const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

async function send(body) {
  const res = await fetch(`${HRIS_URL.replace(/\/$/, "")}/api/hris/punches`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${HRIS_MACHINE_KEY}` },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HRIS answered ${res.status}: ${json.error || "error"}${res.status === 401 ? " (check HRIS_MACHINE_KEY)" : ""}`);
  return json;
}

(async () => {
  if (!HRIS_MACHINE_KEY) throw new Error("HRIS_MACHINE_KEY is empty: make a key in HRIS → Settings and put it in .env");
  const zk = new ZKLib(ZK_IP, Number(ZK_PORT), Number(ZK_TIMEOUT), Number(ZK_INPORT));
  let users = [];
  let logs = [];
  let serial;
  try {
    console.log(`Connecting to the machine at ${ZK_IP}:${ZK_PORT}…`);
    await zk.createSocket();
    serial = await zk.getSerialNumber?.().catch(() => undefined);
    users = (await zk.getUsers())?.data || [];
    logs = (await zk.getAttendances())?.data || [];
  } catch (e) {
    // Tell the HRIS so Settings shows the problem, then stop.
    const msg = (e && (e.message || e.toString())) || "could not read the machine";
    await send({ error: `Bridge could not read the machine: ${String(msg).slice(0, 300)}` }).catch(() => {});
    throw e;
  } finally {
    await zk.disconnect().catch(() => {});
  }

  const since = Date.now() - Number(DAYS_BACK) * 86_400_000;
  const people = users.map((u) => ({ id: String(u.userId ?? u.uid), name: (u.name || "").trim() || undefined }));
  const punches = logs
    .map((l) => ({ id: String(l.deviceUserId ?? l.userId ?? l.uid), at: new Date(l.recordTime ?? l.timestamp) }))
    .filter((p) => !Number.isNaN(p.at.getTime()) && p.at.getTime() >= since)
    .map((p) => ({ id: p.id, at: local(p.at) }));
  console.log(`Machine: ${people.length} people, ${punches.length} punches in the last ${DAYS_BACK} days.`);

  let inserted = 0;
  const BATCH = 5000;
  for (let i = 0; i < Math.max(punches.length, 1); i += BATCH) {
    const r = await send({ serial: typeof serial === "string" ? serial : undefined, users: i === 0 ? people : [], punches: punches.slice(i, i + BATCH) });
    inserted += r.inserted || 0;
  }
  console.log(`Done: ${inserted} new punch(es) sent to the HRIS.`);
  process.exit(0);
})().catch((e) => {
  console.error("Failed:", e.message || e);
  process.exit(1);
});
