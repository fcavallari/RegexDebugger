// The highlights of the matches in the test string, for both flavors.

interface Range {
  start: number
  end: number
}

interface MatchRange extends Range {
  // null for a group that didn't take part in the match.
  groups?: (Range | null)[]
}

// The highlighter draws neighbors with the same class as one block, so every
// other match in a run of touching ones is shaded (`hl-alt`).
export function matchSpans(matches: MatchRange[]): (Range & { className: string })[] {
  const spans: (Range & { className: string })[] = []
  let alt = false
  let lastEnd = -1
  for (const { start, end, groups = [] } of matches) {
    if (start === end) {
      spans.push({ start, end, className: 'hl-empty' })
      continue
    }
    alt = start <= lastEnd && !alt
    lastEnd = end
    const shade = alt ? ' hl-alt' : ''
    spans.push({ start, end, className: `hl-match${shade}` })
    groups.forEach((g, i) => {
      if (g && g.start < g.end) spans.push({ ...g, className: `hl-g${i % 8}${shade}` })
    })
  }
  return spans
}
