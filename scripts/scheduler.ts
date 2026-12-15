/**
 * Runs the background jobs on a timetable, for servers without cron (the Docker "jobs" service):
 *   npm run scheduler
 *
 *   every 5 minutes   job:frequent  (task reminders, push and email retries)
 *   02:00 Dubai       job:daily     (housekeeping, expiry and overdue reminders)
 *   01:30 Dubai       ops/backup.sh (only when BACKUP_DIR is set)
 *
 * Each job runs in its own process, so one failing doesn't stop the others; a job still running when its
 * next turn comes is not started twice.
 */
import { spawn } from "node:child_process";

type Job = { name: string; command: string; args: string[]; due: (now: Date, last: Date | null) => boolean };

const tsx = (script: string) => ["--conditions=react-server", "--import", "tsx", script];

/** Hours and minutes in Dubai (UTC+4, no daylight saving). */
function dubai(now: Date) {
  const d = new Date(now.getTime() + 4 * 3_600_000);
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}

const dailyAt = (hour: number, minute: number) => (now: Date, last: Date | null) => {
  const t = dubai(now);
  const passed = t.hour > hour || (t.hour === hour && t.minute >= minute);
  return passed && (!last || dubai(last).day !== t.day);
};

const jobs: Job[] = [
  {
    name: "frequent",
    command: process.execPath,
    args: tsx("scripts/frequent-jobs.ts"),
    due: (now, last) => !last || now.getTime() - last.getTime() >= 5 * 60_000 - 1000,
  },
  { name: "daily", command: process.execPath, args: tsx("scripts/daily-jobs.ts"), due: dailyAt(2, 0) },
];
if (process.env.BACKUP_DIR) jobs.push({ name: "backup", command: "bash", args: ["ops/backup.sh"], due: dailyAt(1, 30) });

const lastRun = new Map<string, Date>();
const running = new Set<string>();

function run(job: Job) {
  running.add(job.name);
  lastRun.set(job.name, new Date());
  const child = spawn(job.command, job.args, { stdio: "inherit", env: process.env });
  child.on("exit", (code) => {
    running.delete(job.name);
    if (code !== 0) console.error(JSON.stringify({ level: "error", job: job.name, exitCode: code, at: new Date().toISOString() }));
  });
}

function tick() {
  const now = new Date();
  for (const job of jobs) {
    if (!running.has(job.name) && job.due(now, lastRun.get(job.name) ?? null)) run(job);
  }
}

// The daily jobs are safe to repeat, so after a restart they run again if their time has passed today. A backup
// is not repeated on every restart: one started after 01:30 waits for tomorrow.
const backup = jobs.find((j) => j.name === "backup");
if (backup?.due(new Date(), null)) lastRun.set(backup.name, new Date());
console.log(JSON.stringify({ job: "scheduler", started: new Date().toISOString(), jobs: jobs.map((j) => j.name) }));
tick();
setInterval(tick, 30_000);
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => process.exit(0));
