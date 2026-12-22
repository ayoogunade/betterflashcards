import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { htmlToText, isBlankCard } from './db'
import { autoHint, buildItem, highlightClozeSource, isLong, renderMath } from './render'
import type { Card, CardState } from './types'

const card = (patch: Partial<Card>): Card => ({
  id: 'c1',
  deck_id: 'd1',
  sort_order: 0,
  type: 'basic',
  front: '',
  back: '',
  starred: false,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  ...patch,
})
const state = (sub_index = 0): CardState => ({
  key: `c1:${sub_index}`,
  card_id: 'c1',
  deck_id: 'd1',
  sub_index,
  status: 'new',
  streak: 0,
  know_pile: null,
  reps: 0,
  lapses: 0,
  updated_at: '2026-01-01T00:00:00.000Z',
})

describe('htmlToText', () => {
  it('turns editor HTML into one line of plain text, cloze braces removed', () => {
    expect(htmlToText('<p>Line <b>one</b></p><p>two<br>three</p>')).toBe('Line one two three')
    expect(htmlToText('<p>{{c1::Paris}} is in {{France}}</p>')).toBe('Paris is in France')
    expect(htmlToText('a&nbsp;&amp;&nbsp;b &lt;c&gt;')).toBe('a & b <c>')
  })
  it('decodes an escaped entity only once', () => {
    expect(htmlToText('<p>write &amp;lt; for &lt;</p>')).toBe('write &lt; for <')
  })
})

describe('isBlankCard', () => {
  it('is blank only with no text and no image on either side', () => {
    expect(isBlankCard({ front: '<p></p>', back: '<p>&nbsp;</p>' })).toBe(true)
    expect(isBlankCard({ front: '<p></p>', back: '<p>x</p>' })).toBe(false)
    expect(isBlankCard({ front: '<p><img src="data:image/png;base64,x"></p>', back: '' })).toBe(false)
  })
})

describe('renderMath', () => {
  it('renders $$display$$ and $inline$ math with KaTeX', () => {
    expect(renderMath('$$x^2$$')).toContain('katex-display')
    const inline = renderMath('<p>area $\\pi r^2$ here</p>')
    expect(inline).toContain('class="katex"')
    expect(inline).not.toContain('katex-display')
    expect(inline.startsWith('<p>area ')).toBe(true)
  })
  it('leaves prices and text without dollars alone', () => {
    expect(renderMath('<p>$5 and $10</p>')).toBe('<p>$5 and $10</p>')
    expect(renderMath('<p>no math</p>')).toBe('<p>no math</p>')
  })
  it('decodes HTML entities inside the formula', () => {
    expect(renderMath('$a &lt; b$')).not.toContain('&amp;lt;')
  })
})

describe('autoHint', () => {
  it('keeps first letters and caps the underscores', () => {
    expect(autoHint('Donald Trump')).toBe('D_____ T____')
    expect(autoHint('  a  ')).toBe('a')
    expect(autoHint('x'.repeat(30))).toBe('x' + '_'.repeat(12))
  })
})

describe('isLong and highlightClozeSource', () => {
  it('flags long text, lists, code and images', () => {
    expect(isLong('<p>short</p>')).toBe(false)
    expect(isLong('x'.repeat(221))).toBe(true)
    expect(isLong('<ul><li>a</li></ul>')).toBe(true)
    expect(isLong('<img src="a.png">')).toBe(true)
  })
  it('wraps each cloze answer in a highlight span', () => {
    expect(highlightClozeSource('{{c1::a}} and {{b}}')).toBe('<span class="cloze-src">a</span> and <span class="cloze-src">b</span>')
  })
})

describe('buildItem', () => {
  const basic = card({ front: '<p>CPU</p>', back: '<p>Processor</p>' })
  it('shows term or definition first by direction', () => {
    const td = buildItem(basic, state(), 'term-def')
    expect([td.promptText, td.answerText, td.promptLabel, td.answerLabel]).toEqual(['CPU', 'Processor', 'Term', 'Definition'])
    const dt = buildItem(basic, state(), 'def-term')
    expect([dt.promptText, dt.answerText, dt.promptLabel]).toEqual(['Processor', 'CPU', 'Definition'])
  })
  it('mixed direction is stable for the same card and seed', () => {
    const a = buildItem(basic, state(), 'mixed', 'round-1')
    expect(buildItem(basic, state(), 'mixed', 'round-1').promptText).toBe(a.promptText)
    const seeds = Array.from({ length: 20 }, (_, i) => buildItem(basic, state(), 'mixed', `s${i}`).promptLabel)
    expect(new Set(seeds)).toEqual(new Set(['Term', 'Definition']))
  })
  it('marks an empty side instead of showing nothing', () => {
    expect(buildItem(card({ front: '<p>CPU</p>' }), state(), 'term-def').answer).toContain('(empty)')
  })
  it('a cloze item hides only its own blank and speaks "blank" in the prompt', () => {
    const cz = card({ type: 'cloze', front: '<p>{{c1::Paris}} is in {{c2::France}}</p>', back: '<p>Europe</p>' })
    const second = buildItem(cz, state(1), 'term-def')
    expect(second.prompt).toContain('Paris')
    expect(second.prompt).not.toContain('France')
    expect(second.answer).toContain('cloze-revealed">France')
    expect(second.answer).toContain('Europe')
    expect(second.promptText).toBe('blank is in blank')
    expect(second.promptLabel).toBe('Fill the blank')
  })
})
