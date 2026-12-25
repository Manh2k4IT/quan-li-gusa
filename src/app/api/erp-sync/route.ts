import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSession } from '@/lib/auth';
import { refreshErpSalesNow } from '@/lib/erp-jobs';

// Used by the dashboard's "Tải lại" button.
export async function POST() {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  await refreshErpSalesNow();
  return NextResponse.json({ ok: true });
}
