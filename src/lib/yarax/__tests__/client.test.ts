import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createYaraClient, type WorkerPort, type WorkerReply } from '../client'
import { DEFAULT_YARA_OPTIONS as OPTS, type Diag, type EngineResult } from '../engine'

// The worker thread itself doesn't exist in node; this stands in for it.
class FakeWorker implements WorkerPort {
  onmessage: WorkerPort['onmessage'] = null
  onerror: WorkerPort['onerror'] = null
  patterns: string[] = []
  terminated = false
  postMessage(request: { pattern: string }) {
    this.patterns.push(request.pattern)
  }
  terminate() {
    this.terminated = true
  }
  reply(data: WorkerReply) {
    this.onmessage?.({ data } as MessageEvent<WorkerReply>)
  }
}

const RESULT: EngineResult = { matches: [{ offset: 0, length: 1 }], errors: [], warnings: [] }
const DONE: WorkerReply = { type: 'done', result: RESULT, ms: 3 }

let workers: FakeWorker[]
const makeClient = () =>
  createYaraClient(() => {
    const w = new FakeWorker()
    workers.push(w)
    return w
  }, 1000)

beforeEach(() => {
  vi.useFakeTimers()
  workers = []
})
afterEach(() => {
  vi.useRealTimers()
})

describe('createYaraClient', () => {
  it('holds the scan until the engine is loaded, then returns its result', async () => {
    const client = makeClient()
    const onStart = vi.fn()
    const scan = client.scan('a', OPTS, 'a', onStart)
    expect(workers[0].patterns).toEqual([])
    expect(onStart).not.toHaveBeenCalled()
    workers[0].reply({ type: 'ready' })
    expect(workers[0].patterns).toEqual(['a'])
    expect(onStart).toHaveBeenCalledTimes(1)
    workers[0].reply(DONE)
    expect(await scan).toMatchObject({ pattern: 'a', outcome: { type: 'done', result: RESULT, ms: 3 } })
  })

  it('kills a scan that runs past the limit and uses a new worker for the next one', async () => {
    const client = makeClient()
    const slow = client.scan('a.*b', OPTS, 'aaa')
    workers[0].reply({ type: 'ready' })
    vi.advanceTimersByTime(999)
    expect(workers[0].terminated).toBe(false)
    vi.advanceTimersByTime(1)
    expect(workers[0].terminated).toBe(true)
    expect(await slow).toMatchObject({ outcome: { type: 'stopped', limitMs: 1000, warnings: [] } })

    const next = client.scan('a', OPTS, 'a')
    workers[1].reply({ type: 'ready' })
    workers[1].reply(DONE)
    expect(await next).toMatchObject({ outcome: { type: 'done' } })
  })

  it('keeps the compiler warnings of a scan it had to stop', async () => {
    const client = makeClient()
    const warning: Diag = { severity: 'warning', code: 'slow_pattern', title: 'slow', labels: [], notes: [] }
    const slow = client.scan('.*b', OPTS, 'aaa')
    workers[0].reply({ type: 'ready' })
    workers[0].reply({ type: 'compiled', warnings: [warning] })
    vi.advanceTimersByTime(1000)
    expect(await slow).toMatchObject({ outcome: { type: 'stopped', warnings: [warning] } })
    // They belong to that scan only.
    const next = client.scan('a.*b', OPTS, 'aaa')
    workers[1].reply({ type: 'ready' })
    vi.advanceTimersByTime(1000)
    expect(await next).toMatchObject({ outcome: { type: 'stopped', warnings: [] } })
  })

  it('does not count a slow engine download against the limit', () => {
    const client = makeClient()
    void client.scan('a', OPTS, 'a')
    vi.advanceTimersByTime(60_000)
    expect(workers[0].terminated).toBe(false)
  })

  it('does not stop an idle worker once its scan has finished', () => {
    const client = makeClient()
    void client.scan('a', OPTS, 'a')
    workers[0].reply({ type: 'ready' })
    workers[0].reply(DONE)
    vi.advanceTimersByTime(60_000)
    expect(workers[0].terminated).toBe(false)
  })

  it('replaces a waiting scan without restarting the download', async () => {
    const client = makeClient()
    const old = client.scan('a', OPTS, 'a')
    void client.scan('ab', OPTS, 'a')
    expect(await old).toBeNull()
    workers[0].reply({ type: 'ready' })
    expect(workers).toHaveLength(1)
    expect(workers[0].patterns).toEqual(['ab'])
  })

  it('abandons a running scan when a newer one arrives', async () => {
    const client = makeClient()
    const old = client.scan('a.*b', OPTS, 'aaa')
    workers[0].reply({ type: 'ready' })
    const next = client.scan('a', OPTS, 'a')
    expect(await old).toBeNull()
    expect(workers[0].terminated).toBe(true)
    // A reply already on its way from the old worker must not answer the new scan.
    workers[0].reply(DONE)
    workers[1].reply({ type: 'ready' })
    workers[1].reply({ ...DONE, ms: 7 })
    expect(await next).toMatchObject({ pattern: 'a', outcome: { ms: 7 } })
  })

  it('reports a failed load and tries a new worker next time', async () => {
    const client = makeClient()
    const first = client.scan('a', OPTS, 'a')
    workers[0].reply({ type: 'failed', reason: 'offline' })
    await expect(first).rejects.toThrow('offline')
    const second = client.scan('a', OPTS, 'a')
    workers[1].onerror?.({ message: '' } as ErrorEvent)
    await expect(second).rejects.toThrow('the engine worker failed')
    void client.scan('a', OPTS, 'a')
    expect(workers).toHaveLength(3)
  })

  it('recalls only the last finished scan', async () => {
    const client = makeClient()
    const scan = client.scan('a', OPTS, 'a')
    expect(client.recall('a', OPTS, 'a')).toBeNull()
    workers[0].reply({ type: 'ready' })
    workers[0].reply(DONE)
    const done = await scan
    expect(client.recall('a', OPTS, 'a')).toBe(done)
    expect(client.recall('a', OPTS, 'ab')).toBeNull()
    expect(client.recall('a', { ...OPTS, wide: true }, 'a')).toBeNull()
  })
})
