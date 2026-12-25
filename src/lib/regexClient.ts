// Runs the JavaScript regex in a worker, so catastrophic backtracking such as
// `(a+)+$` can't freeze the page.

import { runRegex, type MatchInfo } from './matcher'
import { createRunner, type Runner, type WorkerReply } from './workerRunner'

export const MATCH_LIMIT_MS = 2000

export interface RegexRequest {
  pattern: string
  flags: string
  input: string
  // One per capturing group; the matcher reports that many groups.
  groupLabels: string[]
}

export interface RegexDone {
  type: 'done'
  matches: MatchInfo[]
  error: string
  ms: number
}

export type RegexReply = WorkerReply<RegexDone>
export type RegexClient = Runner<RegexRequest, RegexDone>

// The worker's side of a run.
export function answer({ pattern, flags, input, groupLabels }: RegexRequest): RegexDone {
  const t0 = performance.now()
  let matches: MatchInfo[] = []
  let error = ''
  try {
    matches = runRegex(pattern, flags, input, groupLabels.length)
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  }
  return { type: 'done', matches, error, ms: performance.now() - t0 }
}

export const regexClient: RegexClient = createRunner<RegexRequest, RegexDone>(
  () => new Worker(new URL('./matcher.worker.ts', import.meta.url), { type: 'module' }),
  MATCH_LIMIT_MS,
)
