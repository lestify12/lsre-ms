import { parsePhoneNumberFromString } from "libphonenumber-js";
import { intlLocale, type Locale } from "@/i18n/config";

// ISO 3166-1 alpha-2
const CODES =
  "AD AE AF AG AI AL AM AO AR AS AT AU AW AZ BA BB BD BE BF BG BH BI BJ BM BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CK CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FK FM FR GA GB GD GE GH GI GL GM GN GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MO MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PR PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VN VU WS XK YE ZA ZM ZW".split(
    " ",
  );

export function countryName(code: string | null | undefined, locale: Locale): string {
  if (!code) return "—";
  try {
    return new Intl.DisplayNames([intlLocale(locale)], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Country options sorted by name; UAE first. */
export function countryOptions(locale: Locale) {
  const names = new Intl.DisplayNames([intlLocale(locale)], { type: "region" });
  const options = CODES.map((code) => ({ value: code, label: names.of(code) ?? code }));
  options.sort((a, b) => (a.value === "AE" ? -1 : b.value === "AE" ? 1 : a.label.localeCompare(b.label, intlLocale(locale))));
  return options;
}

/** The country a phone number belongs to (ISO code), from its dialling code; local numbers count as UAE. */
export function phoneCountry(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const parsed = parsePhoneNumberFromString(phone, "AE");
  if (!parsed) return null;
  return parsed.country ?? parsed.getPossibleCountries()[0] ?? null;
}

/** The country's flag, e.g. 🇦🇪 for "AE". */
export function countryFlag(code: string): string {
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
