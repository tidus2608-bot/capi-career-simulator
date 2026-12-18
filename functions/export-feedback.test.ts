import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSession } from './_auth.js'
import { onRequestGet as exportFeedback } from './api/export-feedback.js'

const env = {
  SESSION_SECRET: 'a-very-long-test-secret-32+chars',
  ALLOWED_EMAIL: 'admin@example.com',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'sr-key-test',
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('GET /api/export-feedback', () => {
  it('neutralizes spreadsheet formulas in every answer column and is not cached', async () => {
    const token = await createSession('admin@example.com', env.SESSION_SECRET)
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ email: 'admin@example.com' }]), {
          status: 200,
          headers: { 'Content-Range': '0-0/1' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ email: 'admin@example.com' }]), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: 'fb-1',
              created_at: '2026-12-18T00:00:00.000Z',
              run_id: null,
              user_id: null,
              consent_given: true,
              answers: {
                q1: '=HYPERLINK("https://attacker.test","x")',
                q2: 5,
                q8: '+cmd',
                q11: '@SUM(1)',
              },
            },
          ]),
          { status: 200 },
        ),
      )

    const response = await exportFeedback({
      request: new Request('https://site.test/api/export-feedback', {
        headers: { Cookie: `admin_session=${token}` },
      }),
      env,
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const csv = await response.text()
    expect(csv).toContain('"\'=HYPERLINK(""https://attacker.test"",""x"")"')
    expect(csv).toContain("'+cmd")
    expect(csv).toContain("'@SUM(1)")
    expect(csv).toContain(',5,')
  })
})
