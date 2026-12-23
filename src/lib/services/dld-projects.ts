import "server-only";
import type { Kysely } from "kysely";
import type { DB, ProjectStatus } from "../db-types";
import { audit, getDb, withActor } from "../db";
import { can, type CurrentUser } from "../auth/permissions";
import { csvRecords } from "../csv";
import { DomainError } from "../errors";
import { DLD_COLUMNS } from "../dld-columns";

/**
 * Imports the Dubai Land Department's register of projects (Dubai Pulse open data, "DLD Projects", CSV) into
 * Off-plan projects: every developer and every project that is not finished or cancelled.
 *
 * The register gives names, developer, status, % complete, start and end dates and the escrow account, not prices
 * or payment plans. Projects are matched by their DLD project number, then by developer and name; a re-import
 * updates status, % complete, handover date and escrow account and leaves everything agents entered alone.
 * Dubai Pulse refuses connections from outside the UAE, so the file is downloaded in the office and uploaded here.
 */


type Field = keyof typeof DLD_COLUMNS;
const pick = (r: Record<string, string>, f: Field) => {
  for (const k of DLD_COLUMNS[f]) if (r[k]?.trim()) return r[k].trim();
  return undefined;
};

/** DLD dates come as 2024-03-31, 31-03-2024 or 31/03/2024, sometimes with a time. */
export function dldDate(v: string | undefined): string | null {
  if (!v) return null;
  const s = v.trim().split(/[ T]/)[0];
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  let y: string, mo: string, d: string;
  if (m) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s))) [, d, mo, y] = m;
  else return null;
  const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

/** DLD status words to ours; null for projects that are done or cancelled (not off-plan). */
export function dldStatus(v: string | undefined, percent: number | null): ProjectStatus | null {
  const s = (v ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (/finish|complet|deliver|handed/.test(s) || (percent !== null && percent >= 100)) return null;
  if (/cancel/.test(s)) return null;
  if (/stop|frozen|freez|hold|suspend/.test(s)) return "on_hold";
  if (/pending|notstarted|new|condition|planning/.test(s)) return "pre_launch";
  return "under_construction";
}

export type DldImportReport = {
  rows: number;
  offPlan: number;
  skippedFinished: number;
  newDevelopers: number;
  newProjects: number;
  updatedProjects: number;
  errors: { row: number; message: string }[];
  committed: boolean;
};

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export async function importDldProjects(actor: CurrentUser, csvText: string, commit: boolean): Promise<DldImportReport> {
  if (!can(actor, "manageSettings")) throw new DomainError("forbidden");
  const records = csvRecords(csvText.replace(/^\uFEFF/, ""));
  const report: DldImportReport = { rows: records.length, offPlan: 0, skippedFinished: 0, newDevelopers: 0, newProjects: 0, updatedProjects: 0, errors: [], committed: false };
  if (records.length === 0) throw new DomainError("invalid_input");
  if (!pick(records[0], "name") && !records.some((r) => pick(r, "name"))) {
    report.errors.push({ row: 1, message: `No project name column. Expected one of: ${DLD_COLUMNS.name.join(", ")}` });
    return report;
  }

  type Row = {
    row: number;
    number: string | null;
    name: string;
    nameAr: string | null;
    developer: string;
    developerAr: string | null;
    status: ProjectStatus;
    percent: number | null;
    start: string | null;
    end: string | null;
    escrow: string | null;
    area: string | null;
    areaId: string | null;
  };
  const rows: Row[] = [];
  records.forEach((r, i) => {
    const row = i + 2;
    const name = pick(r, "name");
    const developer = pick(r, "developer");
    if (!name || !developer) {
      report.errors.push({ row, message: !name ? "Project name is empty" : "Developer name is empty" });
      return;
    }
    const pct = pick(r, "percent");
    const percent = pct !== undefined && Number.isFinite(Number(pct.replace("%", ""))) ? Math.max(0, Math.min(100, Number(pct.replace("%", "")))) : null;
    const status = dldStatus(pick(r, "status"), percent);
    if (!status) {
      report.skippedFinished++;
      return;
    }
    rows.push({
      row,
      number: pick(r, "number") ?? null,
      name: name.slice(0, 200),
      nameAr: pick(r, "nameAr")?.slice(0, 200) ?? null,
      developer: developer.slice(0, 200),
      developerAr: pick(r, "developerAr")?.slice(0, 200) ?? null,
      status,
      percent,
      start: dldDate(pick(r, "start")),
      end: dldDate(pick(r, "end")),
      escrow: pick(r, "escrow")?.slice(0, 60) ?? null,
      area: pick(r, "area") ?? null,
      areaId: pick(r, "areaId") ?? null,
    });
  });
  report.offPlan = rows.length;

  /** With `write` false the same matching runs and only the counts are kept. */
  const run = async (trx: Kysely<DB>, write: boolean) => {
    const devs = new Map((await trx.selectFrom("developers").select(["id", "name"]).execute()).map((d) => [key(d.name), d.id]));
    const projects = await trx.selectFrom("projects").select(["id", "name", "developerId", "reraProjectNumber"]).execute();
    const byNumber = new Map(projects.filter((p) => p.reraProjectNumber).map((p) => [p.reraProjectNumber!.trim(), p.id]));
    const byName = new Map(projects.map((p) => [`${p.developerId}|${key(p.name)}`, p.id]));
    const communities = await trx.selectFrom("communities").select(["id", "name", "dldAreaCode"]).execute();
    const commByCode = new Map(communities.filter((c) => c.dldAreaCode).map((c) => [c.dldAreaCode!.trim(), c.id]));
    const commByName = new Map(communities.map((c) => [key(c.name), c.id]));
    const seen = new Set<string>();

    for (const r of rows) {
      let developerId = devs.get(key(r.developer));
      if (!developerId) {
        report.newDevelopers++;
        if (write) {
          const d = await trx.insertInto("developers").values({ name: r.developer, nameAr: r.developerAr, notes: "Imported from the DLD projects register." }).returning("id").executeTakeFirstOrThrow();
          developerId = d.id;
        } else developerId = `new:${key(r.developer)}`;
        devs.set(key(r.developer), developerId);
      }
      const dedupe = r.number ? `n:${r.number}` : `${developerId}|${key(r.name)}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      const existing = (r.number && byNumber.get(r.number)) || byName.get(`${developerId}|${key(r.name)}`);
      const communityId = (r.areaId && commByCode.get(r.areaId)) || (r.area && commByName.get(key(r.area))) || null;
      if (existing) {
        report.updatedProjects++;
        if (write)
          await trx
            .updateTable("projects")
            .set({
              status: r.status,
              constructionPct: r.percent === null ? undefined : String(r.percent),
              expectedHandover: r.end ?? undefined,
              escrowAccountNumber: r.escrow ?? undefined,
              reraProjectNumber: r.number ?? undefined,
            })
            .where("id", "=", existing)
            .execute();
      } else {
        report.newProjects++;
        if (write) {
          const p = await trx
            .insertInto("projects")
            .values({
              developerId,
              communityId,
              name: r.name,
              nameAr: r.nameAr,
              reraProjectNumber: r.number,
              escrowAccountNumber: r.escrow,
              status: r.status,
              launchDate: r.start,
              expectedHandover: r.end,
              constructionPct: r.percent === null ? null : String(r.percent),
            })
            .returning("id")
            .executeTakeFirstOrThrow();
          byName.set(`${developerId}|${key(r.name)}`, p.id);
          if (r.number) byNumber.set(r.number, p.id);
        }
      }
    }
    if (write) await audit(trx, actor, "insert", "project", null, { new: { via: "dld_import", newProjects: report.newProjects, updated: report.updatedProjects, newDevelopers: report.newDevelopers } });
  };

  if (!commit) {
    await run(getDb(), false);
    return report;
  }
  await withActor(actor, (trx) => run(trx, true));
  report.committed = true;
  return report;
}
