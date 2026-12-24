import type { CheckCategory, CheckResult, CheckSeverity, CheckStatus } from '@/lib/checks/types';

export interface CheckMetadata {
  id: string;
  label: string;
  category: CheckCategory;
  severity: CheckSeverity;
  description: string;
}

export const SEVERITY_WEIGHTS: Record<CheckSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
  info: 0,
};

export const SEVERITY_ORDER: Record<CheckSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

export const STATUS_SORT_ORDER: Record<CheckStatus, number> = {
  fail: 0,
  warn: 1,
  not_checked: 2,
  pass: 3,
};

export const CATEGORY_LABELS: Record<CheckCategory, string> = {
  security: 'Security',
  crawlability: 'Crawlability & Indexing',
  'on-page': 'On-Page SEO',
  social: 'Social Sharing',
  'structured-data': 'Structured Data',
  mobile: 'Mobile Usability',
  links: 'Links',
};

/**
 * Fixed severity weights and metadata for every Phase 1 check.
 * A check always reports the same severity regardless of pass/warn/fail/not_checked.
 */
export const CHECK_METADATA: Record<string, CheckMetadata> = {
  https: {
    id: 'https',
    label: 'HTTPS Enabled',
    category: 'security',
    severity: 'critical',
    description: 'Verifies the final page URL is served over HTTPS.',
  },
  'status-code': {
    id: 'status-code',
    label: 'HTTP Status Code',
    category: 'crawlability',
    severity: 'critical',
    description: 'Verifies the page returns a healthy 2xx HTTP status code.',
  },
  noindex: {
    id: 'noindex',
    label: 'Indexing Directives (noindex)',
    category: 'crawlability',
    severity: 'critical',
    description: 'Checks meta robots tags and X-Robots-Tag headers for accidental noindex.',
  },
  title: {
    id: 'title',
    label: 'Title Tag',
    category: 'on-page',
    severity: 'high',
    description: 'Checks presence, uniqueness, and length of the HTML <title> tag.',
  },
  headings: {
    id: 'headings',
    label: 'H1 & Heading Order',
    category: 'on-page',
    severity: 'high',
    description: 'Checks for a single H1 heading and logical heading hierarchy without skipped levels.',
  },
  canonical: {
    id: 'canonical',
    label: 'Canonical URL',
    category: 'crawlability',
    severity: 'high',
    description: 'Verifies a valid <link rel="canonical"> tag is present.',
  },
  viewport: {
    id: 'viewport',
    label: 'Mobile Viewport Tag',
    category: 'mobile',
    severity: 'high',
    description: 'Verifies the page declares a responsive viewport meta tag.',
  },
  'broken-links': {
    id: 'broken-links',
    label: 'Broken Links',
    category: 'links',
    severity: 'high',
    description: 'Tests a bounded sample of links on the page for 4xx/5xx or unreachable responses.',
  },
  redirects: {
    id: 'redirects',
    label: 'Redirect Chain',
    category: 'crawlability',
    severity: 'medium',
    description: 'Checks whether the URL triggers unnecessary redirect hops.',
  },
  'meta-description': {
    id: 'meta-description',
    label: 'Meta Description',
    category: 'on-page',
    severity: 'medium',
    description: 'Checks presence and length of the meta description tag.',
  },
  'image-alt': {
    id: 'image-alt',
    label: 'Image Alt Text',
    category: 'on-page',
    severity: 'medium',
    description: 'Checks that images include descriptive alt attributes.',
  },
  'robots-txt': {
    id: 'robots-txt',
    label: 'robots.txt',
    category: 'crawlability',
    severity: 'medium',
    description: 'Checks whether robots.txt exists and whether this page is crawlable.',
  },
  sitemap: {
    id: 'sitemap',
    label: 'XML Sitemap',
    category: 'crawlability',
    severity: 'medium',
    description: 'Checks for a reachable, valid XML sitemap in robots.txt or /sitemap.xml.',
  },
  'structured-data': {
    id: 'structured-data',
    label: 'Structured Data (JSON-LD)',
    category: 'structured-data',
    severity: 'medium',
    description: 'Parses JSON-LD scripts and validates basic @context and @type fields.',
  },
  'open-graph': {
    id: 'open-graph',
    label: 'Open Graph Tags',
    category: 'social',
    severity: 'low',
    description: 'Checks essential Open Graph metadata (og:title, og:description, og:image, og:url).',
  },
};

export function buildCheckResult(
  id: keyof typeof CHECK_METADATA,
  status: CheckStatus,
  evidence: string,
  howToFix: string
): CheckResult {
  const meta = CHECK_METADATA[id];
  if (!meta) {
    throw new Error(`Unknown check id: ${id}`);
  }
  return {
    id: meta.id,
    category: meta.category,
    status,
    severity: meta.severity,
    evidence,
    howToFix,
  };
}
