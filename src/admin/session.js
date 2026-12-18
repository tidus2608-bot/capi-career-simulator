/**
 * Admin sign-in bridge for admin.html.
 *
 * The admin Functions under /api/* trust only the signed `admin_session`
 * cookie. That cookie is issued by POST /api/auth/session in exchange for a
 * Supabase access token whose email is in `public.admins` (or the bootstrap
 * allowlist while that table is empty).
 */

/** Path the admin page is served from; used as the OAuth return address. */
export const ADMIN_PATH = '/admin.html'

/**
 * Works out whether the current visitor can use the admin page.
 *
 * Returns one of:
 *   { state: 'admin', email }      admin cookie is valid (or was just issued)
 *   { state: 'forbidden', email }  signed in with Google, but not an admin
 *   { state: 'signed-out' }        no usable Supabase session
 *   { state: 'error', message }    the status check or bridge failed
 */
export async function resolveAdminSession({ supabase, fetchImpl = fetch }) {
  try {
    const statusRes = await fetchImpl('/api/auth/status', { credentials: 'same-origin' })
    if (statusRes.ok) {
      const status = await statusRes.json()
      if (status?.authenticated && status.role === 'admin') {
        return { state: 'admin', email: status.email ?? null }
      }
    }

    const { data } = await supabase.auth.getSession()
    const session = data?.session
    const token = session?.access_token
    if (!token) return { state: 'signed-out' }

    const bridgeRes = await fetchImpl('/api/auth/session', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Authorization: `Bearer ${token}` },
    })

    if (bridgeRes.ok) {
      const body = await bridgeRes.json()
      return { state: 'admin', email: body?.email ?? session.user?.email ?? null }
    }
    if (bridgeRes.status === 403) {
      return { state: 'forbidden', email: session.user?.email ?? null }
    }
    return { state: 'signed-out' }
  } catch (err) {
    return { state: 'error', message: err instanceof Error ? err.message : String(err) }
  }
}

/** Starts Google sign-in and comes back to the admin page. */
export async function startAdminSignIn({ supabase, origin = window.location.origin }) {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: origin + ADMIN_PATH },
  })
  if (error) throw error
}

/**
 * Signs out of both the Supabase session and the admin cookie.
 * /api/auth/logout answers with a redirect; `redirect: 'manual'` keeps us on
 * the admin page while the browser still applies its cookie-clearing header.
 */
export async function signOutAdmin({ supabase, fetchImpl = fetch }) {
  try {
    await supabase.auth.signOut()
  } finally {
    await fetchImpl(`/api/auth/logout?returnTo=${encodeURIComponent(ADMIN_PATH)}`, {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'manual',
    })
  }
}
