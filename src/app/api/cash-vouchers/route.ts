import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSession } from '@/lib/auth';
import { cashVoucherAccess } from '@/lib/cash-voucher-access';
import { prisma } from '@/lib/prisma';
import {
  VoucherInputError,
  accountListsFor,
  assertAccountAccess,
  canAssignAccounts,
  canDeleteVouchers,
  canEditAnytime,
  listedAccountCodes,
  nextVoucherCode,
  validateVoucher,
  voucherCodePrefix,
  voucherOwnerKey,
} from '@/lib/cash-vouchers';

export async function GET() {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const { accountCodes, ownCodes, visible } = await cashVoucherAccess(session);
  const vouchers = await prisma.cashVoucher.findMany({ where: visible, orderBy: [{ createdAt: 'desc' }, { code: 'desc' }] });

  return NextResponse.json({ vouchers, listedCodes: listedAccountCodes(ownCodes, accountCodes, vouchers), canAssign: canAssignAccounts(session.role), canDelete: canDeleteVouchers(session.role), editAnytime: canEditAnytime(session.role), ownerKey: voucherOwnerKey(session), ...accountListsFor(accountCodes) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const { category, accountCodes } = await cashVoucherAccess(session);
  let fields;
  try {
    fields = validateVoucher(await request.json());
    assertAccountAccess(fields, accountCodes);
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
          category,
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
