import type { SessionUser } from '@/lib/auth';
import { cashCodeOfCategory, voucherOwnerKey } from '@/lib/cash-vouchers';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

const HEAD_OFFICE = 'Tổng điều hành';
const UNASSIGNED = 'Chưa phân loại';

// What this session may use and see, from its Phân loại. Read from the database on every request,
// so a new assignment in Quản lý người dùng applies right away.
export async function cashVoucherAccess(session: SessionUser) {
  const select = { category: true } as const;
  const user = (session.id ? await prisma.user.findUnique({ where: { id: session.id }, select }) : null)
    ?? await prisma.user.findUnique({ where: { email: session.email.trim().toLowerCase() }, select });
  const category = user?.category ?? UNASSIGNED;
  // The one cash account this session may use, or null when it may use all.
  const cashCode = cashCodeOfCategory(category);
  return { category, cashCode, visible: visibleVouchers(session, category, cashCode) };
}

// Tổng điều hành sees every voucher. A store sees the ones made by its people and any that move its
// cash account. Everyone else (Chưa phân loại) sees only their own.
function visibleVouchers(session: SessionUser, category: string, cashCode: string | null): Prisma.CashVoucherWhereInput {
  if (category === HEAD_OFFICE) return {};
  if (!cashCode) return { createdById: voucherOwnerKey(session) };
  const account = { startsWith: `${cashCode} - ` };
  return { OR: [{ category }, { sourceAccount: account }, { targetAccount: account }] };
}
