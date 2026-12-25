import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSession } from '@/lib/auth';
import { PAYMENT_TARGET_ACCOUNTS } from '@/lib/cash-vouchers';
import { getErpOutstandingInvoices } from '@/lib/erp';
import { getErpSalesSyncedAt } from '@/lib/erp-mirror';
import { prisma } from '@/lib/prisma';

// Dashboard money figures: ERP receivables/payables plus the cash flow recorded as Phiếu thu chi.
export type DashboardFinance = {
  year: number;
  // When orders and invoices were last copied from ERP.
  erpSyncedAt: string | null;
  receivables: Awaited<ReturnType<typeof getErpOutstandingInvoices>> | null;
  payables: Awaited<ReturnType<typeof getErpOutstandingInvoices>> | null;
  cash: {
    // Balance of every voucher to date, by how the money moved.
    cashOnHand: number;
    bank: number;
    monthly: Array<{ month: number; in: number; out: number }>;
    totalIn: number;
    totalOut: number;
    expenses: Array<{ label: string; amount: number }>;
    voucherCount: number;
  };
};

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const vietnamMonth = (date: Date) => new Date(date.getTime() + VIETNAM_OFFSET_MS).getUTCMonth() + 1;

// "331.01 - Phải trả cho người bán - Chi nhánh 01" -> "Phải trả cho người bán"; customer refunds get their own label.
function expenseLabel(targetAccount: string) {
  if (!targetAccount) return 'Khác';
  const account = PAYMENT_TARGET_ACCOUNTS.find((item) => item.value === targetAccount);
  if (!account) return 'Khác';
  return account.icon === 'customer' ? 'Hoàn tiền khách hàng' : account.name;
}

const settle = async <T,>(promise: Promise<T>) => {
  try {
    return await promise;
  } catch (error) {
    console.warn('Dashboard finance: ERP read failed', error);
    return null;
  }
};

export async function GET(request: Request) {
  const session = getSession(await cookies());
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const requestedYear = Number(new URL(request.url).searchParams.get('year'));
  const year = Number.isInteger(requestedYear) && requestedYear > 2000 && requestedYear < 2100 ? requestedYear : new Date().getFullYear();
  // Vietnam calendar year, expressed in UTC.
  const yearStart = new Date(Date.UTC(year, 0, 1) - VIETNAM_OFFSET_MS);
  const yearEnd = new Date(Date.UTC(year + 1, 0, 1) - VIETNAM_OFFSET_MS);

  const [erpSyncedAt, receivables, payables, balances, vouchers] = await Promise.all([
    getErpSalesSyncedAt(),
    settle(getErpOutstandingInvoices('Sales Invoice')),
    settle(getErpOutstandingInvoices('Purchase Invoice')),
    prisma.cashVoucher.groupBy({ by: ['kind', 'paymentMethod'], _sum: { amount: true } }),
    prisma.cashVoucher.findMany({
      where: { createdAt: { gte: yearStart, lt: yearEnd } },
      select: { kind: true, amount: true, targetAccount: true, createdAt: true },
    }),
  ]);

  const balanceOf = (method: string) => balances
    .filter((row) => row.paymentMethod === method)
    .reduce((sum, row) => sum + (row.kind === 'thu' ? 1 : -1) * (row._sum.amount ?? 0), 0);

  const monthly = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, in: 0, out: 0 }));
  const expenseTotals = new Map<string, number>();
  for (const voucher of vouchers) {
    const bucket = monthly[vietnamMonth(voucher.createdAt) - 1];
    if (voucher.kind === 'thu') {
      bucket.in += voucher.amount;
    } else {
      bucket.out += voucher.amount;
      const label = expenseLabel(voucher.targetAccount);
      expenseTotals.set(label, (expenseTotals.get(label) ?? 0) + voucher.amount);
    }
  }

  // Largest five categories; the rest fold into "Khác".
  const sorted = [...expenseTotals].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount);
  const expenses = sorted.slice(0, 5);
  const rest = sorted.slice(5).reduce((sum, item) => sum + item.amount, 0);
  if (rest > 0) {
    const other = expenses.find((item) => item.label === 'Khác');
    if (other) other.amount += rest;
    else expenses.push({ label: 'Khác', amount: rest });
  }

  const payload: DashboardFinance = {
    year,
    erpSyncedAt: erpSyncedAt?.toISOString() ?? null,
    receivables,
    payables,
    cash: {
      cashOnHand: balanceOf('Tiền mặt'),
      bank: balanceOf('Chuyển khoản'),
      monthly,
      totalIn: monthly.reduce((sum, item) => sum + item.in, 0),
      totalOut: monthly.reduce((sum, item) => sum + item.out, 0),
      expenses,
      voucherCount: vouchers.length,
    },
  };

  return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
}
