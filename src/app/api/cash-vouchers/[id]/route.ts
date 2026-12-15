import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canDeleteVouchers } from '@/lib/cash-vouchers';

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  if (!canDeleteVouchers(session.role)) return NextResponse.json({ message: 'Chỉ CEO/Quản lý được xóa phiếu.' }, { status: 403 });

  const { id } = await params;
  const { count } = await prisma.cashVoucher.deleteMany({ where: { id } });
  if (!count) return NextResponse.json({ message: 'Không tìm thấy phiếu này.' }, { status: 404 });

  return NextResponse.json({ deleted: id });
}
