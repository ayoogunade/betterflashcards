import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from './keepalive'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('keepalive cron', () => {
  it('fails without Supabase settings and makes no request', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const res = await GET()
    expect(res.status).toBe(500)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('queries one row with the anon key and reports the result', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon')
    const fetch = vi.fn(async () => new Response('[]', { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    const ok = await GET()
    expect(fetch).toHaveBeenCalledWith('https://example.supabase.co/rest/v1/bf_rows?select=id&limit=1', { headers: { apikey: 'anon' } })
    expect([ok.status, await ok.text()]).toEqual([200, 'supabase 200'])

    fetch.mockResolvedValueOnce(new Response('', { status: 503 }))
    const down = await GET()
    expect([down.status, await down.text()]).toEqual([502, 'supabase 503'])
  })
})
