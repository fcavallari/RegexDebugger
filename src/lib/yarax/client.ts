// Runs Yara-X in a worker, so a slow scan can't freeze the page. The engine
// can't be interrupted (its own setTimeoutMs has no effect in WebAssembly),
// so the only way to stop a scan is to terminate the worker and load the
// engine again in a new one.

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

export type WorkerReply =
  | { type: 'ready' }
  | { type: 'failed'; reason: string }
  // Sent before the scan starts, so the warnings survive a stopped scan.
  | { type: 'compiled'; warnings: Diag[] }
  | ScanDone

export type ScanOutcome = ScanDone | { type: 'stopped'; limitMs: number; warnings: Diag[] }

export interface FinishedScan extends ScanRequest {
  outcome: ScanOutcome
}

export interface WorkerPort {
  onmessage: ((e: MessageEvent<WorkerReply>) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
  postMessage(request: ScanRequest): void
  terminate(): void
}

export interface YaraClient {
  // Resolves to null when a newer scan replaced this one, and rejects when
  // the engine can't be loaded. `onStart` runs once the engine is loaded and
  // the scan begins.
  scan(pattern: string, opts: YaraOptions, input: string, onStart?: () => void): Promise<FinishedScan | null>
  // The last finished scan, if it was for exactly these arguments.
  recall(pattern: string, opts: YaraOptions, input: string): FinishedScan | null
}

interface Job {
  request: ScanRequest
  onStart?: () => void
  resolve: (scan: FinishedScan | null) => void
  reject: (e: Error) => void
}

export function createYaraClient(spawn: () => WorkerPort, limitMs = SCAN_LIMIT_MS): YaraClient {
  let worker: WorkerPort | null = null
  let ready = false
  let job: Job | null = null
  let last: FinishedScan | null = null
  // The compiler's warnings for the running scan.
  let warnings: Diag[] = []
  // Set while the worker is scanning.
  let limit: ReturnType<typeof setTimeout> | undefined

  const takeJob = () => {
    const taken = job
    job = null
    clearTimeout(limit)
    limit = undefined
    return taken
  }

  const dropWorker = () => {
    if (worker) {
      worker.onmessage = null
      worker.onerror = null
      worker.terminate()
    }
    worker = null
    ready = false
  }

  const finish = (outcome: ScanOutcome) => {
    const done = takeJob()
    if (!done) return
    last = { ...done.request, outcome }
    done.resolve(last)
  }

  const fail = (reason: string) => {
    dropWorker()
    takeJob()?.reject(new Error(reason))
  }

  const start = () => {
    if (!worker || !ready || !job) return
    warnings = []
    limit = setTimeout(() => {
      dropWorker()
      finish({ type: 'stopped', limitMs, warnings })
    }, limitMs)
    worker.postMessage(job.request)
    job.onStart?.()
  }

  const ensureWorker = () => {
    if (worker) return
    worker = spawn()
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        ready = true
        start()
      } else if (data.type === 'failed') fail(data.reason)
      else if (data.type === 'compiled') warnings = data.warnings
      else finish(data)
    }
    worker.onerror = (e) => fail(e.message || 'the engine worker failed')
  }

  return {
    scan: (pattern, opts, input, onStart) =>
      new Promise((resolve, reject) => {
        if (limit !== undefined) dropWorker()
        takeJob()?.resolve(null)
        ensureWorker()
        job = { request: { pattern, opts, input }, onStart, resolve, reject }
        start()
      }),
    recall: (pattern, opts, input) =>
      last && last.pattern === pattern && last.opts === opts && last.input === input ? last : null,
  }
}

export const yaraClient = createYaraClient(
  () => new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' }),
)
