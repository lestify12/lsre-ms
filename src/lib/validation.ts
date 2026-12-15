import { z } from "zod";

/**
 * Zod helpers for HTML form values. Error messages are keys of messages.validation,
 * translated in the browser.
 */

const blankToUndefined = (value: unknown) => {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

const toNumber = (value: unknown) => {
  const v = blankToUndefined(value);
  if (v === undefined) return undefined;
  return typeof v === "string" ? Number(v.replace(/,/g, "")) : v;
};

const numberError = (issue: { input?: unknown }) => (issue.input === undefined ? "required" : "number");

export const text = () => z.preprocess(blankToUndefined, z.string({ error: "required" }).max(2000));
export const optText = () => z.preprocess(blankToUndefined, z.string().max(5000).optional());

export const email = () => z.preprocess(blankToUndefined, z.email({ error: "email" }).transform((v) => v.toLowerCase()));
export const optEmail = () =>
  z.preprocess(blankToUndefined, z.email({ error: "email" }).transform((v) => v.toLowerCase()).optional());

export const num = () => z.preprocess(toNumber, z.number({ error: numberError }).finite({ error: "number" }));
export const optNum = () => z.preprocess(toNumber, z.number({ error: "number" }).finite({ error: "number" }).optional());
export const int = () => z.preprocess(toNumber, z.number({ error: numberError }).int({ error: "number" }));
export const optInt = () => z.preprocess(toNumber, z.number({ error: "number" }).int({ error: "number" }).optional());
export const money = () => num().pipe(z.number().positive({ error: "positive" }));
export const optMoney = () => optNum().pipe(z.number().positive({ error: "positive" }).optional());
export const pct = () => num().pipe(z.number().min(0, { error: "percent" }).max(100, { error: "percent" }));
export const optPct = () => optNum().pipe(z.number().min(0, { error: "percent" }).max(100, { error: "percent" }).optional());

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const date = () => z.preprocess(blankToUndefined, z.string({ error: "required" }).regex(DATE_RE, { error: "date" }));
export const optDate = () => z.preprocess(blankToUndefined, z.string().regex(DATE_RE, { error: "date" }).optional());

export const id = () => z.preprocess(blankToUndefined, z.guid({ error: "required" }));
export const optId = () => z.preprocess(blankToUndefined, z.guid({ error: "invalid" }).optional());

export const checkbox = () => z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());

export const oneOf = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(blankToUndefined, z.enum(values, { error: "required" }));
export const optOneOf = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(blankToUndefined, z.enum(values, { error: "invalid" }).optional());

/** Multi-select / repeated checkbox values: always an array. */
export const list = <T extends z.ZodType>(item: T) =>
  z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(item));

export const file = () =>
  z.instanceof(File, { error: "required" }).refine((f) => f.size <= 15 * 1024 * 1024, { error: "invalid" });
export const optFile = () => file().optional();
