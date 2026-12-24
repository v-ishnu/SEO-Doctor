import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import Link from 'next/link';
import { AuthNav } from '@/components/AuthNav';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

import {
  getSiteUrl,
  OG_IMAGE_PATH,
  SITE_DEFAULT_DESCRIPTION,
  SITE_DEFAULT_TITLE,
  SITE_NAME,
} from '@/lib/seo/siteConfig';

export const viewport: Viewport = {
  themeColor: '#0A0A0A',
};

const siteUrl = getSiteUrl();
const googleVerification = process.env.GOOGLE_SITE_VERIFICATION?.trim();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: SITE_DEFAULT_TITLE,
  description: SITE_DEFAULT_DESCRIPTION,
  applicationName: SITE_NAME,
  manifest: '/site.webmanifest?v=1',
  alternates: {
    canonical: `${siteUrl}/`,
  },
  openGraph: {
    title: SITE_DEFAULT_TITLE,
    description: SITE_DEFAULT_DESCRIPTION,
    url: `${siteUrl}/`,
    siteName: SITE_NAME,
    type: 'website',
    images: [
      {
        url: `${siteUrl}${OG_IMAGE_PATH}`,
        width: 1200,
        height: 630,
        alt: `${SITE_NAME} — Technical SEO Audit & Online SEO Tools`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_DEFAULT_TITLE,
    description: SITE_DEFAULT_DESCRIPTION,
    images: [`${siteUrl}${OG_IMAGE_PATH}`],
  },
  ...(googleVerification ? { verification: { google: googleVerification } } : {}),
  icons: {
    icon: [
      { url: '/favicon.ico?v=1', sizes: 'any' },
      { url: '/favicon.svg?v=1', type: 'image/svg+xml' },
      { url: '/favicon-32x32.png?v=1', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png?v=1', sizes: '16x16', type: 'image/png' },
    ],
    shortcut: [{ url: '/favicon.ico?v=1' }],
    apple: [{ url: '/apple-touch-icon.png?v=1', sizes: '180x180', type: 'image/png' }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="flex min-h-screen flex-col bg-[#F5F5F2] text-[#0A0A0A]">
        <header className="sticky top-0 z-40 border-b border-[#D8D8D0] bg-[#F5F5F2]/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
            <Link
              href="/"
              className="group flex items-center gap-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3E00]"
            >
              <span className="bg-[#0A0A0A] px-2 py-1 font-mono text-sm font-bold tracking-tighter text-white transition-colors duration-150 group-hover:bg-[#FF3E00] motion-reduce:transition-none">
                SD/
              </span>
              <span className="font-sans text-lg font-bold tracking-tight text-[#0A0A0A]">
                SEO Doctor
              </span>
            </Link>

            <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-4 lg:gap-6">
              <Link
                href="/tools"
                className="py-1 font-mono text-xs uppercase tracking-widest text-[#5A5A55] transition-colors hover:border-b-2 hover:border-[#FF3E00] hover:text-[#0A0A0A] motion-reduce:transition-none md:hidden"
              >
                Tools
              </Link>
              <div className="hidden items-center gap-6 md:flex">
                <Link
                  href="/tools"
                  className="py-1 font-mono text-xs uppercase tracking-widest text-[#5A5A55] transition-colors hover:border-b-2 hover:border-[#FF3E00] hover:text-[#0A0A0A] motion-reduce:transition-none"
                >
                  Tools
                </Link>
                <Link
                  href="/guides"
                  className="py-1 font-mono text-xs uppercase tracking-widest text-[#5A5A55] transition-colors hover:border-b-2 hover:border-[#FF3E00] hover:text-[#0A0A0A] motion-reduce:transition-none"
                >
                  Guides
                </Link>
                <Link
                  href="/#features"
                  className="py-1 font-mono text-xs uppercase tracking-widest text-[#5A5A55] transition-colors hover:border-b-2 hover:border-[#FF3E00] hover:text-[#0A0A0A] motion-reduce:transition-none"
                >
                  Capabilities
                </Link>
                <Link
                  href="/#pricing"
                  className="py-1 font-mono text-xs uppercase tracking-widest text-[#5A5A55] transition-colors hover:border-b-2 hover:border-[#FF3E00] hover:text-[#0A0A0A] motion-reduce:transition-none"
                >
                  Pricing
                </Link>
                <Link
                  href="/#faq"
                  className="py-1 font-mono text-xs uppercase tracking-widest text-[#5A5A55] transition-colors hover:border-b-2 hover:border-[#FF3E00] hover:text-[#0A0A0A] motion-reduce:transition-none"
                >
                  FAQ
                </Link>
              </div>
              <AuthNav />
            </nav>
          </div>
        </header>

        <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8">
          {children}
        </main>

        <footer className="mt-20 border-t border-[#282828] bg-[#0A0A0A] pb-12 pt-16 font-mono text-xs text-[#F5F5F2]">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 gap-10 border-b border-[#282828] pb-14 md:grid-cols-12">
              <div className="space-y-4 md:col-span-5">
                <div className="flex items-center gap-3">
                  <span className="bg-[#FF3E00] px-2 py-1 font-mono text-sm font-bold tracking-tighter text-white">
                    SD/
                  </span>
                  <span className="font-sans text-xl font-bold tracking-tight text-white">
                    SEO Doctor
                  </span>
                </div>
                <p className="max-w-sm font-sans text-sm leading-relaxed text-[#8A8A82]">
                  Technical SEO diagnostics, full-sitemap crawling, CrUX vs. PageSpeed separation,
                  and prioritized fix guidance.
                </p>
                <div className="flex items-center gap-2 pt-1 text-[#8A8A82]">
                  <span className="status-beacon inline-block h-2 w-2 rounded-full bg-[#00D664]" />
                  <span className="text-[11px] uppercase tracking-wider">
                    SYS_STATUS: DIAGNOSTICS READY
                  </span>
                </div>
              </div>

              <div className="space-y-3 md:col-span-3">
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-widest text-white">
                  Navigation
                </span>
                <ul className="space-y-2 text-[#8A8A82]">
                  <li>
                    <Link href="/tools" className="transition-colors hover:text-[#FF3E00]">
                      01 // SEO Tools
                    </Link>
                  </li>
                  <li>
                    <Link href="/guides" className="transition-colors hover:text-[#FF3E00]">
                      02 // Technical Guides
                    </Link>
                  </li>
                  <li>
                    <Link href="/#pricing" className="transition-colors hover:text-[#FF3E00]">
                      03 // Pricing
                    </Link>
                  </li>
                  <li>
                    <Link href="/#faq" className="transition-colors hover:text-[#FF3E00]">
                      04 // FAQ
                    </Link>
                  </li>
                </ul>
              </div>

              <div className="space-y-3 md:col-span-4">
                <span className="mb-2 block text-[11px] font-bold uppercase tracking-widest text-white">
                  Workspace &amp; Notice
                </span>
                <ul className="space-y-2 text-[#8A8A82]">
                  <li>
                    <Link href="/" className="transition-colors hover:text-[#FF3E00]">
                      New Audit
                    </Link>
                  </li>
                  <li>
                    <Link href="/scans" className="transition-colors hover:text-[#FF3E00]">
                      My Scans
                    </Link>
                  </li>
                  <li>
                    <Link href="/billing" className="transition-colors hover:text-[#FF3E00]">
                      Billing &amp; Passes
                    </Link>
                  </li>
                </ul>
                <p className="pt-3 font-sans text-xs leading-relaxed text-[#8A8A82]">
                  Fixing flagged issues can improve crawlability and user experience, but search
                  engines control ranking algorithms and SEO Doctor does not promise or guarantee
                  search rankings or traffic.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-6 text-[11px] uppercase tracking-wider text-[#8A8A82]">
              <span>SEO DOCTOR // TECHNICAL DIAGNOSTICS</span>
              <span>RESPECTS ROBOTS.TXT · NO RANKING GUARANTEES</span>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
