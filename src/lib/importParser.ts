import { hasCloze } from './cloze'

export type TermSeparator = 'tilde' | 'tab' | 'comma' | 'custom'
export type RowSeparator = 'star' | 'newline' | 'semicolon' | 'custom'

const TERM_SEPS: Record<Exclude<TermSeparator, 'custom'>, string> = { tilde: '~', tab: '\t', comma: ',' }
const ROW_SEPS: Record<Exclude<RowSeparator, 'custom'>, string> = { star: '*', newline: '\n', semicolon: ';' }

export interface ImportOptions {
  termSep: TermSeparator
  rowSep: RowSeparator
  customTermSep?: string
  customRowSep?: string
}

export interface ParsedCard {
  type: 'basic' | 'cloze'
  front: string
  back: string
}

/** Turns `\n`, `\t` typed literally in a custom separator box into the real characters. */
function unescape(sep: string): string {
  return sep.replace(/\\n/g, '\n').replace(/\\t/g, '\t')
}

function resolve(opts: ImportOptions): { term: string; row: string } {
  const term = opts.termSep === 'custom' ? unescape(opts.customTermSep ?? '') : TERM_SEPS[opts.termSep]
  const row = opts.rowSep === 'custom' ? unescape(opts.customRowSep ?? '') : ROW_SEPS[opts.rowSep]
  return { term, row }
}

/**
 * Parse pasted text into cards. A row containing `{{...}}` becomes a cloze card (the whole row
 * before the term separator is the cloze text; anything after it is extra info). Rows with no
 * term separator become basic cards with an empty back, so nothing pasted is silently dropped.
 */
export function parseImport(text: string, opts: ImportOptions): ParsedCard[] {
  const { term, row } = resolve(opts)
  if (!row) return []
  // With ~ and *, a backslash keeps the character literal (\~ and \*), so text written by
  // deckToText reads back the same even when a card contains those characters.
  const escapes = opts.termSep === 'tilde' || opts.rowSep === 'star'
  const hide = (s: string) => (escapes ? s.replace(/\\([~*])/g, (_m, c: string) => (c === '~' ? '\u0001' : '\u0002')) : s)
  const show = (s: string) => (escapes ? s.replace(/\u0001/g, '~').replace(/\u0002/g, '*') : s)
  const rows = hide(text.replace(/\r\n?/g, '\n')).split(row)
  const cards: ParsedCard[] = []
  for (const raw of rows) {
    if (!raw.trim()) continue
    const idx = term ? raw.indexOf(term) : -1
    const front = show((idx >= 0 ? raw.slice(0, idx) : raw).trim())
    const back = show((idx >= 0 ? raw.slice(idx + term.length) : '').trim())
    if (!front && !back) continue
    cards.push({ type: hasCloze(front) ? 'cloze' : 'basic', front, back })
  }
  return cards
}

/** Escape plain text for storage as editor HTML, keeping line breaks. */
export function textToHtml(text: string): string {
  const esc = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<p>${esc.replace(/\n/g, '<br>')}</p>`
}

/** One field as plain-text lines. Images become "[image]" so an image-only side isn't blank. */
function fieldLines(html: string): string[] {
  return html
    .replace(/<img[^>]*>/gi, ' [image] ')
    .replace(/<br\s*\/?>|<\/(p|li|div|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .split('\n')
    .map((l) => l.replace(/[\t ]+/g, ' ').trim())
    .filter(Boolean)
}

/** One field as plain text for export: line breaks become " / " so each card stays on one row. */
const fieldText = (html: string) => fieldLines(html).join(' / ')

/**
 * Tab-separated term/definition rows that Anki ("Import File") and Quizlet ("Import", tab +
 * new line) both read. Fill-in-the-blank cards become "____" on the front and the answers on the back.
 */
export function exportTsv(cards: { type: 'basic' | 'cloze'; front: string; back: string }[]): string {
  return cards
    .map((c) => {
      if (c.type === 'basic') return `${fieldText(c.front)}\t${fieldText(c.back)}`
      const answers = [...c.front.matchAll(/\{\{(?:c\d+::)?([\s\S]*?)\}\}/g)].map((m) => fieldText(m[1]))
      const front = fieldText(c.front.replace(/\{\{(?:c\d+::)?[\s\S]*?\}\}/g, '____'))
      return `${front}\t${[answers.join(', '), fieldText(c.back)].filter(Boolean).join(' / ')}`
    })
    .filter((row) => row.replace(/\t/g, '').trim())
    .join('\n')
}

// ---- Deck as editable text (term ~ definition *) ----

type CardLike = { type: 'basic' | 'cloze'; front: string; back: string }
const TILDE_STAR: ImportOptions = { termSep: 'tilde', rowSep: 'star' }
const escapeSeps = (s: string) => s.replace(/[~*]/g, (c) => `\\${c}`)

/** One card as a `term ~ definition` row, in plain text (line breaks kept). */
export function cardToRow(c: CardLike): string {
  return `${escapeSeps(fieldLines(c.front).join('\n'))} ~ ${escapeSeps(fieldLines(c.back).join('\n'))}`
}

/** The whole deck as the text it could have been imported from: `term ~ definition` rows ending in `*`. */
export function deckToText(cards: CardLike[]): string {
  return cards.map((c) => `${cardToRow(c)} *`).join('\n')
}

export type TextEditStep = { old?: number; row?: ParsedCard }

/**
 * Lines up a deck's cards with edited `~ / *` text. Rows whose text is unchanged keep their card
 * untouched (formatting and progress included); an edited row inside a stretch of changes updates
 * the card at the same place; extra rows are new cards and missing ones are removed.
 * `steps` is the new order: `old` alone = keep, `old` + `row` = edit, `row` alone = add.
 */
export function planDeckText(cards: CardLike[], text: string): { steps: TextEditStep[]; removed: number[]; changed: number; added: number } {
  const key = (p?: ParsedCard) => (p ? `${p.front}\u0000${p.back}` : '')
  const oldRows = cards.map((c) => parseImport(cardToRow(c), TILDE_STAR)[0])
  const oldKeys = oldRows.map(key)
  const rows = parseImport(text, TILDE_STAR)
  const newKeys = rows.map((r) => key(r))
  const n = oldKeys.length
  const m = newKeys.length
  // Longest common subsequence of unchanged rows; these anchor the alignment.
  const w = m + 1
  const lcs = new Int32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i * w + j] = oldKeys[i] === newKeys[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1])
  const steps: TextEditStep[] = []
  const removed: number[] = []
  let changed = 0
  let added = 0
  let gapOld: number[] = []
  let gapNew: number[] = []
  const flush = () => {
    gapNew.forEach((j, k) => {
      if (k < gapOld.length) (steps.push({ old: gapOld[k], row: rows[j] }), changed++)
      else (steps.push({ row: rows[j] }), added++)
    })
    removed.push(...gapOld.slice(gapNew.length))
    gapOld = []
    gapNew = []
  }
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && oldKeys[i] === newKeys[j]) {
      flush()
      steps.push({ old: i++ })
      j++
    } else if (j < m && (i >= n || lcs[i * w + j + 1] >= lcs[(i + 1) * w + j])) gapNew.push(j++)
    else gapOld.push(i++)
  }
  flush()
  // A card that moved looks removed + added; if the term still matches, keep the card. A row that
  // only moved keeps its card untouched, so rewriting it from plain text can't drop its formatting.
  for (const step of steps) {
    if (step.old !== undefined || !step.row) continue
    const same = removed.findIndex((k) => oldKeys[k] === key(step.row))
    const at = same >= 0 ? same : removed.findIndex((k) => oldRows[k]?.front === step.row!.front)
    if (at < 0) continue
    step.old = removed.splice(at, 1)[0]
    added--
    if (same >= 0) step.row = undefined
    else changed++
  }
  return { steps, removed, changed, added }
}
