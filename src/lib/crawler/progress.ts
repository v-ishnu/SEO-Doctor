export interface ProgressCalculationInput {
  pagesDiscovered: number;
  pagesCrawled: number;
  discoveryComplete: boolean;
  isActive: boolean;
  isCompleted: boolean;
  previousMaxPercent?: number;
}

export interface ProgressCalculationOutput {
  /** 0-100 integer when determinate; null when total is unknown/discovering. */
  percent: number | null;
  indeterminate: boolean;
}

/**
 * Computes a truthful, monotonic crawl progress percentage:
 * - While discovery hasn't found any pages (or total is unknown with 0 completed),
 *   returns `percent: null` + `indeterminate: true` so the UI never shows a fake 0%.
 * - While active (`queued` / `running`), caps at 99% so 100% is shown ONLY after
 *   all crawl and analysis stages finish.
 * - Preserves monotonicity via `previousMaxPercent` when new URLs expand the denominator.
 */
export function computeCrawlProgressPercent(
  input: ProgressCalculationInput
): ProgressCalculationOutput {
  const { pagesDiscovered, pagesCrawled, discoveryComplete, isActive, isCompleted } = input;
  const prev = Math.max(0, Math.min(99, input.previousMaxPercent ?? 0));

  if (isCompleted) {
    return { percent: 100, indeterminate: false };
  }

  if (pagesDiscovered <= 0) {
    return { percent: null, indeterminate: isActive };
  }

  // While initial discovery is still running and no page has finished yet, keep indeterminate.
  if (!discoveryComplete && pagesCrawled === 0 && isActive) {
    return { percent: null, indeterminate: true };
  }

  const boundedChecked = Math.max(0, Math.min(pagesCrawled, pagesDiscovered));
  const raw = Math.round((boundedChecked / pagesDiscovered) * 100);
  const monotonic = Math.max(prev, raw);
  const clamped = isActive ? Math.min(99, monotonic) : Math.min(100, monotonic);

  return { percent: clamped, indeterminate: false };
}
