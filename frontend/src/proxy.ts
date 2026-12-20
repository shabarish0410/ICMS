import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const ADMIN_ROLES = new Set(['admin', 'super_admin']);

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = atob(padded);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isAdminOnlyPath(pathname: string): boolean {
  const normalized = pathname.endsWith('/') && pathname.length > 1
    ? pathname.slice(0, -1)
    : pathname;

  if (normalized === '/dashboard/admins' || normalized.startsWith('/dashboard/admins/')) {
    return true;
  }
  if (normalized === '/dashboard/students' || normalized.startsWith('/dashboard/students/')) {
    return true;
  }
  if (normalized === '/dashboard/forms/builder' || normalized.startsWith('/dashboard/forms/builder/')) {
    return true;
  }
  if (/^\/dashboard\/forms\/[^/]+\/responses(?:\/.*)?$/.test(normalized)) {
    return true;
  }
  return false;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get('access_token')?.value;

  if (!token || token === 'undefined' || token === 'null') {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  const payload = decodeJwtPayload(token);
  if (
    !payload ||
    payload.type !== 'access' ||
    typeof payload.exp !== 'number' ||
    payload.exp * 1000 <= Date.now()
  ) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    const response = NextResponse.redirect(loginUrl);
    response.cookies.delete('access_token');
    return response;
  }

  const role = String(payload.role || '').toLowerCase();
  if (isAdminOnlyPath(pathname) && !ADMIN_ROLES.has(role)) {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard/:path*', '/complete-profile/:path*'],
};
