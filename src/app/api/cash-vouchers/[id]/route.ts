import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSession } from '@/lib/auth';
import { assignedCashCode } from '@/lib/cash-voucher-access';
import { prisma } from '@/lib/prisma';
import { VoucherInputError, assertCashAccess, canDeleteVouchers, editBlockReason, validateVoucher } from '@/lib/cash-vouchers';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const voucher = await prisma.cashVoucher.findUnique({ where: { id } });
  if (!voucher) return NextResponse.json({ message: 'Không tìm thấy phiếu này.' }, { status: 404 });

  const blocked = editBlockReason(session, voucher);
  if (blocked) return NextResponse.json({ message: blocked }, { status: 403 });

  const cashCode = await assignedCashCode(session);
  let fields;
  try {
    // A voucher keeps its kind: the number (PT-/PC-) depends on it.
    fields = validateVoucher({ ...(await request.json()), kind: voucher.kind });
    assertCashAccess(fields, cashCode, voucher);
  } catch (error) {
    const message = error instanceof VoucherInputError ? error.message : 'Dữ liệu không hợp lệ.';
    return NextResponse.json({ message }, { status: 400 });
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { kind, ...changes } = fields;
  const updated = await prisma.cashVoucher.update({ where: { id }, data: changes });
  return NextResponse.json({ voucher: updated });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  if (!canDeleteVouchers(session.role)) return NextResponse.json({ message: 'Chỉ CEO và Kế toán trưởng được xóa phiếu.' }, { status: 403 });

  const { id } = await params;
  const { count } = await prisma.cashVoucher.deleteMany({ where: { id } });
  if (!count) return NextResponse.json({ message: 'Không tìm thấy phiếu này.' }, { status: 404 });

  return NextResponse.json({ deleted: id });
}
