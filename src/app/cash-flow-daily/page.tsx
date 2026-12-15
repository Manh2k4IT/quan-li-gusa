import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import CashFlowDailyView from '@/components/cash-flow/daily-view';
import { getSession } from '@/lib/auth';

export default async function CashFlowDailyPage() {
  const session = getSession(await cookies());
  if (!session) redirect('/login');

  return <CashFlowDailyView />;
}
