import type { SessionUser } from '@/lib/auth';
import { cashCodeOfCategory } from '@/lib/cash-vouchers';
import { prisma } from '@/lib/prisma';

// The one cash account this session may use, or null when it may use all. Read from the database on
// every request, so a new assignment in Quản lý người dùng applies right away.
export async function assignedCashCode(session: SessionUser) {
  const select = { category: true } as const;
  const user = (session.id ? await prisma.user.findUnique({ where: { id: session.id }, select }) : null)
    ?? await prisma.user.findUnique({ where: { email: session.email.trim().toLowerCase() }, select });
  return cashCodeOfCategory(user?.category);
}
