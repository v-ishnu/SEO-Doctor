'use client';

import type { SerializedScan } from '@/lib/api/scanTypes';

function formatMs(value: number | null): string {
  if (value === null) return '—';
  if (value >= 1000) return `${(value / 1000).toFixed(2)} s`;
  return `${Math.round(value)} ms`;
}

function formatCls(value: number | null): string {
  if (value === null) return '—';
  return value.toFixed(3);
}

export function CoreWebVitalsCard({
  vitals,
}: {
  vitals: SerializedScan['coreWebVitals'];
}) {
  if (!vitals) return null;

  const { field, lab } = vitals;

  return (
    <section className="border border-[#D8D8D0] bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E0] pb-3">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
          Core Web Vitals &amp; Performance
        </h2>
        <span className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
          Field vs Lab
        </span>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[#5A5A55]">
        Real-user field data (CrUX) and synthetic lab data (PageSpeed Insights) are measured
        separately and never mixed. TBT is a lab proxy and is never presented as INP.
      </p>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {/* Field Data (CrUX) */}
        <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#0A0A0A]">
              Field Data (Real Users)
            </h3>
            <span className="border border-[#0A0A0A] bg-[#0A0A0A] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white">
              CrUX · p75
            </span>
          </div>

          {field.status === 'available' ? (
            <>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <div className="border border-[#D8D8D0] bg-white p-3">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">LCP</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0A0A0A]">
                    {formatMs(field.lcpMs)}
                  </div>
                </div>
                <div className="border border-[#D8D8D0] bg-white p-3">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">INP</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0A0A0A]">
                    {formatMs(field.inpMs)}
                  </div>
                </div>
                <div className="border border-[#D8D8D0] bg-white p-3">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">CLS</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0A0A0A]">
                    {formatCls(field.cls)}
                  </div>
                </div>
              </div>
              <p className="mt-3 text-xs text-[#5A5A55]">
                {field.note ?? 'Showing real-user CrUX p75 metrics.'}
              </p>
            </>
          ) : (
            <div className="mt-4 border border-dashed border-[#D8D8D0] bg-white p-4 text-sm text-[#5A5A55]">
              <p className="font-semibold text-[#0A0A0A]">
                {field.status === 'no_data'
                  ? 'No real-user field data available'
                  : 'Real-user field data unavailable'}
              </p>
              <p className="mt-1 text-xs text-[#5A5A55]">
                {field.note ??
                  'Chrome UX Report (CrUX) has no field metrics for this URL or origin.'}
              </p>
            </div>
          )}
        </div>

        {/* Lab Data (PageSpeed Insights) */}
        <div className="border border-[#D8D8D0] bg-[#F5F5F2] p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#0A0A0A]">
              Lab Data (Synthetic)
            </h3>
            <span className="border border-[#D8D8D0] bg-white px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#0A0A0A]">
              PSI · {lab.strategy}
            </span>
          </div>

          {lab.status === 'available' ? (
            <>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="border border-[#D8D8D0] bg-white p-3">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">Score</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0A0A0A]">
                    {lab.performanceScore ?? '—'}
                  </div>
                </div>
                <div className="border border-[#D8D8D0] bg-white p-3">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">LCP</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0A0A0A]">
                    {formatMs(lab.lcpMs)}
                  </div>
                </div>
                <div className="border border-[#D8D8D0] bg-white p-3">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">CLS</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0A0A0A]">
                    {formatCls(lab.cls)}
                  </div>
                </div>
                <div className="border border-[#D8D8D0] bg-white p-3">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">TBT (lab)</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0A0A0A]">
                    {formatMs(lab.tbtMs)}
                  </div>
                </div>
              </div>
              <p className="mt-3 text-xs text-[#5A5A55]">
                {lab.note ?? 'Synthetic Lighthouse lab data. TBT is not INP.'}
              </p>
            </>
          ) : (
            <div className="mt-4 border border-dashed border-[#D8D8D0] bg-white p-4 text-sm text-[#5A5A55]">
              <p className="font-semibold text-[#0A0A0A]">Synthetic lab data unavailable</p>
              <p className="mt-1 text-xs text-[#5A5A55]">
                {lab.note ?? 'PageSpeed Insights API did not return lab metrics for this scan.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
