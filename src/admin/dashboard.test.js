import { beforeEach, describe, expect, it, vi } from 'vitest'
import { missionLabel, roleLabel, startAdminPage, topFinal } from './dashboard.js'
import adminHtml from '../../admin.html?raw'

function loadAdminMarkup() {
  const parsed = new DOMParser().parseFromString(adminHtml, 'text/html')
  // Keep the markup only; the module script is what we are testing.
  parsed.querySelectorAll('script').forEach((s) => s.remove())
  document.body.innerHTML = parsed.body.innerHTML
}

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

const supabase = {
  auth: {
    getSession: vi.fn(async () => ({ data: { session: null } })),
    signInWithOAuth: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => ({ error: null })),
  },
}

const resultsPayload = {
  ok: true,
  stats: { total: 2, distinct_roles: 2, avg_confidence_factor: null },
  roleDist: [
    { key: 'builder', count: 1 },
    { key: 'explorer', count: 1 },
  ],
  missionDist: [{ mission_id: 3, count: 2 }],
  profileDist: [{ profile_type: 'Hybrid', count: 2 }],
  rows: [
    {
      id: 'r1',
      created_at: '2026-10-01T03:00:00Z',
      display_name: 'Student A',
      mission_id: 3,
      primary_role: 'builder',
      secondary_role: 'explorer',
      profile_type: 'Hybrid',
      scores: { final: { builder: 31.26, explorer: 29 } },
    },
    {
      id: 'r2',
      created_at: '2026-10-02T03:00:00Z',
      display_name: '<img src=x onerror=alert(1)>',
      mission_id: 3,
      primary_role: 'explorer',
      secondary_role: 'builder',
      profile_type: 'Hybrid',
      scores: { final: { explorer: 40 } },
    },
  ],
}

function routeFetch(routes) {
  return vi.fn(async (url) => {
    const path = String(url).split('?')[0]
    const route = routes[path]
    if (!route) throw new Error(`Unexpected fetch ${url}`)
    return typeof route === 'function' ? route(url) : route
  })
}

describe('admin dashboard helpers', () => {
  it('labels roles, missions and top scores', () => {
    expect(roleLabel('builder')).toContain('Builder')
    expect(missionLabel(3)).toBe('M3 — Ngôi nhà Thông minh')
    expect(missionLabel(9)).toBe('M9')
    expect(topFinal({ final: { builder: 31.26, explorer: 29 } })).toEqual(['builder', 31.3])
    expect(topFinal({ final: {} })).toBeNull()
  })
})

describe('startAdminPage', () => {
  beforeEach(() => {
    loadAdminMarkup()
  })

  it('shows the sign-in gate when not signed in', async () => {
    const fetchImpl = routeFetch({
      '/api/auth/status': jsonResponse({ authenticated: false, role: null }),
    })
    await startAdminPage({ supabase, fetchImpl })

    expect(document.getElementById('gate-screen')).not.toHaveClass('hidden')
    expect(document.getElementById('dashboard')).toHaveClass('hidden')
    expect(document.getElementById('btn-signin')).not.toHaveClass('hidden')
  })

  it('loads runs and admins for a signed-in admin, as text only', async () => {
    const fetchImpl = routeFetch({
      '/api/auth/status': jsonResponse({
        authenticated: true,
        role: 'admin',
        email: 'Admin@Example.com',
      }),
      '/api/results': jsonResponse(resultsPayload),
      '/api/admins': jsonResponse({
        ok: true,
        admins: [{ email: 'admin@example.com', created_at: '2026-07-16T00:00:00Z' }],
      }),
    })
    await startAdminPage({ supabase, fetchImpl })
    await vi.waitFor(() => {
      expect(document.querySelectorAll('#results-tbody tr')).toHaveLength(2)
    })

    expect(document.getElementById('gate-screen')).toHaveClass('hidden')
    expect(document.getElementById('dashboard')).not.toHaveClass('hidden')
    expect(document.getElementById('s-total')).toHaveTextContent('2')
    expect(document.getElementById('s-top-mission')).toHaveTextContent('M3')
    expect(document.getElementById('results-tbody')).toHaveTextContent('Builder 31.3')
    // Player-supplied names are rendered as text, never as markup.
    expect(document.querySelector('#results-tbody img')).toBeNull()
    await vi.waitFor(() => {
      expect(document.getElementById('admins-list')).toHaveTextContent('admin@example.com')
    })
    // The signed-in admin cannot delete themselves.
    expect(document.querySelector('#admins-list button')).toBeDisabled()
  })

  it('returns to the gate when the admin session expires', async () => {
    let statusCalls = 0
    const fetchImpl = routeFetch({
      '/api/auth/status': () => {
        statusCalls += 1
        return jsonResponse({ authenticated: true, role: 'admin', email: 'a@example.com' })
      },
      '/api/results': jsonResponse({ ok: false, error: 'Unauthorized' }, 401),
      '/api/admins': jsonResponse({ ok: false, error: 'Unauthorized' }, 401),
    })
    await startAdminPage({ supabase, fetchImpl })
    await vi.waitFor(() => {
      expect(document.getElementById('gate-screen')).not.toHaveClass('hidden')
    })
    expect(statusCalls).toBe(1)
    expect(document.getElementById('gate-note')).toHaveTextContent('session has ended')
  })

  it('checks the session before a CSV export and returns to the gate if it ended', async () => {
    let statusCalls = 0
    const fetchImpl = routeFetch({
      '/api/auth/status': () => {
        statusCalls += 1
        return statusCalls === 1
          ? jsonResponse({ authenticated: true, role: 'admin', email: 'a@example.com' })
          : jsonResponse({ authenticated: false, role: null, email: null })
      },
      '/api/results': jsonResponse(resultsPayload),
      '/api/admins': jsonResponse({ ok: true, admins: [] }),
    })
    const clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await startAdminPage({ supabase, fetchImpl })
    await vi.waitFor(() => {
      expect(document.getElementById('dashboard')).not.toHaveClass('hidden')
    })

    document.getElementById('btn-export-runs').click()
    await vi.waitFor(() => {
      expect(document.getElementById('gate-screen')).not.toHaveClass('hidden')
    })
    expect(clicks).not.toHaveBeenCalled()
    expect(document.getElementById('gate-note')).toHaveTextContent('session has ended')
    clicks.mockRestore()
  })

  it('starts the CSV export when the session is still valid', async () => {
    const fetchImpl = routeFetch({
      '/api/auth/status': jsonResponse({
        authenticated: true,
        role: 'admin',
        email: 'a@example.com',
      }),
      '/api/results': jsonResponse(resultsPayload),
      '/api/admins': jsonResponse({ ok: true, admins: [] }),
    })
    const hrefs = []
    const clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      hrefs.push(this.getAttribute('href'))
    })
    await startAdminPage({ supabase, fetchImpl })
    await vi.waitFor(() => {
      expect(document.getElementById('dashboard')).not.toHaveClass('hidden')
    })

    document.getElementById('btn-export-runs').click()
    await vi.waitFor(() => expect(hrefs).toEqual(['/api/export']))
    expect(document.getElementById('gate-screen')).toHaveClass('hidden')
    clicks.mockRestore()
  })
})
