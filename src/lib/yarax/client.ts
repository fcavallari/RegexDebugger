// Runs Yara-X in a worker, so a slow scan can't freeze the page. The engine's
// own setTimeoutMs has no effect in WebAssembly, so a scan is stopped by
// terminating the worker, and the next one loads the engine again.

import { createRunner, type WorkerPort as Port, type WorkerReply as Reply } from '../workerRunner'
import type { Diag, EngineResult, YaraOptions } from './engine'

export const SCAN_LIMIT_MS = 2000

export interface ScanRequest {
  pattern: string
  opts: YaraOptions
  input: string
}

interface ScanDone {
  type: 'done'
  result: EngineResult
  ms: number
}

// Sent before the scan starts, so the warnings survive a stopped scan.
interface Compiled {
  type: 'compiled'
  warnings: Diag[]
}

export type WorkerReply = Reply<ScanDone, Compiled>
export type WorkerPort = Port<ScanRequest, WorkerReply>

export type ScanOutcome = ScanDone | { type: 'stopped'; limitMs: number; warnings: Diag[] }

export interface FinishedScan extends ScanRequest {
  outcome: ScanOutcome
}

export interface YaraClient {
  // Resolves to null when a newer scan replaced this one, and rejects when
  // the engine can't be loaded. `onStart` runs once the engine is loaded and
  // the scan begins.
  scan(pattern: string, opts: YaraOptions, input: string, onStart?: () => void): Promise<FinishedScan | null>
  // The last finished scan, if it was for exactly these arguments.
  recall(pattern: string, opts: YaraOptions, input: string): FinishedScan | null
}

export function createYaraClient(spawn: () => WorkerPort, limitMs = SCAN_LIMIT_MS): YaraClient {
  const runner = createRunner<ScanRequest, ScanDone, Compiled>(spawn, limitMs)
  let last: FinishedScan | null = null

  return {
    scan: async (pattern, opts, input, onStart) => {
      let warnings: Diag[] = []
      const onNote = (note: Compiled) => {
        warnings = note.warnings
      }
      const end = await runner.run({ pattern, opts, input }, { onStart, onNote })
      if (end === 'replaced') return null
      last = { pattern, opts, input, outcome: end === 'stopped' ? { type: 'stopped', limitMs, warnings } : end }
      return last
    },
    recall: (pattern, opts, input) =>
      last && last.pattern === pattern && last.opts === opts && last.input === input ? last : null,
  }
}

export const yaraClient = createYaraClient(
  () => new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' }),
)
