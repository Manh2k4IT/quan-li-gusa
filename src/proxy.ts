import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SESSION_COOKIE, sessionCookieOptions } from '@/lib/session-cookie';
import { isSalePageAllowed } from '@/lib/sale-access';

function readSession(value: string | undefined): { email?: string; role?: string } | null {
  if (!value) return null;
  try {
    const session = JSON.parse(value);
    return session?.email ? session : null;
  } catch {
    return null;
  }
}

export function proxy(request: NextRequest) {
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  const user = readSession(session);

  if (!session || !user) {
    return NextResponse.next();
  }

  const { pathname } = request.nextUrl;
  const blockedForSale = user.role === 'SALE' && !pathname.startsWith('/api/') && !isSalePageAllowed(pathname);
  const response = pathname === '/login' || blockedForSale
    ? NextResponse.redirect(new URL('/', request.url))
    : NextResponse.next();

  // Sliding expiry: every visit pushes the expiry another 400 days out.
  response.cookies.set({ name: SESSION_COOKIE, value: session, ...sessionCookieOptions });

  return response;
}

export const config = {
  matcher: ['/((?!api/logout|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico)$).*)'],
};
