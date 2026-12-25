import { useEffect, useState } from 'react'
import type { MatchInfo } from '../lib/matcher'
import { regexClient, type RegexClient, type RegexDone, type RegexRequest } from '../lib/regexClient'

export type RegexRunState =
  | { status: 'idle' }
  | { status: 'running' }
  // The run went past the time limit.
  | { status: 'stopped' }
  | { status: 'unavailable'; reason: string; retry: () => void }
  // `request` is what the matches belong to: for a moment after an edit that
  // is still the previous one.
  | { status: 'done'; request: RegexRequest; matches: MatchInfo[]; error: string; ms: number }

// How long an outdated result may stay on screen.
const PATIENCE_MS = 300

// `request` must keep its identity between renders until something changes;
// null means there is nothing to run.
export function useRegexRun(request: RegexRequest | null, client: RegexClient = regexClient): RegexRunState {
  const [failure, setFailure] = useState('')
  const [last, setLast] = useState<{ request: RegexRequest; end: RegexDone | 'stopped' } | null>(null)
  const [overdue, setOverdue] = useState(false)
  const pending = request !== null && last?.request !== request

  useEffect(() => {
    if (!request || failure) return
    let live = true
    client.run(request).then(
      (end) => {
        if (live && end !== 'replaced') setLast({ request, end })
      },
      (e: unknown) => {
        if (live) setFailure(e instanceof Error ? e.message : String(e))
      },
    )
    return () => {
      live = false
    }
  }, [client, request, failure])

  // Counted from the first unanswered edit, so typing on can't keep old
  // highlights in the wrong place.
  useEffect(() => {
    if (!pending) return
    const patience = setTimeout(() => setOverdue(true), PATIENCE_MS)
    return () => {
      clearTimeout(patience)
      setOverdue(false)
    }
  }, [pending])

  if (!request) return { status: 'idle' }
  if (failure) return { status: 'unavailable', reason: failure, retry: () => setFailure('') }
  if (!last || (pending && (overdue || last.end === 'stopped'))) return { status: 'running' }
  if (last.end === 'stopped') return { status: 'stopped' }
  const { matches, error, ms } = last.end
  return { status: 'done', request: last.request, matches, error, ms }
}
