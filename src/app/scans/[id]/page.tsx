import { ScanReportClient } from '@/components/ScanReportClient';

export default async function ScanReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ScanReportClient scanId={id} />;
}
