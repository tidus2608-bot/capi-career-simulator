function isValidReturn(path: string | null): path is string {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return false

  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i)
    if (code < 32 || code === 127) return false
  }

  return true
}

/**
 * A cross-site page could otherwise sign an admin out with a hidden form.
 * Browsers send Origin on POST, so a mismatch means another site sent it.
 */
function isCrossSite(request: Request): boolean {
  const origin = request.headers.get('Origin')
  if (!origin) return false
  return origin !== new URL(request.url).origin
}

/** Logout is POST only, so a plain link or image tag cannot sign anyone out. */
export async function onRequestPost({ request }: { request: Request }): Promise<Response> {
  if (isCrossSite(request)) {
    return new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'no-store' } })
  }

  const requestedReturn = new URL(request.url).searchParams.get('returnTo')
  const returnTo = isValidReturn(requestedReturn) ? requestedReturn : '/admin.html'

  return new Response(null, {
    status: 302,
    headers: {
      Location: `/?logout=1&returnTo=${encodeURIComponent(returnTo)}`,
      'Set-Cookie': 'admin_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
      'Cache-Control': 'no-store',
    },
  })
}

export async function onRequestGet(): Promise<Response> {
  return new Response('Method Not Allowed', {
    status: 405,
    headers: { Allow: 'POST', 'Cache-Control': 'no-store' },
  })
}
