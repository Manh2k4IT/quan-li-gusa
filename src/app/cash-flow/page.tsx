import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import CashVouchersView from '@/components/cash-flow/vouchers-view';
import { getSession } from '@/lib/auth';

export default async function CashFlowPage() {
  const session = getSession(await cookies());
  if (!session) redirect('/login');

  return <CashVouchersView />;
}
