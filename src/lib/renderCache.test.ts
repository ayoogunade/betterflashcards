import { describe, expect, it } from 'vitest'
import { renderMath } from './render'

describe('renderMath cache', () => {
  it('returns the same output for repeated input, and stays correct past the cache limit', () => {
    const first = renderMath('area $x^2$')
    expect(first).toContain('katex')
    expect(renderMath('area $x^2$')).toBe(first)
    for (let i = 0; i < 2100; i++) expect(renderMath(`$${i}$`)).toContain(String(i))
    expect(renderMath('area $x^2$')).toBe(first)
    expect(renderMath('no math here')).toBe('no math here')
  })
})
