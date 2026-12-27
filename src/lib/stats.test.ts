import { describe, expect, it } from 'vitest'
import { countByDay, dayKey, heatmapWeeks, streak } from './stats'

// Dates are built in local time so the tests hold in any time zone.
const at = (m: number, d: number, h = 12) => new Date(2026, m - 1, d, h)
const days = (...entries: [string, number][]) => new Map(entries)

describe('review stats', () => {
  it('keys a late-evening review to that local day, not the UTC one', () => {
    expect(dayKey(at(12, 26, 23).toISOString())).toBe('2026-12-26')
    expect(dayKey(at(1, 5, 0))).toBe('2026-01-05')
    const m = countByDay([at(12, 26, 1).toISOString(), at(12, 26, 23).toISOString(), at(12, 27, 0).toISOString()])
    expect([...m]).toEqual([['2026-12-26', 2], ['2026-12-27', 1]])
  })

  it('counts a streak back from today, or from yesterday before today is studied', () => {
    const byDay = days(['2026-12-25', 1], ['2026-12-26', 4], ['2026-12-23', 2])
    expect(streak(byDay, at(12, 26))).toBe(2)
    expect(streak(byDay, at(12, 27, 23))).toBe(2)
    expect(streak(byDay, at(12, 28))).toBe(0)
    expect(streak(new Map(), at(12, 26))).toBe(0)
  })

  it('runs a streak across a month and year boundary', () => {
    const byDay = days(['2026-12-30', 1], ['2026-12-31', 1], ['2027-01-01', 1])
    expect(streak(byDay, new Date(2027, 0, 1, 9))).toBe(3)
    expect(streak(days(['2026-02-28', 1], ['2026-03-01', 1]), at(3, 1))).toBe(2)
  })

  it('lays out whole weeks from Sunday, ending with the current week', () => {
    // Wednesday 30 December 2026.
    const cols = heatmapWeeks(days(['2026-12-20', 1], ['2026-12-29', 3], ['2026-12-30', 8]), 2, at(12, 30, 18))
    expect(cols).toHaveLength(2)
    expect(cols.every((c) => c.length === 7)).toBe(true)
    expect(cols[0][0].key).toBe('2026-12-20')
    expect(cols[1].map((c) => c.key)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
    expect(cols[1].map((c) => c.future)).toEqual([false, false, false, false, true, true, true])
    // Levels are quartiles of the busiest day; a day with any review is at least 1.
    expect(cols[0][0].level).toBe(1)
    expect(cols[1][2]).toMatchObject({ count: 3, level: 2 })
    expect(cols[1][3]).toMatchObject({ count: 8, level: 4 })
    expect(cols[1][1]).toMatchObject({ count: 0, level: 0 })
  })

  it('handles an empty history', () => {
    const cols = heatmapWeeks(new Map(), 1, at(12, 27))
    expect(cols[0].every((c) => c.count === 0 && c.level === 0)).toBe(true)
    expect(cols[0][0].key).toBe('2026-12-27')
  })
})
