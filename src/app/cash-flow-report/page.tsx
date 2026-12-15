import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import CashFlowReportView from '@/components/cash-flow/report-view';
import { getSession } from '@/lib/auth';

export default async function CashFlowReportPage() {
  const session = getSession(await cookies());
  if (!session) redirect('/login');

  return <CashFlowReportView />;
}
