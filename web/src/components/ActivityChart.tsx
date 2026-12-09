import { Table2, BarChart3 } from 'lucide-react';
import { useId, useState } from 'react';

import type { ActivityDay } from '../lib/api';
import { formatDayLong, formatDayShort, formatNumber } from '../lib/format';
import { useElementWidth } from '../lib/hooks';
import { cn, type Series } from '../lib/series';
import { Dot, IconButton } from './ui';

const HEIGHT = 220;
const MARGIN = { top: 12, right: 4, bottom: 26, left: 32 };
const GAP = 2; // Fläche zwischen gestapelten Segmenten
const RADIUS = 4;

/** „Schöne“ Achsenobergrenze mit ganzzahligen Schritten (1, 2, 5 × 10ⁿ). */
function niceScale(max: number): { top: number; ticks: number[] } {
  if (max <= 0) return { top: 4, ticks: [0, 1, 2, 3, 4] };
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((f) => f * magnitude).find((s) => s >= rough) ?? 1);
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= top; value += step) ticks.push(value);
  return { top, ticks };
}

/** Balken mit abgerundeter Oberkante (nur das oberste Segment eines Stapels). */
function topRoundedRect(x: number, y: number, width: number, height: number): string {
  const r = Math.min(RADIUS, height, width / 2);
  return `M${x},${y + height} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${y + height} Z`;
}

/**
 * Gestapeltes Säulendiagramm: Leads pro Tag, aufgeteilt nach Kampagne.
 * Legende immer sichtbar, Hover-Tooltip je Tag, alternativ als Tabelle (Barrierefreiheit).
 */
export function ActivityChart({ days, series }: { days: ActivityDay[]; series: Series[] }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const titleId = useId();

  const totals = Object.fromEntries(
    series.map((entry) => [
      entry.key,
      days.reduce((sum, day) => sum + (day.counts[entry.key] ?? 0), 0),
    ]),
  );
  const visibleSeries = series.filter(
    (entry) => entry.key !== 'unassigned' || (totals[entry.key] ?? 0) > 0,
  );

  const innerWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const innerHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const { top, ticks } = niceScale(Math.max(...days.map((day) => day.total), 0));
  const band = days.length ? innerWidth / days.length : 0;
  const barWidth = Math.min(28, Math.max(4, band * 0.62));
  const y = (value: number) => MARGIN.top + innerHeight - (value / top) * innerHeight;
  const labelEvery = band < 26 ? Math.ceil(26 / Math.max(band, 1)) * 2 - 1 : 1;

  const hovered = hover !== null ? days[hover] : undefined;
  // Tooltip neben die Spalte setzen, nicht darüber – der Balken bleibt sichtbar.
  const TOOLTIP_WIDTH = 224;
  const columnCenter = hover !== null ? 8 + MARGIN.left + band * (hover + 0.5) : 0;
  const tooltipLeft =
    columnCenter + band / 2 + TOOLTIP_WIDTH + 8 > width
      ? columnCenter - band / 2 - TOOLTIP_WIDTH - 4
      : columnCenter + band / 2 + 4;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-2">
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5" aria-label="Legende">
          {visibleSeries.map((entry) => (
            <li key={entry.key} className="flex items-center gap-1.5 text-xs text-muted">
              <Dot className={cn(entry.dot, 'rounded-[3px]')} />
              <span className="text-fg-2">{entry.label}</span>
              <span className="tabular-nums">{formatNumber(totals[entry.key] ?? 0)}</span>
            </li>
          ))}
        </ul>
        <IconButton
          label={asTable ? 'Als Diagramm anzeigen' : 'Als Tabelle anzeigen'}
          onClick={() => setAsTable((value) => !value)}
          className="-mr-1.5"
        >
          {asTable ? <BarChart3 /> : <Table2 />}
        </IconButton>
      </div>

      {asTable ? (
        <div className="max-h-[236px] overflow-auto px-5 pb-4">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="sticky top-0 bg-surface text-muted">
              <tr>
                <th className="py-1.5 font-medium">Tag</th>
                {visibleSeries.map((entry) => (
                  <th key={entry.key} className="py-1.5 text-right font-medium">
                    {entry.label}
                  </th>
                ))}
                <th className="py-1.5 text-right font-medium">Gesamt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {[...days].reverse().map((day) => (
                <tr key={day.date}>
                  <td className="py-1.5 text-fg-2">{formatDayLong(day.date)}</td>
                  {visibleSeries.map((entry) => (
                    <td key={entry.key} className="py-1.5 text-right text-fg-2">
                      {day.counts[entry.key] ?? 0}
                    </td>
                  ))}
                  <td className="py-1.5 text-right font-medium text-fg">{day.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="relative px-2 pb-3" onMouseLeave={() => setHover(null)}>
          {width > 0 && (
            <svg
              width={width}
              height={HEIGHT}
              role="img"
              aria-labelledby={titleId}
              className="block overflow-visible"
            >
              <title id={titleId}>
                Leads pro Tag nach Kampagne, {days.length} Tage, insgesamt{' '}
                {days.reduce((sum, day) => sum + day.total, 0)}
              </title>

              {/* Rasterlinien und Achsenbeschriftung – bewusst zurückhaltend */}
              {ticks.map((tick) => (
                <g key={tick}>
                  <line
                    x1={MARGIN.left}
                    x2={width - MARGIN.right}
                    y1={y(tick)}
                    y2={y(tick)}
                    className={tick === 0 ? 'stroke-line-strong' : 'stroke-line'}
                    strokeDasharray={tick === 0 ? undefined : '2 4'}
                  />
                  <text
                    x={MARGIN.left - 8}
                    y={y(tick)}
                    dy="0.32em"
                    textAnchor="end"
                    className="fill-faint text-[11px] tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              ))}

              {days.map((day, index) => {
                const x = MARGIN.left + band * index + (band - barWidth) / 2;
                let base = y(0);
                const stack = visibleSeries
                  .map((entry) => ({ entry, value: day.counts[entry.key] ?? 0 }))
                  .filter((part) => part.value > 0);

                return (
                  <g key={day.date}>
                    {hover === index && (
                      <rect
                        x={MARGIN.left + band * index + 1}
                        y={MARGIN.top}
                        width={Math.max(0, band - 2)}
                        height={innerHeight}
                        rx={4}
                        className="fill-surface-2"
                      />
                    )}
                    {stack.map(({ entry, value }, position) => {
                      const height = (value / top) * innerHeight;
                      const gap = position > 0 ? GAP : 0;
                      const segmentTop = base - height;
                      const segmentHeight = Math.max(0, height - gap);
                      const isTop = position === stack.length - 1;
                      const element = isTop ? (
                        <path
                          key={entry.key}
                          d={topRoundedRect(x, segmentTop, barWidth, segmentHeight)}
                          fill={entry.color}
                        />
                      ) : (
                        <rect
                          key={entry.key}
                          x={x}
                          y={segmentTop}
                          width={barWidth}
                          height={segmentHeight}
                          fill={entry.color}
                        />
                      );
                      base = segmentTop;
                      return element;
                    })}
                    {index % labelEvery === (days.length - 1) % labelEvery && (
                      <text
                        x={MARGIN.left + band * (index + 0.5)}
                        y={HEIGHT - 6}
                        textAnchor="middle"
                        className={cn(
                          'text-[11px] tabular-nums',
                          hover === index ? 'fill-fg' : 'fill-faint',
                        )}
                      >
                        {index === days.length - 1 ? 'Heute' : formatDayShort(day.date)}
                      </text>
                    )}
                    {/* Trefferfläche: ganze Spalte, nicht nur der Balken */}
                    <rect
                      x={MARGIN.left + band * index}
                      y={MARGIN.top}
                      width={band}
                      height={innerHeight + MARGIN.bottom}
                      fill="transparent"
                      onMouseEnter={() => setHover(index)}
                      onTouchStart={() => setHover(index)}
                    />
                  </g>
                );
              })}
            </svg>
          )}

          {hovered && (
            <div
              className="pointer-events-none absolute top-2 z-10 w-56 rounded-lg border border-line bg-surface px-3 py-2 shadow-pop"
              style={{ left: Math.max(0, tooltipLeft) }}
            >
              <p className="text-xs font-medium text-fg">{formatDayLong(hovered.date)}</p>
              <ul className="mt-1.5 space-y-1">
                {visibleSeries.map((entry) => (
                  <li key={entry.key} className="flex items-center gap-2 text-xs text-muted">
                    <Dot className={cn(entry.dot, 'rounded-[3px]')} />
                    <span className="truncate">{entry.label}</span>
                    <span className="ml-auto font-medium text-fg tabular-nums">
                      {hovered.counts[entry.key] ?? 0}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 flex justify-between border-t border-line pt-1.5 text-xs text-muted">
                Gesamt <span className="font-semibold text-fg tabular-nums">{hovered.total}</span>
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
