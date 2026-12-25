// Runs one job at a time in a worker and stops it after a time limit. A regex
// or a Yara-X scan can't be interrupted from outside, so stopping one means
// terminating the worker; the next job gets a new one.

export type WorkerReply<Done extends { type: 'done' }, Note extends { type: string } = never> =
  | { type: 'ready' }
  | { type: 'failed'; reason: string }
  | Note
  | Done

export interface WorkerPort<Request, Reply> {
  onmessage: ((e: MessageEvent<Reply>) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
  postMessage(request: Request): void
  terminate(): void
}

interface JobHooks<Note> {
  // Runs once the worker is ready and the job begins.
  onStart?: () => void
  // Receives what the worker reports before it is done.
  onNote?: (note: Note) => void
}

export interface Runner<Request, Done, Note = never> {
  // Resolves to 'replaced' when a newer job took this one's place, and
  // rejects when the worker can't be loaded.
  run(request: Request, hooks?: JobHooks<Note>): Promise<Done | 'stopped' | 'replaced'>
}

interface Job<Request, Done, Note> {
  request: Request
  hooks: JobHooks<Note>
  resolve: (outcome: Done | 'stopped' | 'replaced') => void
  reject: (e: Error) => void
}

export function createRunner<Request, Done extends { type: 'done' }, Note extends { type: string } = never>(
  spawn: () => WorkerPort<Request, WorkerReply<Done, Note>>,
  limitMs: number,
): Runner<Request, Done, Note> {
  let worker: WorkerPort<Request, WorkerReply<Done, Note>> | null = null
  let ready = false
  let job: Job<Request, Done, Note> | null = null
  // Set while the worker is busy.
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

  const fail = (reason: string) => {
    dropWorker()
    takeJob()?.reject(new Error(reason))
  }

  const start = () => {
    if (!worker || !ready || !job) return
    limit = setTimeout(() => {
      dropWorker()
      takeJob()?.resolve('stopped')
    }, limitMs)
    worker.postMessage(job.request)
    job.hooks.onStart?.()
  }

  const ensureWorker = () => {
    if (worker) return
    worker = spawn()
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        ready = true
        start()
      } else if (data.type === 'failed') fail((data as { reason: string }).reason)
      else if (data.type === 'done') takeJob()?.resolve(data as Done)
      else job?.hooks.onNote?.(data as Note)
    }
    worker.onerror = (e) => fail(e.message || 'the engine worker failed')
  }

  return {
    run: (request, hooks = {}) =>
      new Promise((resolve, reject) => {
        if (limit !== undefined) dropWorker()
        takeJob()?.resolve('replaced')
        ensureWorker()
        job = { request, hooks, resolve, reject }
        start()
      }),
  }
}
