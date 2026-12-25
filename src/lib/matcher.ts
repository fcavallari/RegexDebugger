export interface GroupHit {
  value: string | null
  offset: number
}

export interface MatchInfo {
  index: number
  text: string
  groups: GroupHit[]
}

type IterMatch = RegExpExecArray & {
  indices: (readonly (readonly [number, number] | undefined)[])
}

// The most matches either flavor reports.
export const MAX_MATCHES = 10_000

export function matchBadge(count: number, ms: number): string {
  return `${count}${count >= MAX_MATCHES ? '+' : ''} in ${ms.toFixed(2)} ms`
}

// Why the pattern doesn't compile, or '' if it does.
export function syntaxError(pattern: string, flags: string): string {
  try {
    new RegExp(pattern, flags)
    return ''
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return `Invalid regular expression: /${pattern}/${flags}\n${msg}`
  }
}

export function runRegex(
  pattern: string,
  flags: string,
  text: string,
  groupCount: number,
): MatchInfo[] {
  if (!pattern) return []
  const invalid = syntaxError(pattern, flags)
  if (invalid) throw new Error(invalid)

  let iterFlags = flags
  if (!iterFlags.includes('g')) iterFlags += 'g'
  if (groupCount > 0 && !iterFlags.includes('d')) iterFlags += 'd'

  const iterator = text.matchAll(new RegExp(pattern, iterFlags)) as Iterator<IterMatch>
  const limit = flags.includes('g') ? MAX_MATCHES : 1
  const collected: IterMatch[] = []
  while (collected.length < limit) {
    const m = iterator.next()
    if (m.done) break
    collected.push(m.value)
  }

  return collected.map((it) => {
    const groups: GroupHit[] = []
    const upper = Math.min(it.length, groupCount + 1)
    for (let gi = 1; gi < upper; gi++) {
      const pos = it.indices?.[gi]
      groups.push({ value: it[gi] ?? null, offset: pos ? pos[0] : -1 })
    }
    return { index: it.index, text: it[0], groups }
  })
}
