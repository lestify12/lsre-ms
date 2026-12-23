import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { dldDate, dldStatus, importDldProjects } from "@/lib/services/dld-projects";
import { errorCode, userByEmail } from "./helpers";

const db = getDb();

const CSV = [
  "project_id,project_number,project_name_en,project_name_ar,developer_name_en,developer_name_ar,project_status,percent_completed,project_start_date,project_end_date,escrow_account_number,area_name_en",
  "1,DLD-T-9001,Test Marina Heights,مرتفعات المارينا,Test Dld Developer LLC,مطور تجريبي,ACTIVE,35,2025-01-15,31-12-2027,ESC-111,Marsa Dubai",
  "2,DLD-T-9002,Test Old Tower,برج قديم,Test Dld Developer LLC,مطور تجريبي,FINISHED,100,2015-01-01,2018-01-01,,Marsa Dubai",
  "3,DLD-T-9003,Test Creek Villas,فلل الخور,Second Test Developer,,PENDING,0,01/06/2026,30/06/2029,,",
  "4,DLD-T-9004,,,Nameless Developer,,ACTIVE,10,,,,",
].join("\n");

describe("DLD projects import", () => {
  it("reads DLD dates and statuses", () => {
    expect(dldDate("2027-12-31")).toBe("2027-12-31");
    expect(dldDate("31-12-2027 00:00:00")).toBe("2027-12-31");
    expect(dldDate("1/6/2026")).toBe("2026-06-01");
    expect(dldDate("soon")).toBeNull();
    expect(dldStatus("FINISHED", 100)).toBeNull();
    expect(dldStatus("Cancelled", 10)).toBeNull();
    expect(dldStatus("ACTIVE", 99)).toBe("under_construction");
    expect(dldStatus("STOPPED", 20)).toBe("on_hold");
    expect(dldStatus("Pending", 0)).toBe("pre_launch");
  });

  it("checks first, then imports unfinished projects and their developers; a second import only updates", async () => {
    const admin = await userByEmail("admin@lsre.example");
    const agent = await userByEmail("agent.alex@lsre.example");
    expect(await errorCode(importDldProjects(agent, CSV, true))).toBe("forbidden");

    const check = await importDldProjects(admin, CSV, false);
    expect(check).toMatchObject({ rows: 4, offPlan: 2, skippedFinished: 1, newProjects: 2, newDevelopers: 2, updatedProjects: 0, committed: false });
    expect(check.errors).toEqual([{ row: 5, message: "Project name is empty" }]);
    expect(await db.selectFrom("projects").select("id").where("reraProjectNumber", "like", "DLD-T-%").execute()).toHaveLength(0);

    const done = await importDldProjects(admin, CSV, true);
    expect(done).toMatchObject({ newProjects: 2, newDevelopers: 2, committed: true });
    const marina = await db
      .selectFrom("projects")
      .innerJoin("developers", "developers.id", "projects.developerId")
      .select(["projects.id", "projects.status", "projects.constructionPct", "projects.expectedHandover", "projects.escrowAccountNumber", "developers.name as developer"])
      .where("projects.reraProjectNumber", "=", "DLD-T-9001")
      .executeTakeFirstOrThrow();
    expect(marina).toMatchObject({ status: "under_construction", escrowAccountNumber: "ESC-111", developer: "Test Dld Developer LLC" });
    expect(Number(marina.constructionPct)).toBe(35);
    expect(String(marina.expectedHandover).slice(0, 10)).toBe("2027-12-31");
    expect(await db.selectFrom("projects").select("id").where("reraProjectNumber", "=", "DLD-T-9002").execute()).toHaveLength(0);

    // Agents' own fields survive a re-import; DLD fields are refreshed.
    await db.updateTable("projects").set({ escrowBank: "Agent's bank note" }).where("id", "=", marina.id).execute();
    const again = await importDldProjects(admin, CSV.replace("ACTIVE,35", "ACTIVE,60"), true);
    expect(again).toMatchObject({ newProjects: 0, newDevelopers: 0, updatedProjects: 2 });
    const after = await db.selectFrom("projects").select(["constructionPct", "escrowBank"]).where("id", "=", marina.id).executeTakeFirstOrThrow();
    expect(Number(after.constructionPct)).toBe(60);
    expect(after.escrowBank).toBe("Agent's bank note");
  });
});
