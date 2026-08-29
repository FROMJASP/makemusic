"use client";

import { useT } from "@/i18n/client";
import { Take } from "@/db/schema";
import { takeCovers, takeRange } from "@/lib/comp";

/**
 * Het samenstellen. Elke opname is een baan, de maten lopen van links naar
 * rechts, en je tikt aan welke opname die maat mag leveren. Wat er bovenaan
 * komt te staan is wat je hoort.
 */
export function CompLanes({
  takes,
  comp,
  from,
  to,
  playingBar,
  playing,
  onPlay,
  onStop,
  onPick,
  onFill,
  onClear,
  onDeleteTake,
}: {
  takes: Take[];
  comp: Record<string, string>;
  from: number;
  to: number;
  playingBar: number | null;
  playing: boolean;
  onPlay: () => void;
  onStop: () => void;
  onPick: (bar: number, takeId: string | null) => void;
  onFill: (takeId: string) => void;
  onClear: () => void;
  onDeleteTake: (id: string) => void;
}) {
  const { t } = useT();
  const bars: number[] = [];
  for (let b = from; b <= to; b++) bars.push(b);

  // Alleen banen laten zien die iets te zeggen hebben over dit maatbereik.
  const lanes = takes.filter((take) => {
    const range = takeRange(take);
    return range.to >= from && range.from <= to;
  });

  const picked = bars.filter((b) => comp[String(b)]).length;
  const columns = `9.5rem repeat(${bars.length}, minmax(1.9rem, 1fr))`;

  return (
    <section className="panel-soft mt-4 p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="label">{t.compTitle}</h3>
        <p className="text-[12px] text-[var(--ink-3)]">{t.compHint}</p>
        {picked > 0 && (
          <span className="ml-auto flex items-center gap-3">
            <button
              onClick={playing ? onStop : onPlay}
              className={`slot ${playing ? "slot-active" : ""} px-3 py-1 text-[12px] font-bold`}
            >
              {playing ? `■ ${t.compStop}` : `▶ ${t.compPlay}`}
            </button>
            <button
              onClick={onClear}
              className="text-[11px] font-bold text-[var(--ink-3)] hover:text-[var(--rust)]"
            >
              {t.compClear}
            </button>
          </span>
        )}
      </div>

      {lanes.length === 0 ? (
        <p className="mt-2 text-[12px] text-[var(--ink-3)]">{t.compNoTakes}</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <div className="min-w-max">
            {/* De maatnummers, zodat je ziet waar je bent. */}
            <div className="grid items-end gap-x-0.5" style={{ gridTemplateColumns: columns }}>
              <span />
              {bars.map((b) => (
                <span
                  key={b}
                  className={`pb-1 text-center text-[10px] font-bold ${
                    playingBar === b ? "text-[var(--rust)]" : "text-[var(--ink-3)]"
                  }`}
                >
                  {t.barNumber(b + 1)}
                </span>
              ))}
            </div>

            {lanes.map((take) => (
              <div
                key={take.id}
                className="grid items-center gap-x-0.5 gap-y-1 py-0.5"
                style={{ gridTemplateColumns: columns }}
              >
                <span className="flex min-w-0 items-baseline gap-1.5 pr-2">
                  <span className="display truncate text-[12px]" title={take.name}>
                    {take.name}
                  </span>
                  <button
                    onClick={() => onFill(take.id)}
                    title={t.compAll}
                    className="text-[10px] font-bold text-[var(--ink-3)] hover:text-[var(--ink)]"
                  >
                    ⇥
                  </button>
                  <button
                    onClick={() => onDeleteTake(take.id)}
                    title={t.deleteTake}
                    className="text-[11px] leading-none text-[var(--ink-3)] hover:text-[var(--rust)]"
                  >
                    ×
                  </button>
                </span>

                {bars.map((b) => {
                  const covers = takeCovers(take, b);
                  const chosen = comp[String(b)] === take.id;
                  return (
                    <button
                      key={b}
                      disabled={!covers}
                      onClick={() => onPick(b, chosen ? null : take.id)}
                      title={covers ? t.takeBars(b + 1, b + 1) : undefined}
                      className={`h-5 rounded-[3px] border transition-colors ${
                        chosen
                          ? "border-[var(--sage-deep)] bg-[var(--sage-deep)]"
                          : covers
                            ? "border-[var(--ink-3)] bg-[color-mix(in_srgb,var(--sage)_30%,transparent)] hover:bg-[var(--sage)]"
                            : "border-transparent bg-[color-mix(in_srgb,var(--ink-3)_12%,transparent)]"
                      } ${playingBar === b ? "ring-1 ring-[var(--rust)]" : ""}`}
                    />
                  );
                })}
              </div>
            ))}

            {/* Onderaan wat er straks klinkt, maat voor maat. */}
            <div
              className="mt-1.5 grid items-center gap-x-0.5 border-t border-dotted border-[var(--ink-3)] pt-1.5"
              style={{ gridTemplateColumns: columns }}
            >
              <span className="label pr-2 text-right">{t.compTitle}</span>
              {bars.map((b) => {
                const id = comp[String(b)];
                const take = lanes.find((x) => x.id === id);
                return (
                  <span
                    key={b}
                    title={take?.name}
                    className={`h-4 truncate rounded-[3px] text-center text-[9px] font-bold leading-4 ${
                      take
                        ? "bg-[var(--gold)] text-[var(--ink)]"
                        : "bg-[color-mix(in_srgb,var(--ink-3)_12%,transparent)] text-transparent"
                    }`}
                  >
                    {take ? take.name.replace(/[^0-9]/g, "").slice(-2) || "•" : "·"}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {lanes.length > 0 && picked === 0 && (
        <p className="mt-2 text-[12px] text-[var(--ink-3)]">{t.compEmpty}</p>
      )}
    </section>
  );
}
