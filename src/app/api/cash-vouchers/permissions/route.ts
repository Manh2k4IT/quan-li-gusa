import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { recordActivity } from '@/lib/activity';
import { getSession } from '@/lib/auth';
import { MONEY_ACCOUNT_CODES, canAssignAccounts, defaultAccountCodes, parseAccountCodes } from '@/lib/cash-vouchers';
import { prisma } from '@/lib/prisma';

const select = { id: true, name: true, email: true, role: true, category: true, cashAccounts: true } as const;

// Everyone who can be given accounts. The CEO always has them all and is left out.
async function listPeople() {
  const users = await prisma.user.findMany({ where: { role: { not: 'CEO' } }, select, orderBy: { name: 'asc' } });
  return users.map(({ cashAccounts, ...user }) => ({
    ...user,
    // null: not set, so the accounts follow the person's Phân loại (defaults).
    accounts: parseAccountCodes(cashAccounts),
    defaults: defaultAccountCodes(user.category),
  }));
}

async function denied() {
  const session = getSession(await cookies());
  if (!session) return { response: NextResponse.json({ message: 'Unauthorized' }, { status: 401 }) };
  if (!canAssignAccounts(session.role)) return { response: NextResponse.json({ message: 'Chỉ CEO được phân quyền tài khoản.' }, { status: 403 }) };
  return { session };
}

export async function GET() {
  const { response } = await denied();
  if (response) return response;
  return NextResponse.json({ people: await listPeople() }, { headers: { 'Cache-Control': 'no-store' } });
}

// Body: { changes: [{ userId, accounts: string[] | null }] }. null goes back to the accounts of the Phân loại.
export async function PUT(request: Request) {
  const { response, session } = await denied();
  if (response) return response;

  const body = await request.json().catch(() => null) as { changes?: unknown } | null;
  const changes = Array.isArray(body?.changes) ? body.changes as { userId?: unknown; accounts?: unknown }[] : [];
  const valid = changes.length > 0 && changes.every((change) => typeof change?.userId === 'string'
    && (change.accounts === null || (Array.isArray(change.accounts) && change.accounts.every((code) => MONEY_ACCOUNT_CODES.includes(code)))));
  if (!valid) return NextResponse.json({ message: 'Dữ liệu phân quyền không hợp lệ.' }, { status: 400 });

  const users = await prisma.user.findMany({ where: { id: { in: changes.map((change) => change.userId as string) }, role: { not: 'CEO' } }, select });
  const byId = new Map(users.map((user) => [user.id, user]));
  if (changes.some((change) => !byId.has(change.userId as string))) {
    return NextResponse.json({ message: 'Có người dùng không còn tồn tại. Vui lòng mở lại bảng phân quyền.' }, { status: 409 });
  }

  // Stored in the order of the account list, once each.
  const updates = changes.map((change) => ({
    user: byId.get(change.userId as string)!,
    codes: change.accounts === null ? null : MONEY_ACCOUNT_CODES.filter((code) => (change.accounts as string[]).includes(code)),
  }));
  await prisma.$transaction(updates.map(({ user, codes }) => prisma.user.update({
    where: { id: user.id },
    data: { cashAccounts: codes ? JSON.stringify(codes) : null },
  })));
  for (const { user, codes } of updates) {
    await recordActivity({
      userEmail: session.email,
      action: 'updated_cash_accounts',
      entityType: 'user',
      entityId: user.id,
      details: `${user.name} (${user.email}): tài khoản thu chi → ${codes ? codes.join(', ') || 'không có' : 'theo phân loại'}`,
    });
  }
  return NextResponse.json({ people: await listPeople() });
}
