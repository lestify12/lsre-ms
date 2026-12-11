"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * Small, dependency-free charts for the analytics page. One series per chart (slot-1 blue), thin marks,
 * hairline grid, values on hover and keyboard focus, and a table view so no value is hover-only.
 */

const SERIES = "#257de0";
const GRID = "#e7e7e7";
const AXIS = "#c2c2c2";
const INK_2 = "#666666";

export type ColumnDatum = { key: string; label: string; value: number; /** Full value as shown in tooltip and table. */ display: string };

/** Clean axis ticks: 0 and up to `count` round steps covering `max`. */
function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) ?? 10 * mag;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

export function compact(value: number, locale: string): string {
  return new Intl.NumberFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-AE", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

/** Vertical columns over months (or any ordered categories), with a hover/focus tooltip and a table view. */
export function ColumnChart({
  data,
  locale,
  title,
  tableLabel,
  columnLabel,
  valueLabel,
  height = 180,
}: {
  data: ColumnDatum[];
  locale: string;
  /** Accessible name of the chart. */
  title: string;
  tableLabel: string;
  columnLabel: string;
  valueLabel: string;
  height?: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const id = useId();
  // Draw at the real width so text stays 11px however wide the card is.
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const pad = { top: 22, right: 8, bottom: 26, left: 44 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const ticks = niceTicks(Math.max(...data.map((d) => d.value), 0));
  const top = ticks[ticks.length - 1] || 1;
  const band = plotW / Math.max(data.length, 1);
  const barW = Math.min(24, band * 0.6);
  const y = (v: number) => pad.top + plotH - (v / top) * plotH;
  const last = data.length - 1;
  const shown = active;
  // Thin out category labels when bands get narrow (every 2nd or 3rd), always keeping the last one.
  const labelEvery = band >= 30 ? 1 : band >= 16 ? 2 : 3;

  return (
    <div className="relative" ref={box}>
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="block max-w-full" direction="ltr" role="img" aria-label={title} aria-describedby={`${id}-table`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? AXIS : GRID} strokeWidth={1} />
            <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={INK_2} style={{ fontVariantNumeric: "tabular-nums" }}>
              {compact(t, locale)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = pad.left + band * i + band / 2;
          const h = Math.max(0, y(0) - y(d.value));
          const r = Math.min(4, h / 2, barW / 2);
          const x0 = cx - barW / 2;
          const top0 = y(d.value);
          // Rounded data end, square at the baseline.
          const path =
            h > 0
              ? `M${x0},${y(0)} V${top0 + r} Q${x0},${top0} ${x0 + r},${top0} H${x0 + barW - r} Q${x0 + barW},${top0} ${x0 + barW},${top0 + r} V${y(0)} Z`
              : "";
          const showLabel = i === last;
          return (
            <g key={d.key}>
              {path ? <path d={path} fill={SERIES} opacity={shown === null || shown === i ? 1 : 0.55} /> : null}
              {showLabel ? (
                <text x={cx} y={top0 - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="#191919">
                  {compact(d.value, locale)}
                </text>
              ) : null}
              {(last - i) % labelEvery === 0 ? (
                <text x={cx} y={height - 8} textAnchor="middle" fontSize={11} fill={INK_2}>
                  {d.label}
                </text>
              ) : null}
              {/* Hit target: the whole band, taller than the mark. */}
              <rect
                x={pad.left + band * i}
                y={pad.top}
                width={band}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                role="button"
                aria-label={`${d.label}: ${d.display}`}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="cursor-default outline-none focus-visible:outline-2 focus-visible:outline-teal-600"
              />
            </g>
          );
        })}
      </svg>
      {shown !== null && data[shown] ? (
        <div
          role="status"
          className="pointer-events-none absolute top-0 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-sm"
          style={{ insetInlineStart: `${Math.min(80, Math.max(5, ((pad.left + band * shown + band / 2) / width) * 100 - 8))}%` }}
        >
          <div className="font-semibold text-slate-900 tabular-nums">{data[shown].display}</div>
          <div className="text-slate-500">{data[shown].label}</div>
        </div>
      ) : null}
      <details className="mt-2 text-xs text-slate-600">
        <summary className="cursor-pointer">{tableLabel}</summary>
        <table id={`${id}-table`} className="mt-2 w-full">
          <thead>
            <tr className="text-slate-500">
              <th className="py-1 text-start font-medium">{columnLabel}</th>
              <th className="py-1 text-end font-medium">{valueLabel}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.key} className="border-t border-slate-100">
                <td className="py-1">{d.label}</td>
                <td className="py-1 text-end tabular-nums">{d.display}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export type BarDatum = { key: string; label: string; value: number; display: string; note?: string };

/** Horizontal bars on one baseline, largest first (or in their natural order), value printed at the tip. */
export function BarList({ data, title }: { data: BarDatum[]; title: string }) {
  const max = Math.max(...data.map((d) => d.value), 0) || 1;
  return (
    <ul className="space-y-2.5" aria-label={title}>
      {data.map((d) => {
        const pct = (d.value / max) * 100;
        return (
          <li key={d.key} className="grid grid-cols-[minmax(6rem,9rem)_1fr] items-center gap-3 text-sm" title={`${d.label}: ${d.display}${d.note ? ` · ${d.note}` : ""}`}>
            <span className="truncate text-slate-700">{d.label}</span>
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="block h-4 shrink-0 rounded-e-[4px]"
                style={{ width: `calc(${pct}% * 0.72)`, minWidth: d.value > 0 ? 2 : 0, background: SERIES }}
                aria-hidden
              />
              <span className="shrink-0 font-medium text-slate-900 tabular-nums">{d.display}</span>
              {d.note ? <span className="truncate text-xs text-slate-500">{d.note}</span> : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
