'use client';

export function ScoreGauge({
  score,
  label = 'SEO Doctor Score',
  subtitle,
}: {
  score: number | null;
  label?: string;
  subtitle?: string;
}) {
  const tone =
    score === null
      ? { ring: 'border-[#D8D8D0] text-[#5A5A55]', badge: 'border-[#D8D8D0] bg-[#F5F5F2] text-[#5A5A55]', label: 'Unavailable' }
      : score >= 85
        ? { ring: 'border-[#008A40] text-[#008A40]', badge: 'border-[#008A40]/30 bg-[#00D664]/10 text-[#006B31]', label: 'Strong baseline' }
        : score >= 60
          ? { ring: 'border-[#B45309] text-[#92400E]', badge: 'border-[#E5A50A]/50 bg-[#E5A50A]/10 text-[#7C4A03]', label: 'Needs attention' }
          : { ring: 'border-[#FF3E00] text-[#C92A00]', badge: 'border-[#FF3E00]/30 bg-[#FF3E00]/10 text-[#B82D00]', label: 'Critical issues' };

  return (
    <div className="flex flex-col items-center justify-center border border-[#D8D8D0] bg-white p-6 text-center">
      <span className="mb-4 inline-flex items-center gap-1.5 border border-[#D8D8D0] bg-[#F5F5F2] px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-widest text-[#5A5A55]">
        <span className="inline-block h-1.5 w-1.5 bg-[#FF3E00]" aria-hidden="true" />
        {label}
      </span>
      <div
        className={`flex h-28 w-28 items-center justify-center border-4 ${tone.ring}`}
        aria-label={score === null ? 'Score unavailable' : `${label} ${score} out of 100`}
      >
        <div>
          <div className="font-mono text-4xl font-bold leading-none tabular-nums">
            {score ?? '—'}
          </div>
          <div className="mt-1.5 font-mono text-[10px] uppercase tracking-widest text-[#767670]">
            / 100
          </div>
        </div>
      </div>
      <span className={`mt-4 border px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wider ${tone.badge}`}>
        {tone.label}
      </span>
      <p className="mt-3 max-w-[220px] text-xs leading-relaxed text-[#5A5A55]">
        {subtitle ?? (
          <>
            SEO Doctor&apos;s own diagnostic measure (not a Google score). Checks marked{' '}
            <em>not checked</em> are excluded.
          </>
        )}
      </p>
    </div>
  );
}
