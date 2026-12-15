/**
 * Demo data for local development. All names are fictional.
 * Usage: npm run db:seed            (refuses if data exists)
 *        npm run db:seed -- --reset (DELETES ALL DATA first; development only)
 */
import { sql } from "kysely";
import { createDb } from "../src/lib/db/client";
import { addDays, addMonths, todayInDubai } from "../src/lib/format";
import { seedMarketing } from "./seed-marketing";

const db = createDb();
const today = todayInDubai();

async function reset() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to reset in production");
  const tables = await sql<{ tablename: string }>`
    select tablename from pg_tables where schemaname = 'public' and tablename not in ('schema_migrations', 'fee_rules', 'lead_sources')`.execute(db);
  const list = tables.rows.map((r) => `"${r.tablename}"`).join(", ");
  await sql.raw(`TRUNCATE ${list} RESTART IDENTITY CASCADE`).execute(db);
  await sql`select setval('listing_ref_seq', 1, false), setval('deal_ref_seq', 1, false), setval('invoice_number_seq', 1, false)`.execute(db);
}

async function main() {
  if (process.argv.includes("--reset")) await reset();
  const existing = await db.selectFrom("company").select("id").executeTakeFirst();
  if (existing) {
    console.log("Database already has data. Use --reset to wipe it (development only).");
    return;
  }

  await db
    .insertInto("company")
    .values({
      id: 1,
      legalName: "LSRE Real Estate Brokers L.L.C.",
      legalNameAr: "إل إس آر إي للوساطة العقارية ذ.م.م",
      orn: "00000",
      tradeLicenceNo: "000000",
      trn: "100000000000003",
      address: "Business Bay, Dubai, UAE",
    })
    .execute();

  const tiers = await db
    .insertInto("commissionTiers")
    .values([
      { name: "Junior", agentSharePct: "40" },
      { name: "Senior", agentSharePct: "50" },
      { name: "Elite", agentSharePct: "60" },
    ])
    .returning(["id", "name"])
    .execute();
  const tier = (name: string) => tiers.find((t) => t.name === name)!.id;

  const teams = await db
    .insertInto("teams")
    .values([{ name: "Marina & Palm" }, { name: "Downtown & Business Bay" }, { name: "Off-plan" }])
    .returning(["id", "name"])
    .execute();
  const team = (name: string) => teams.find((t) => t.name === name)!.id;

  const brnExpiry = addMonths(today, 10);
  const users = await db
    .insertInto("users")
    .values([
      { email: "admin@lsre.example", fullName: "Sara Admin", role: "admin" },
      { email: "ceo@lsre.example", fullName: "Omar Haddad", fullNameAr: "عمر حداد", role: "management" },
      { email: "compliance@lsre.example", fullName: "Layla Nasser", fullNameAr: "ليلى ناصر", role: "compliance" },
      { email: "finance@lsre.example", fullName: "Ravi Menon", role: "finance" },
      { email: "listings@lsre.example", fullName: "Anna Kowalski", role: "listing_coordinator" },
      { email: "marina.manager@lsre.example", fullName: "James Carter", role: "sales_manager", teamId: team("Marina & Palm"), brn: "BRN-10001", brnExpiry },
      { email: "downtown.manager@lsre.example", fullName: "Fatima Al Zaabi", fullNameAr: "فاطمة الزعابي", role: "sales_manager", teamId: team("Downtown & Business Bay"), brn: "BRN-10002", brnExpiry },
      { email: "offplan.manager@lsre.example", fullName: "Dmitri Volkov", role: "sales_manager", teamId: team("Off-plan"), brn: "BRN-10003", brnExpiry },
      { email: "agent.alex@lsre.example", fullName: "Alex Turner", role: "agent", teamId: team("Marina & Palm"), brn: "BRN-20001", brnExpiry, commissionTierId: tier("Senior"), languages: ["English"] },
      { email: "agent.noura@lsre.example", fullName: "Noura Saeed", fullNameAr: "نورة سعيد", role: "agent", teamId: team("Marina & Palm"), brn: "BRN-20002", brnExpiry, commissionTierId: tier("Junior"), languages: ["Arabic", "English"] },
      { email: "agent.priya@lsre.example", fullName: "Priya Sharma", role: "agent", teamId: team("Downtown & Business Bay"), brn: "BRN-20003", brnExpiry, commissionTierId: tier("Elite"), languages: ["English", "Hindi"] },
      { email: "agent.ivan@lsre.example", fullName: "Ivan Petrov", role: "agent", teamId: team("Off-plan"), brn: "BRN-20004", brnExpiry, commissionTierId: tier("Senior"), languages: ["Russian", "English"] },
    ])
    .returning(["id", "email", "teamId"])
    .execute();
  const user = (email: string) => users.find((u) => u.email === email)!.id;
  for (const [name, email] of [
    ["Marina & Palm", "marina.manager@lsre.example"],
    ["Downtown & Business Bay", "downtown.manager@lsre.example"],
    ["Off-plan", "offplan.manager@lsre.example"],
  ] as const) {
    await db.updateTable("teams").set({ managerId: user(email) }).where("id", "=", team(name)).execute();
  }

  const communities = await db
    .insertInto("communities")
    .values([
      { name: "Dubai Marina", nameAr: "دبي مارينا" },
      { name: "Downtown Dubai", nameAr: "وسط مدينة دبي" },
      { name: "Business Bay", nameAr: "الخليج التجاري" },
      { name: "Palm Jumeirah", nameAr: "نخلة جميرا" },
      { name: "Jumeirah Village Circle", nameAr: "قرية جميرا الدائرية" },
      { name: "Dubai Hills Estate", nameAr: "دبي هيلز استيت" },
      { name: "Dubai Creek Harbour", nameAr: "خور دبي" },
      { name: "Arabian Ranches", nameAr: "المرابع العربية" },
    ])
    .returning(["id", "name"])
    .execute();
  const community = (name: string) => communities.find((c) => c.name === name)!.id;

  const [devA, devB] = await db
    .insertInto("developers")
    .values([
      {
        name: "Crescent Developments",
        agencyRegistrationId: "AG-4471",
        agencyAgreementExpiry: addMonths(today, 8),
        defaultCommissionPct: "5",
        defaultEligibilityPct: "20",
        paymentTermsDays: 30,
      },
      {
        name: "Gulf Horizon Properties",
        agencyRegistrationId: "GH-0932",
        agencyAgreementExpiry: addMonths(today, 2),
        defaultCommissionPct: "4",
        defaultEligibilityPct: "10",
        paymentTermsDays: 45,
      },
    ])
    .returning("id")
    .execute();

  const buildings = await db
    .insertInto("buildings")
    .values([
      { communityId: community("Dubai Marina"), name: "Marina Sail Tower", completionYear: 2012 },
      { communityId: community("Downtown Dubai"), name: "Boulevard Heights", completionYear: 2016 },
      { communityId: community("Palm Jumeirah"), name: "Frond K Villas", completionYear: 2008 },
    ])
    .returning(["id", "name"])
    .execute();
  const building = (name: string) => buildings.find((b) => b.name === name)!.id;

  // Off-plan project with inventory, a 60/40 plan and a commission rule
  const project = await db
    .insertInto("projects")
    .values({
      developerId: devA.id,
      communityId: community("Dubai Creek Harbour"),
      name: "Creekside Vista",
      reraProjectNumber: "RERA-P-3021",
      escrowAccountNumber: "ESC-001-2233",
      escrowBank: "Example Bank PJSC",
      status: "under_construction",
      launchDate: addMonths(today, -6),
      expectedHandover: addMonths(today, 30),
      constructionPct: "18",
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await db
    .insertInto("projectCommissionRules")
    .values({ projectId: project.id, commissionPct: "5", eligibilityPct: "20", validFrom: addMonths(today, -6) })
    .execute();
  const plan = await db
    .insertInto("paymentPlans")
    .values({ projectId: project.id, name: "60/40" })
    .returning("id")
    .executeTakeFirstOrThrow();
  await db
    .insertInto("paymentPlanMilestones")
    .values([
      { paymentPlanId: plan.id, seq: 1, label: "Booking", percent: "10", trigger: "on_booking" },
      { paymentPlanId: plan.id, seq: 2, label: "1 month after booking", percent: "10", trigger: "months_after_booking", triggerMonths: 1 },
      { paymentPlanId: plan.id, seq: 3, label: "6 months after booking", percent: "10", trigger: "months_after_booking", triggerMonths: 6 },
      { paymentPlanId: plan.id, seq: 4, label: "30% construction", percent: "15", trigger: "construction_percent", triggerConstructionPct: "30" },
      { paymentPlanId: plan.id, seq: 5, label: "60% construction", percent: "15", trigger: "construction_percent", triggerConstructionPct: "60" },
      { paymentPlanId: plan.id, seq: 6, label: "On handover", percent: "40", trigger: "on_handover" },
    ])
    .execute();
  const unitRows = [];
  for (let floor = 5; floor <= 12; floor++) {
    for (const [suffix, type, beds, size, base] of [
      ["01", "apartment", 1, 780, 1_350_000],
      ["02", "apartment", 2, 1_180, 2_050_000],
      ["03", "apartment", 3, 1_650, 2_950_000],
    ] as const) {
      unitRows.push({
        projectId: project.id,
        unitNumber: `${floor}${suffix}`,
        propertyType: type,
        bedrooms: beds,
        sizeSqft: String(size),
        floor: String(floor),
        view: suffix === "03" ? "Creek & skyline" : "Creek",
        price: String(base + floor * 15_000),
        priceListDate: addMonths(today, -1),
      });
    }
  }
  await db.insertInto("projectUnits").values(unitRows).execute();

  const project2 = await db
    .insertInto("projects")
    .values({
      developerId: devB.id,
      communityId: community("Jumeirah Village Circle"),
      name: "Horizon Park Residences",
      reraProjectNumber: "RERA-P-4410",
      escrowAccountNumber: "ESC-002-9911",
      escrowBank: "Example Bank PJSC",
      status: "launched",
      launchDate: addMonths(today, -1),
      expectedHandover: addMonths(today, 36),
      constructionPct: "2",
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await db
    .insertInto("projectUnits")
    .values(
      Array.from({ length: 10 }, (_, i) => ({
        projectId: project2.id,
        unitNumber: `G${String(i + 1).padStart(2, "0")}`,
        propertyType: "apartment" as const,
        bedrooms: i % 3,
        sizeSqft: String(450 + (i % 3) * 300),
        floor: "Ground",
        price: String(650_000 + (i % 3) * 300_000),
      })),
    )
    .execute();

  // Contacts
  const alex = user("agent.alex@lsre.example");
  const priya = user("agent.priya@lsre.example");
  const ivan = user("agent.ivan@lsre.example");
  const noura = user("agent.noura@lsre.example");
  const contacts = await db
    .insertInto("contacts")
    .values([
      { kind: "individual", fullName: "Hannah Becker", nationality: "DE", primaryPhone: "+971 50 111 2233", email: "hannah.becker@example.com", ownerUserId: alex, source: "property_finder", isUaeResident: true },
      { kind: "individual", fullName: "Khalid Al Mansoori", fullNameAr: "خالد المنصوري", nationality: "AE", primaryPhone: "+971 55 444 5566", email: "khalid.m@example.com", ownerUserId: alex, source: "referral", isUaeResident: true, preferredLanguage: "ar" },
      { kind: "individual", fullName: "Wei Zhang", nationality: "CN", primaryPhone: "+86 138 0000 1111", email: "wei.zhang@example.com", ownerUserId: ivan, source: "developer_event", isUaeResident: false },
      { kind: "individual", fullName: "Aisha Rahman", nationality: "GB", primaryPhone: "+971 52 777 8899", email: "aisha.r@example.com", ownerUserId: priya, source: "bayut", isUaeResident: true },
      { kind: "company", fullName: "Blue Dune Holdings Ltd", primaryPhone: "+971 4 555 0000", email: "info@bluedune.example", ownerUserId: priya, source: "existing_client", trn: "100200300400003" },
      { kind: "individual", fullName: "Marco Rossi", nationality: "IT", primaryPhone: "+971 58 222 3344", email: "marco.rossi@example.com", ownerUserId: noura, source: "website", isUaeResident: true },
    ])
    .returning(["id", "fullName"])
    .execute();
  const contact = (name: string) => contacts.find((c) => c.fullName === name)!.id;

  await db
    .insertInto("contactIdentityDocuments")
    .values([
      { contactId: contact("Hannah Becker"), docType: "passport", docNumber: "C01X00T47", issuingCountry: "DE", expiryDate: addMonths(today, 40) },
      { contactId: contact("Khalid Al Mansoori"), docType: "emirates_id", docNumber: "784-1985-1234567-1", issuingCountry: "AE", expiryDate: addDays(today, 20) },
      { contactId: contact("Wei Zhang"), docType: "passport", docNumber: "E12345678", issuingCountry: "CN", expiryDate: addMonths(today, 60) },
    ])
    .execute();

  const compliance = user("compliance@lsre.example");
  await db
    .insertInto("kycChecks")
    .values([
      { contactId: contact("Hannah Becker"), status: "approved", cddLevel: "standard", risk: "low", isPep: false, sanctionsResult: "clear", screenedAt: new Date(), reviewedBy: compliance, reviewedAt: new Date(), validUntil: addMonths(today, 12), sourceOfFunds: "Salary and savings" },
      { contactId: contact("Khalid Al Mansoori"), status: "approved", cddLevel: "standard", risk: "low", isPep: false, sanctionsResult: "clear", screenedAt: new Date(), reviewedBy: compliance, reviewedAt: new Date(), validUntil: addMonths(today, 12) },
      { contactId: contact("Wei Zhang"), status: "pending", cddLevel: "enhanced", sourceOfFunds: "Sale of business in Shanghai", sourceOfWealth: "Business ownership" },
    ])
    .execute();

  // Leads
  const now = Date.now();
  await db
    .insertInto("leads")
    .values([
      { contactId: contact("Hannah Becker"), leadType: "secondary_buyer", source: "property_finder", status: "negotiating", ownerUserId: alex, teamId: team("Marina & Palm"), assignedAt: new Date(now - 20 * 86_400_000), lastActivityAt: new Date(now - 86_400_000), budgetMin: "2000000", budgetMax: "2800000", propertyTypes: ["apartment"], bedroomsMin: 2, bedroomsMax: 3, communityIds: [community("Dubai Marina")], wantsReady: true, finance: "mortgage", purpose: "Live in" },
      { contactId: contact("Wei Zhang"), leadType: "offplan_buyer", source: "developer_event", status: "qualified", ownerUserId: ivan, teamId: team("Off-plan"), assignedAt: new Date(now - 10 * 86_400_000), lastActivityAt: new Date(now - 2 * 86_400_000), budgetMin: "1500000", budgetMax: "3000000", propertyTypes: ["apartment"], wantsOffplan: true, finance: "developer_plan", purpose: "Investment, Golden Visa" },
      { contactId: contact("Aisha Rahman"), leadType: "secondary_buyer", source: "bayut", status: "new", ownerUserId: priya, teamId: team("Downtown & Business Bay"), assignedAt: new Date(now - 5 * 86_400_000), budgetMax: "1800000", propertyTypes: ["apartment"], bedroomsMin: 1, communityIds: [community("Downtown Dubai"), community("Business Bay")], wantsReady: true, finance: "cash" },
      { contactId: contact("Marco Rossi"), leadType: "investor", source: "website", status: "in_pool", teamId: team("Marina & Palm"), budgetMax: "5000000", wantsReady: true, wantsOffplan: true },
    ])
    .execute();

  // Secondary listing (active, with Form A and permit)
  const property = await db
    .insertInto("properties")
    .values({
      communityId: community("Dubai Marina"),
      buildingId: building("Marina Sail Tower"),
      unitNumber: "2304",
      dldPropertyNumber: "DM-55821",
      titleDeedNumber: "TD-2012-889001",
      makaniNumber: "1234567890",
      propertyType: "apartment",
      bedrooms: 2,
      bathrooms: 3,
      sizeSqft: "1320",
      view: "Full marina view",
      parkingSpaces: 1,
      tenure: "freehold",
      occupancy: "vacant",
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await db.insertInto("propertyOwners").values({ propertyId: property.id, contactId: contact("Khalid Al Mansoori"), hasMortgage: false }).execute();
  await db
    .insertInto("listings")
    .values({
      reference: sql<string>`'L-' || lpad(nextval('listing_ref_seq')::text, 6, '0')`,
      propertyId: property.id,
      listingAgentId: alex,
      status: "active",
      askingPrice: "2450000",
      isExclusive: true,
      sellerAgreementSignedOn: addMonths(today, -1),
      sellerAgreementExpiry: addMonths(today, 2),
      permitNumber: "7112345678",
      permitExpiry: addDays(today, 25),
      titleEn: "Vacant 2BR with full marina view",
      titleAr: "شقة غرفتين شاغرة بإطلالة كاملة على المارينا",
    })
    .execute();

  await seedMarketing(db, users, teams.map((t) => t.id));

  console.log("Seeded demo data. Sign in with the development login, e.g. agent.alex@lsre.example.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.destroy());
