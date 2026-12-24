import { buildCheckResult } from '@/lib/checks/metadata';
import type { CheckContext, CheckResult } from '@/lib/checks/types';

function extractTypes(node: unknown): string[] {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) {
    return node.flatMap((item) => extractTypes(item));
  }
  const obj = node as Record<string, unknown>;
  const types: string[] = [];
  const rawType = obj['@type'];
  if (typeof rawType === 'string') {
    types.push(rawType);
  } else if (Array.isArray(rawType)) {
    for (const item of rawType) {
      if (typeof item === 'string') types.push(item);
    }
  }
  if (Array.isArray(obj['@graph'])) {
    types.push(...extractTypes(obj['@graph']));
  }
  return types;
}

export function checkStructuredData(context: CheckContext): CheckResult {
  const $ = context.$;
  if (!$) {
    return buildCheckResult(
      'structured-data',
      'not_checked',
      'HTML was unavailable, so structured data could not be inspected.',
      'Ensure the page returns readable HTML and re-run the scan.'
    );
  }

  const scripts = $('script[type]').filter((_idx, el) => {
    return ($(el).attr('type') ?? '').trim().toLowerCase() === 'application/ld+json';
  });

  if (scripts.length === 0) {
    return buildCheckResult(
      'structured-data',
      'warn',
      'No JSON-LD structured data (<script type="application/ld+json">) found on the page.',
      'Where relevant, add valid Schema.org JSON-LD markup (e.g., Organization, Article, Product, BreadcrumbList) describing the page entity.'
    );
  }

  let validBlocks = 0;
  let invalidJsonBlocks = 0;
  let missingSchemaFields = 0;
  const discoveredTypes = new Set<string>();

  scripts.each((_idx, el) => {
    const raw = $(el).contents().text().trim();
    if (!raw) {
      invalidJsonBlocks += 1;
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      invalidJsonBlocks += 1;
      return;
    }

    const types = extractTypes(parsed);
    const hasContext =
      parsed !== null &&
      typeof parsed === 'object' &&
      (Array.isArray(parsed)
        ? parsed.some((item) => item && typeof item === 'object' && '@context' in item)
        : '@context' in parsed);

    if (!hasContext || types.length === 0) {
      missingSchemaFields += 1;
      return;
    }

    validBlocks += 1;
    for (const t of types) {
      discoveredTypes.add(t);
    }
  });

  if (invalidJsonBlocks > 0 && validBlocks === 0) {
    return buildCheckResult(
      'structured-data',
      'fail',
      `Found ${invalidJsonBlocks} JSON-LD block(s) with invalid JSON syntax and no valid blocks.`,
      'Fix syntax errors in your <script type="application/ld+json"> block(s) and validate with a structured data testing tool.'
    );
  }

  if (invalidJsonBlocks > 0 || missingSchemaFields > 0) {
    return buildCheckResult(
      'structured-data',
      'warn',
      `Found ${validBlocks} valid JSON-LD block(s) (${[...discoveredTypes].join(', ') || 'none'}), ${invalidJsonBlocks} invalid JSON block(s), and ${missingSchemaFields} block(s) missing @context or @type.`,
      'Ensure every JSON-LD block parses cleanly and defines both "@context": "https://schema.org" and an appropriate "@type".'
    );
  }

  return buildCheckResult(
    'structured-data',
    'pass',
    `Found ${validBlocks} valid JSON-LD block(s) with @type: ${[...discoveredTypes].join(', ')}.`,
    'No action needed. Periodically verify structured data matches visible page content.'
  );
}
