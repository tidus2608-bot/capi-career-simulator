import { describe, expect, it, vi } from 'vitest'
import { ADMIN_PATH, resolveAdminSession, signOutAdmin, startAdminSignIn } from './session.js'

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

function supabaseWith(session) {
  return {
    auth: {
      getSession: vi.fn(async () => ({ data: { session } })),
      signInWithOAuth: vi.fn(async () => ({ error: null })),
      signOut: vi.fn(async () => ({ error: null })),
    },
  }
}

describe('resolveAdminSession', () => {
  it('uses an existing admin cookie without calling Supabase', async () => {
    const supabase = supabaseWith(null)
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ authenticated: true, role: 'admin', email: 'a@example.com' }),
    )

    await expect(resolveAdminSession({ supabase, fetchImpl })).resolves.toEqual({
      state: 'admin',
      email: 'a@example.com',
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(supabase.auth.getSession).not.toHaveBeenCalled()
  })

  it('reports signed-out when there is no cookie and no Supabase session', async () => {
    const supabase = supabaseWith(null)
    const fetchImpl = vi.fn(async () => jsonResponse({ authenticated: false, role: null }))

    await expect(resolveAdminSession({ supabase, fetchImpl })).resolves.toEqual({
      state: 'signed-out',
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('bridges a Supabase session to an admin cookie', async () => {
    const supabase = supabaseWith({ access_token: 'tok', user: { email: 'a@example.com' } })
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ authenticated: false, role: null }))
      .mockResolvedValueOnce(
        jsonResponse({ authenticated: true, role: 'admin', email: 'a@example.com' }),
      )

    await expect(resolveAdminSession({ supabase, fetchImpl })).resolves.toEqual({
      state: 'admin',
      email: 'a@example.com',
    })
    expect(fetchImpl).toHaveBeenLastCalledWith(
      '/api/auth/session',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer tok' },
      }),
    )
  })

  it('reports forbidden when the Google account is not an admin', async () => {
    const supabase = supabaseWith({ access_token: 'tok', user: { email: 'b@example.com' } })
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ authenticated: false, role: null }))
      .mockResolvedValueOnce(jsonResponse({ authenticated: false }, 403))

    await expect(resolveAdminSession({ supabase, fetchImpl })).resolves.toEqual({
      state: 'forbidden',
      email: 'b@example.com',
    })
  })

  it('reports an error when the network fails', async () => {
    const supabase = supabaseWith(null)
    const fetchImpl = vi.fn(async () => {
      throw new Error('offline')
    })

    await expect(resolveAdminSession({ supabase, fetchImpl })).resolves.toEqual({
      state: 'error',
      message: 'offline',
    })
  })
})

describe('startAdminSignIn', () => {
  it('returns to the admin page after Google sign-in', async () => {
    const supabase = supabaseWith(null)
    await startAdminSignIn({ supabase, origin: 'https://capi.example' })
    expect(supabase.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'https://capi.example' + ADMIN_PATH },
    })
  })
})

describe('signOutAdmin', () => {
  it('signs out of Supabase and clears the admin cookie', async () => {
    const supabase = supabaseWith(null)
    const fetchImpl = vi.fn(async () => jsonResponse({}))
    await signOutAdmin({ supabase, fetchImpl })
    expect(supabase.auth.signOut).toHaveBeenCalled()
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/auth/logout?returnTo=%2Fadmin.html',
      expect.objectContaining({ method: 'POST', redirect: 'manual' }),
    )
  })
})
