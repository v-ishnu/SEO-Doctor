import type { Metadata } from 'next';

export const SITE_NAME = 'SEO Doctor';
export const SITE_CATEGORY = 'SEO Tools Platform';
export const SITE_DEFAULT_TITLE = 'SEO Doctor — Free Online SEO Tools & Technical Website Audit';
export const SITE_DEFAULT_DESCRIPTION =
  'Audit any public website or XML sitemap with SEO Doctor. Check meta tags, broken links, robots.txt, sitemaps, structured data, mobile viewport, and Core Web Vitals (CrUX vs. PageSpeed lab).';
export const OG_IMAGE_PATH = '/og-image.png?v=1';

/**
 * Resolves the canonical public origin for metadata, sitemaps, robots.txt, and JSON-LD.
 * Uses explicit server env vars only (never trusts client-supplied Host headers).
 */
export function getSiteUrl(): string {
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.SITE_URL,
    process.env.AUTH_URL,
  ];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed candidate
    }
  }
  return 'http://localhost:3000';
}

/**
 * Returns a normalized absolute canonical URL without trailing slashes
 * (except for the root path `/`).
 */
export function buildCanonicalUrl(pathname: string): string {
  const origin = getSiteUrl();
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const withoutQuery = cleanPath.split('?')[0]?.split('#')[0] ?? '/';
  if (withoutQuery === '/' || withoutQuery === '') {
    return `${origin}/`;
  }
  return `${origin}${withoutQuery.replace(/\/+$/, '')}`;
}

export interface PageMetadataInput {
  title: string;
  description: string;
  path: string;
  type?: 'website' | 'article';
  publishedTime?: string;
  modifiedTime?: string;
  noIndex?: boolean;
}

export function buildPageMetadata({
  title,
  description,
  path,
  type = 'website',
  publishedTime,
  modifiedTime,
  noIndex = false,
}: PageMetadataInput): Metadata {
  const canonical = buildCanonicalUrl(path);
  const ogImageUrl = `${getSiteUrl()}${OG_IMAGE_PATH}`;

  return {
    title,
    description,
    alternates: noIndex ? undefined : { canonical },
    robots: noIndex
      ? { index: false, follow: false }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            'max-snippet': -1,
            'max-image-preview': 'large',
            'max-video-preview': -1,
          },
        },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: SITE_NAME,
      type,
      ...(type === 'article' && publishedTime ? { publishedTime } : {}),
      ...(type === 'article' && modifiedTime ? { modifiedTime } : {}),
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `${SITE_NAME} — Technical SEO Audit & Online SEO Tools`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

export function buildOrganizationJsonLd() {
  const origin = getSiteUrl();
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: `${origin}/`,
    logo: `${origin}/android-chrome-512x512.png?v=1`,
    description: SITE_DEFAULT_DESCRIPTION,
  };
}

export function buildWebSiteJsonLd() {
  const origin = getSiteUrl();
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: `${origin}/`,
    description: SITE_DEFAULT_DESCRIPTION,
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: `${origin}/`,
    },
  };
}

export function buildWebPageJsonLd(input: {
  name: string;
  description: string;
  path: string;
}) {
  const origin = getSiteUrl();
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: input.name,
    description: input.description,
    url: buildCanonicalUrl(input.path),
    isPartOf: {
      '@type': 'WebSite',
      name: SITE_NAME,
      url: `${origin}/`,
    },
  };
}

export function buildBreadcrumbJsonLd(
  items: Array<{ name: string; path: string }>
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: buildCanonicalUrl(item.path),
    })),
  };
}

/**
 * SoftwareApplication schema for genuine SEO Doctor tools.
 * Intentionally omits fake ratings, review counts, and unverified prices.
 */
export function buildSoftwareApplicationJsonLd(input: {
  name: string;
  description: string;
  path: string;
  category?: string;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: input.name,
    description: input.description,
    url: buildCanonicalUrl(input.path),
    applicationCategory: input.category ?? 'DeveloperApplication',
    operatingSystem: 'Web',
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: `${getSiteUrl()}/`,
    },
  };
}

export function buildArticleJsonLd(input: {
  headline: string;
  description: string;
  path: string;
  datePublished: string;
  dateModified: string;
}) {
  const origin = getSiteUrl();
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: input.headline,
    description: input.description,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': buildCanonicalUrl(input.path),
    },
    datePublished: input.datePublished,
    dateModified: input.dateModified,
    author: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: `${origin}/`,
    },
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      logo: {
        '@type': 'ImageObject',
        url: `${origin}/android-chrome-512x512.png?v=1`,
      },
    },
    image: `${origin}${OG_IMAGE_PATH}`,
  };
}

export function buildFaqJsonLd(items: Array<{ q: string; a: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  };
}
