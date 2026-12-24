import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/lib/seo/siteConfig';

export default function robots(): MetadataRoute.Robots {
  const origin = getSiteUrl();
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/tools', '/tools/', '/guides', '/guides/'],
        disallow: ['/api/', '/scans/', '/billing/'],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
