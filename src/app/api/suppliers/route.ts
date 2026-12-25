import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { canManageModule, getSession } from '@/lib/auth';
import { getErpSuppliers } from '@/lib/suppliers';

export async function GET() {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  if (!canManageModule(session.role)) return NextResponse.json({ message: 'Bạn không có quyền xem nhà cung cấp.' }, { status: 403 });

  try {
    return NextResponse.json({ suppliers: await getErpSuppliers() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Supplier list error:', error);
    return NextResponse.json({ message: 'Không thể tải danh sách nhà cung cấp từ ERP.' }, { status: 502 });
  }
}
