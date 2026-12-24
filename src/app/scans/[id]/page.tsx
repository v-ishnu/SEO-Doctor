import type { Metadata } from 'next';
import { ScanReportClient } from '@/components/ScanReportClient';

export const metadata: Metadata = {
  title: 'Scan Report | SEO Doctor',
  robots: { index: false, follow: false },
};

export default async function ScanReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ScanReportClient scanId={id} />;
}
