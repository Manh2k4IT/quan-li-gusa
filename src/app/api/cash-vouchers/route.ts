import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSession } from '@/lib/auth';
import { assignedCashCode } from '@/lib/cash-voucher-access';
import { prisma } from '@/lib/prisma';
import {
  VoucherInputError,
  accountListsFor,
  assertCashAccess,
  canDeleteVouchers,
  canEditAnytime,
  nextVoucherCode,
  validateVoucher,
  voucherCodePrefix,
  voucherOwnerKey,
} from '@/lib/cash-vouchers';

export async function GET() {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const [vouchers, cashCode] = await Promise.all([
    prisma.cashVoucher.findMany({ orderBy: [{ createdAt: 'desc' }, { code: 'desc' }] }),
    assignedCashCode(session),
  ]);

  return NextResponse.json({ vouchers, canDelete: canDeleteVouchers(session.role), editAnytime: canEditAnytime(session.role), ownerKey: voucherOwnerKey(session), ...accountListsFor(cashCode) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const cashCode = await assignedCashCode(session);
  let fields;
  try {
    fields = validateVoucher(await request.json());
    assertCashAccess(fields, cashCode);
  } catch (error) {
    const message = error instanceof VoucherInputError ? error.message : 'Dữ liệu không hợp lệ.';
    return NextResponse.json({ message }, { status: 400 });
  }

  const now = new Date();
  const prefix = voucherCodePrefix(fields.kind, now);
  // Two people saving at once can pick the same number; the unique code makes the second retry.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const used = await prisma.cashVoucher.findMany({ where: { code: { startsWith: prefix } }, select: { code: true } });
    try {
      const voucher = await prisma.cashVoucher.create({
        data: {
          ...fields,
          code: nextVoucherCode(prefix, used.map((item) => item.code)),
          createdAt: now,
          createdById: voucherOwnerKey(session),
          createdBy: session.name || session.email,
        },
      });
      return NextResponse.json({ voucher }, { status: 201 });
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
    }
  }

  return NextResponse.json({ message: 'Không lưu được phiếu, vui lòng thử lại.' }, { status: 409 });
}
