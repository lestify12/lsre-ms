import "server-only";
import { sql } from "kysely";
import sanitizeHtml from "sanitize-html";
import { getDb } from "../db";
import { searchContacts } from "../services/contacts";

/** Each mailbox's own settings and address history, kept by mailbox address. */

export type MailSettings = { signatureHtml: string };

export async function getMailSettings(email: string): Promise<MailSettings> {
  const row = await getDb().selectFrom("webmailSettings").select("signatureHtml").where("email", "=", email).executeTakeFirst();
  return { signatureHtml: row?.signatureHtml ?? "" };
}

export async function saveMailSettings(email: string, settings: MailSettings) {
  const signatureHtml = cleanEmailHtml(settings.signatureHtml).slice(0, 20_000);
  await getDb()
    .insertInto("webmailSettings")
    .values({ email, signatureHtml })
    .onConflict((oc) => oc.column("email").doUpdateSet({ signatureHtml, updatedAt: sql`now()` }))
    .execute();
}

/**
 * Makes HTML written in the mail app safe to send: formatting, links, lists, tables, quotes and pictures
 * (pasted ones as data: images, which go inside the email). Nothing that runs.
 */
export function cleanEmailHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(["img", "span", "div", "u", "s", "strike", "font", "center", "hr", "br", "sub", "sup"]),
    allowedAttributes: {
      "*": ["style", "align", "dir", "width", "height", "bgcolor", "color", "border", "cellpadding", "cellspacing", "colspan", "rowspan", "valign"],
      a: ["href", "name", "target", "rel"],
      img: ["src", "alt", "width", "height", "style"],
      font: ["face", "size", "color"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel", "cid", "data"],
    allowedSchemesByTag: { img: ["http", "https", "cid", "data"], a: ["http", "https", "mailto", "tel"] },
    transformTags: {
      img: (tagName, attribs) => {
        const src = attribs.src ?? "";
        if (/^data:/i.test(src) && !/^data:image\/(png|gif|jpe?g|webp);base64,/i.test(src)) return { tagName, attribs: {} };
        return { tagName, attribs };
      },
    },
  });
}

// ---- Address suggestions ------------------------------------------------------------------------------------

export type Suggestion = { name: string; address: string; source: "recent" | "colleague" | "contact" };

const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

/** Splits "Name <a@b.c>, d@e.f" into addresses with names. */
export function parseAddressList(value: string): { name: string; address: string }[] {
  const out: { name: string; address: string }[] = [];
  for (const raw of value.split(/[,;](?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
    const part = raw.trim();
    if (!part) continue;
    const m = /^(.*)<([^>]+)>$/.exec(part);
    const address = (m ? m[2] : part).trim().toLowerCase();
    const name = m ? m[1].trim().replace(/^"|"$/g, "") : "";
    if (EMAIL.test(address)) out.push({ name, address });
  }
  return out;
}

/** Remembers who this mailbox wrote to. */
export async function rememberRecipients(owner: string, lists: string[]) {
  const people = lists.flatMap(parseAddressList).filter((p) => p.address !== owner);
  for (const p of people.slice(0, 50)) {
    await getDb()
      .insertInto("webmailRecipients")
      .values({ owner, address: p.address, name: p.name })
      .onConflict((oc) =>
        oc.columns(["owner", "address"]).doUpdateSet({
          uses: sql`webmail_recipients.uses + 1`,
          lastUsed: sql`now()`,
          name: sql`coalesce(nullif(excluded.name, ''), webmail_recipients.name)`,
        }),
      )
      .execute();
  }
}

/**
 * Suggestions while typing an address: people this mailbox wrote to, colleagues (LSRE users), and, when the
 * mailbox belongs to an LSRE user, the CRM contacts that user may see.
 */
export async function suggestAddresses(owner: string, q: string): Promise<Suggestion[]> {
  const term = q.trim().toLowerCase().slice(0, 100);
  if (!term) return [];
  const like = `%${term.replace(/[%_\\]/g, "\\$&")}%`;
  const db = getDb();
  const [recent, colleagues, me] = await Promise.all([
    db
      .selectFrom("webmailRecipients")
      .select(["name", "address"])
      .where("owner", "=", owner)
      .where((eb) => eb.or([eb("address", "ilike", like), eb("name", "ilike", like)]))
      .orderBy("uses", "desc")
      .orderBy("lastUsed", "desc")
      .limit(8)
      .execute(),
    db
      .selectFrom("users")
      .select(["fullName", "email"])
      .where("isActive", "=", true)
      .where((eb) => eb.or([eb("email", "ilike", like), eb("fullName", "ilike", like)]))
      .orderBy("fullName")
      .limit(6)
      .execute(),
    db.selectFrom("users").select(["id", "email", "fullName", "role", "teamId", "brn", "brnExpiry"]).where("email", "=", owner).where("isActive", "=", true).executeTakeFirst(),
  ]);
  const contacts = me ? await searchContacts(me, term, 6).catch(() => []) : [];
  const seen = new Set<string>([owner]);
  const out: Suggestion[] = [];
  const add = (name: string | null, address: string | null, source: Suggestion["source"]) => {
    const a = (address ?? "").trim().toLowerCase();
    if (!a || seen.has(a) || !EMAIL.test(a)) return;
    seen.add(a);
    out.push({ name: name ?? "", address: a, source });
  };
  recent.forEach((r) => add(r.name, r.address, "recent"));
  colleagues.forEach((c) => add(c.fullName, c.email, "colleague"));
  contacts.forEach((c) => add(c.fullName, c.email, "contact"));
  return out.slice(0, 10);
}
