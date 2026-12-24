'use client';

import { CATEGORY_LABELS } from '@/lib/checks/metadata';
import type { CategoryScoreDoc } from '@/lib/models/Scan';

export function CategoryBreakdown({ categories }: { categories: CategoryScoreDoc[] }) {
  return (
    <div className="border border-[#D8D8D0] bg-white p-6">
      <div className="flex items-center justify-between border-b border-[#E8E8E0] pb-3">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
          Category Scores
        </h2>
        <span className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
          Weighted Index
        </span>
      </div>
      <div className="mt-5 space-y-5">
        {categories.map((cat) => {
          const barColor =
            cat.score === null
              ? 'bg-[#D8D8D0]'
              : cat.score >= 85
                ? 'bg-[#008A40]'
                : cat.score >= 60
                  ? 'bg-[#B45309]'
                  : 'bg-[#FF3E00]';
          return (
            <div key={cat.category}>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-semibold text-[#0A0A0A]">
                  {CATEGORY_LABELS[cat.category]}
                </span>
                <span className="font-mono text-xs font-semibold tabular-nums text-[#0A0A0A]">
                  {cat.score === null ? 'NOT CHECKED' : `${cat.score}/100`}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden bg-[#E8E8E0]">
                <div
                  className={`h-full transition-all motion-reduce:transition-none ${barColor}`}
                  style={{ width: `${cat.score ?? 0}%` }}
                />
              </div>
              <div className="mt-1.5 flex flex-wrap gap-3 font-mono text-[10px] uppercase tracking-wider text-[#5A5A55]">
                <span>{cat.passCount} pass</span>
                <span>{cat.warnCount} warn</span>
                <span>{cat.failCount} fail</span>
                {cat.notCheckedCount > 0 && <span>{cat.notCheckedCount} not checked</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
