import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SESSION_COOKIE, sessionCookieOptions } from '@/lib/session-cookie';
import { isPageAllowed } from '@/lib/sale-access';
import { prisma } from '@/lib/prisma';

type CookieSession = { email?: string; name?: string; role?: string; id?: string };

function readSession(value: string | undefined): CookieSession | null {
  if (!value) return null;
  try {
    const session = JSON.parse(value);
    return session?.email ? session : null;
  } catch {
    return null;
  }
}

// The cookie holds the role from login time; re-read it from the database so a role
// changed in Quản lý người dùng takes effect without logging out and back in.
async function refreshSession(user: CookieSession) {
  try {
    const dbUser = await prisma.user.findUnique({
      where: { email: user.email!.trim().toLowerCase() },
      select: { id: true, name: true, role: true },
    });
    if (!dbUser || (dbUser.role === user.role && dbUser.name === user.name)) return null;
    return { ...user, id: dbUser.id, name: dbUser.name, role: dbUser.role };
  } catch {
    return null;
  }
}

export async function proxy(request: NextRequest) {
  let session = request.cookies.get(SESSION_COOKIE)?.value;
  let user = readSession(session);

  if (!session || !user) {
    return NextResponse.next();
  }

  const fresh = await refreshSession(user);
  if (fresh) {
    user = fresh;
    session = JSON.stringify(fresh);
    // Let the page and API routes handling this request see the new role too.
    request.cookies.set(SESSION_COOKIE, session);
  }

  const { pathname } = request.nextUrl;
  const blockedForRole = !pathname.startsWith('/api/') && !isPageAllowed(user.role, pathname);
  const response = pathname === '/login' || blockedForRole
    ? NextResponse.redirect(new URL('/', request.url))
    : NextResponse.next({ request: { headers: request.headers } });

  // Sliding expiry: every visit pushes the expiry another 400 days out.
  response.cookies.set({ name: SESSION_COOKIE, value: session, ...sessionCookieOptions });

  return response;
}

export const config = {
  matcher: ['/((?!api/logout|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico)$).*)'],
};
