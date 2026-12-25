import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import SupplierDirectoryView from '@/components/supplier-directory-view';
import { canManageModule, getSession } from '@/lib/auth';

// Purchase amounts and debts: management only.
export default async function SuppliersPage() {
  const session = getSession(await cookies());
  if (!session) redirect('/login');
  if (!canManageModule(session.role)) redirect('/customers');

  return <SupplierDirectoryView />;
}
