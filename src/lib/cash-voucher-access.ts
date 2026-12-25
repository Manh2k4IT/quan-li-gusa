import type { SessionUser } from '@/lib/auth';
import { MONEY_ACCOUNT_CODES, defaultAccountCodes, parseAccountCodes, usableAccountCodes, voucherOwnerKey } from '@/lib/cash-vouchers';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';

const HEAD_OFFICE = 'Tổng điều hành';
const UNASSIGNED = 'Chưa phân loại';

// What this session may use and see: the accounts the CEO gave this person (Phân quyền in Phiếu thu chi), or
// what their Phân loại gives when none were set. Read from the database on every request, so a change applies right away.
export async function cashVoucherAccess(session: SessionUser) {
  const select = { category: true, role: true, cashAccounts: true } as const;
  const user = (session.id ? await prisma.user.findUnique({ where: { id: session.id }, select }) : null)
    ?? await prisma.user.findUnique({ where: { email: session.email.trim().toLowerCase() }, select });
  const category = user?.category ?? UNASSIGNED;
  // The CEO hands out the accounts, so always has them all, whatever their Phân loại or an earlier list says.
  const assigned = (user?.role ?? session.role) === 'CEO' ? MONEY_ACCOUNT_CODES : parseAccountCodes(user?.cashAccounts);
  return {
    category,
    // The cash and bank accounts this session may put on a voucher, or null when it may use all.
    accountCodes: assigned ?? usableAccountCodes(category),
    // The accounts ticked for this person in Phân quyền.
    ownCodes: assigned ?? defaultAccountCodes(category),
    visible: visibleVouchers(session, category, assigned),
  };
}

// Tổng điều hành, and anyone given every account, sees every voucher. Others see the ones that move an account
// of theirs, whoever made them, and always their own. Without a list from the CEO, a store also sees everything
// its people made, and Chưa phân loại has no accounts, so only their own.
function visibleVouchers(session: SessionUser, category: string, assigned: string[] | null): Prisma.CashVoucherWhereInput {
  if (assigned ? assigned.length === MONEY_ACCOUNT_CODES.length : category === HEAD_OFFICE) return {};
  const own = { createdById: voucherOwnerKey(session) };
  if (!assigned && category === UNASSIGNED) return own;

  const usesAccount = (assigned ?? defaultAccountCodes(category)).flatMap((code) => {
    const account = { startsWith: `${code} - ` };
    return [{ sourceAccount: account }, { targetAccount: account }, { companyBankAccount: account }];
  });
  // With a list, colleagues' vouchers on other accounts are hidden, but not those saved without any account.
  const colleagues = assigned ? { category, sourceAccount: '', targetAccount: '', companyBankAccount: '' } : { category };
  return { OR: [own, ...(category === UNASSIGNED ? [] : [colleagues]), ...usesAccount] };
}
