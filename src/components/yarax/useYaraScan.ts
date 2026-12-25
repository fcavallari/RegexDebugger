import { useEffect, useRef, useState } from 'react'
import type { Diag, EngineResult, YaraOptions } from '../../lib/yarax/engine'
import { yaraClient, type FinishedScan, type YaraClient } from '../../lib/yarax/client'

export type ScanState =
  | { status: 'loading' }
  | { status: 'unavailable'; reason: string; retry: () => void }
  | { status: 'scanning' }
  // The scan ran past the time limit.
  | { status: 'stopped'; limitMs: number; warnings: Diag[] }
  // `fresh` is false while the shown result is still the one for an
  // earlier pattern or options (until the scan after an edit finishes).
  | { status: 'ready'; result: EngineResult; ms: number; fresh: boolean }

const DEBOUNCE_MS = 150
// How long a scan may run before the previous result makes way for a
// "Scanning…" note.
const PATIENCE_MS = 300

export function useYaraScan(
  pattern: string,
  opts: YaraOptions,
  input: string,
  client: YaraClient = yaraClient,
): ScanState {
  const [failure, setFailure] = useState('')
  const [scan, setScan] = useState<FinishedScan | 'scanning' | null>(() => client.recall(pattern, opts, input))
  const started = useRef(false)

  useEffect(() => {
    if (failure) return
    const first = !started.current
    started.current = true
    let live = true
    let patience: ReturnType<typeof setTimeout> | undefined
    const run = () => {
      const known = client.recall(pattern, opts, input)
      if (known) {
        setScan(known)
        return
      }
      const onStart = () => {
        if (live) patience = setTimeout(() => setScan('scanning'), PATIENCE_MS)
      }
      client.scan(pattern, opts, input, onStart).then(
        (done) => {
          clearTimeout(patience)
          if (live && done) setScan(done)
        },
        (e: unknown) => {
          clearTimeout(patience)
          if (live) setFailure(e instanceof Error ? e.message : String(e))
        },
      )
    }
    const debounce = first ? undefined : setTimeout(run, DEBOUNCE_MS)
    if (first) run()
    return () => {
      live = false
      clearTimeout(debounce)
      clearTimeout(patience)
    }
  }, [client, pattern, opts, input, failure])

  if (failure) return { status: 'unavailable', reason: failure, retry: () => setFailure('') }
  if (!scan) return { status: 'loading' }
  if (scan === 'scanning') return { status: 'scanning' }
  if (scan.outcome.type === 'stopped') {
    // An edit may have made it fast enough, so don't keep calling it too slow.
    if (scan.pattern !== pattern || scan.opts !== opts || scan.input !== input) return { status: 'scanning' }
    return { status: 'stopped', limitMs: scan.outcome.limitMs, warnings: scan.outcome.warnings }
  }
  return {
    status: 'ready',
    result: scan.outcome.result,
    ms: scan.outcome.ms,
    fresh: scan.pattern === pattern && scan.opts === opts,
  }
}
