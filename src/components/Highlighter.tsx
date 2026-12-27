import { useMemo } from 'react'

export interface Span {
  start: number
  end: number
  className: string
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

// Whether `i` lies between the two halves of a surrogate pair. An element
// there would draw each half as a � of its own.
function splitsPair(text: string, i: number): boolean {
  return /^[\ud800-\udbff][\udc00-\udfff]$/.test(text.slice(Math.max(i - 1, 0), i + 1))
}

function buildHtml(text: string, spans: Span[]): string {
  const MAX = 200000
  const n = splitsPair(text, MAX) ? MAX - 1 : Math.min(text.length, MAX)
  let color: (string | null)[] = new Array(n).fill(null)
  let len: number[] = new Array(n).fill(Infinity)
  // Empty spans color no character; they become an empty element in between.
  const marks = new Map<number, string>()
  for (const s of spans) {
    const from = splitsPair(text, s.start) ? s.start - 1 : s.start
    if (s.start === s.end) {
      marks.set(from, `<span class="${s.className}"></span>`)
      continue
    }
    const to = splitsPair(text, s.end) ? s.end + 1 : s.end
    const start = Math.max(0, Math.min(from, n))
    const end = Math.max(start, Math.min(to, n))
    for (let p = start; p < end; p++) {
      if (end - start <= len[p]) {
        len[p] = end - start
        color[p] = s.className
      }
    }
  }

  let html = marks.get(0) ?? ''
  let i = 0
  while (i < n) {
    const c = color[i]
    let j = i + 1
    while (j < n && color[j] === c && !marks.has(j)) j++
    const chunk = escapeHtml(text.slice(i, j))
    html += c === null ? chunk : `<span class="${c}">${chunk}</span>`
    html += marks.get(j) ?? ''
    i = j
  }
  if (text.length > n) html += escapeHtml(text.slice(n))
  // A mark on an empty last line needs something after it to give it a line.
  else if (marks.has(n) && (n === 0 || text[n - 1] === '\n')) html += '\n'
  return html
}

export function Highlighter(props: {
  text: string
  spans: Span[]
  className?: string
  ref?: React.Ref<HTMLDivElement>
}) {
  const { text, spans, className, ref: elRef } = props
  const html = useMemo(
    () => buildHtml(text, spans),
    [text, spans],
  )
  return (
    <div
      ref={elRef}
      className={className}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
