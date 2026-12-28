import Link from "next/link";
import { saveLocationSettingsAction } from "@/actions/guard";
import { FormDrawer } from "@/components/drawer";
import { ActionForm, CheckboxField, TextField } from "@/components/form";
import { LocationMap, type MapMarker } from "@/components/location-map";
import { CallsTextsSwitch } from "@/components/sms-thread";
import { Alert, Badge, Card, cn, Empty } from "@/components/ui";
import type { Messages } from "@/i18n/en";
import { getI18n } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { todayInDubai } from "@/lib/format";
import { searchParam } from "@/lib/search-params";
import { canSeeGuard } from "@/lib/services/guard";
import { agentDay, latestPositions, locationSettings, viewingChecks, visibleAgents, type ViewingStatus } from "@/lib/services/location";

// Per-user data: render on request.
export const instant = false;

const TZ = "Asia/Dubai";
const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

function statusBadge(s: ViewingStatus, t: Messages["calls"]) {
  const map = {
    visited: ["green", t.viewingVisited],
    not_visited: ["red", t.viewingNotVisited],
    no_location: ["amber", t.viewingNoLocation],
    no_pin: ["gray", t.viewingNoPin],
    upcoming: ["blue", t.viewingUpcoming],
  } as const;
  const [tone, label] = map[s];
  return <Badge tone={tone}>{label}</Badge>;
}

const meters = (d: number) => (d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${d} m`);

export default async function LocationPage({ searchParams }: PageProps<"/[locale]/calls/location">) {
  const { locale, m } = await getI18n();
  const user = await requireUser();
  const t = m.calls;
  const sp = await searchParams;
  const today = todayInDubai();
  const rawDay = searchParam(sp, "day");
  const day = rawDay && /^\d{4}-\d{2}-\d{2}$/.test(rawDay) && rawDay <= today ? rawDay : today;
  const [settings, agents] = await Promise.all([locationSettings(), visibleAgents(user)]);
  // An agent sees only their own day.
  const seesOthers = agents.length > 1 || agents.some((a) => a.id !== user.id);
  const rawAgent = searchParam(sp, "agent");
  const agentId = agents.find((a) => a.id === rawAgent)?.id ?? (seesOthers ? undefined : agents[0]?.id);

  const dayStart = new Date(`${day}T00:00:00+04:00`);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const [now, dayData, viewings] = await Promise.all([
    latestPositions(user, day),
    agentId ? agentDay(user, agentId, day) : Promise.resolve(null),
    viewingChecks(user, dayStart, dayEnd, agentId),
  ]);

  const loc = locale === "ar" ? "ar-AE" : "en-GB";
  const clock = (iso: string) => new Date(iso).toLocaleTimeString(loc, { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const weekdays = [1, 2, 3, 4, 5, 6, 7].map((d) => ({
    value: d,
    label: new Date(Date.UTC(2024, 0, d)).toLocaleDateString(loc, { weekday: "long", timeZone: "UTC" }),
  }));

  const markers: MapMarker[] = dayData
    ? [
        ...dayData.stops.map((s) => ({ lat: s.lat, lng: s.lng, label: `${clock(s.from)}–${clock(s.to)}`, tone: "navy" as const })),
        ...dayData.points.filter((p) => p.mock).map((p) => ({ lat: p.lat, lng: p.lng, label: `${t.mockLocation} · ${clock(p.at)}`, tone: "red" as const })),
      ]
    : now
        .filter((a) => a.lat !== null && a.lng !== null)
        .map((a) => ({ lat: a.lat!, lng: a.lng!, label: `${a.name} · ${clock(a.at!)}`, tone: a.mock ? ("red" as const) : ("navy" as const) }));
  const path = dayData?.points.filter((p) => !p.mock).map((p) => [p.lat, p.lng] as [number, number]);
  const base = `/${locale}/calls/location`;
  const agentName = agents.find((a) => a.id === agentId)?.fullName;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <CallsTextsSwitch current="location" locale={locale} m={m} guard={canSeeGuard(user)} />
          <h1 className="font-display text-2xl font-medium text-zinc-900">{t.locationTitle}</h1>
          <p className="mt-0.5 text-sm text-zinc-500">{t.locationHelp}</p>
        </div>
        {user.role === "admin" ? (
          <FormDrawer label={t.locationSettings} title={t.locationSettings} description={t.locationSettingsHelp} variant="secondary" size="md">
            <ActionForm action={saveLocationSettingsAction} submitLabel={m.common.save}>
              <CheckboxField name="enabled" label={t.locationEnabled} description={t.locationEnabledHint} defaultChecked={settings.enabled} />
              <div className="grid grid-cols-2 gap-3">
                <TextField name="start" type="time" label={t.workStart} defaultValue={hhmm(settings.startMinute)} required />
                <TextField name="end" type="time" label={t.workEnd} defaultValue={hhmm(settings.endMinute)} required />
              </div>
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-zinc-800">{t.workDays}</legend>
                <div className="grid grid-cols-2 gap-2">
                  {weekdays.map((d) => (
                    <label key={d.value} className="flex items-center gap-2 text-sm text-zinc-700">
                      <input type="checkbox" name="days" value={d.value} defaultChecked={settings.days.includes(d.value)} className="size-4 accent-brand-700" />
                      {d.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            </ActionForm>
          </FormDrawer>
        ) : null}
      </div>

      {!settings.enabled ? (
        <div className="mb-5">
          <Alert tone="amber">{t.locationOff}</Alert>
        </div>
      ) : null}

      <form action={base} className="mb-4 flex flex-wrap items-end gap-2.5">
        {seesOthers ? (
          <label className="text-xs font-medium text-zinc-600">
            {t.pickAgent}
            <select name="agent" defaultValue={agentId ?? ""} className="mt-1 block h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900">
              <option value="">{t.allAgents}</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.fullName}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="text-xs font-medium text-zinc-600">
          {t.pickDay}
          <input type="date" name="day" defaultValue={day} max={today} className="mt-1 block h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900" />
        </label>
        <button className="h-9 rounded-lg bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800">{t.show}</button>
      </form>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-5">
          <LocationMap markers={markers} path={path} />
          <Card title={agentName ? `${t.viewingsTitle} · ${agentName}` : t.viewingsTitle}>
            {viewings.length === 0 ? (
              <div className="p-4">
                <Empty>{t.noViewings}</Empty>
              </div>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {viewings.map((v) => (
                  <li key={v.activityId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium text-zinc-900">
                        <span className="tabular-nums">{clock(v.at)}</span> · {v.agentName}
                        {v.clientName ? <span className="font-normal text-zinc-500"> · {v.clientName}</span> : null}
                      </div>
                      <div className="text-xs text-zinc-500">
                        {v.listingRef ?? "—"}
                        {v.nearestM !== null && v.status !== "visited" ? ` · ${t.nearest.replace("{d}", meters(v.nearestM))}` : ""}
                      </div>
                    </div>
                    {statusBadge(v.status, t)}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          {dayData ? (
            <Card title={t.stops}>
              {dayData.stops.length === 0 ? (
                <div className="p-4">
                  <Empty>{t.noStops}</Empty>
                </div>
              ) : (
                <ol className="divide-y divide-zinc-100">
                  {dayData.stops.map((s, i) => (
                    <li key={i} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm">
                      <span className="tabular-nums text-zinc-900">
                        {clock(s.from)} – {clock(s.to)}
                      </span>
                      <a
                        href={`https://www.google.com/maps?q=${s.lat.toFixed(6)},${s.lng.toFixed(6)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-medium text-brand-700 hover:underline"
                      >
                        {t.open}
                      </a>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          ) : null}
          <Card title={day === today ? t.locationNowTitle : day}>
            <ul className="divide-y divide-zinc-100">
              {now.map((a) => (
                <li key={a.userId}>
                  <Link
                    href={`${base}?${new URLSearchParams({ agent: a.userId, day })}`}
                    className={cn("flex items-center justify-between gap-2 px-4 py-2.5 text-sm hover:bg-zinc-50", a.userId === agentId && "bg-brand-50")}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-zinc-900">{a.name}</span>
                      <span className="block text-xs text-zinc-500">{a.at ? clock(a.at) : t.locationNoPoint}</span>
                    </span>
                    <span className="flex shrink-0 flex-wrap justify-end gap-1">
                      {a.mock ? <Badge tone="red">{t.mockLocation}</Badge> : null}
                      {a.access === "off" ? <Badge tone="red">{t.locationAccessOff}</Badge> : null}
                      {a.access === "background_off" ? <Badge tone="amber">{t.locationAccessBackground}</Badge> : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
