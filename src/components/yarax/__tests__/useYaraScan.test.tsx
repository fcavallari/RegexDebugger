// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useYaraScan } from '../useYaraScan'
import type { FinishedScan, ScanOutcome, YaraClient } from '../../../lib/yarax/client'
import { DEFAULT_YARA_OPTIONS as OPTS, type YaraOptions } from '../../../lib/yarax/engine'

const DONE: ScanOutcome = {
  type: 'done',
  result: { matches: [{ offset: 0, length: 1 }], errors: [], warnings: [] },
  ms: 1,
}

// Leaves every scan open until the test finishes it.
function fakeClient(last: FinishedScan | null = null) {
  const calls: { pattern: string; start: () => void; finish: (o: ScanOutcome) => void; fail: (e: Error) => void }[] = []
  const client: YaraClient = {
    recall: (pattern, opts, input) =>
      last && last.pattern === pattern && last.opts === opts && last.input === input ? last : null,
    scan: (pattern, opts, input, onStart) =>
      new Promise((resolve, reject) => {
        calls.push({
          pattern,
          start: () => onStart?.(),
          finish: (outcome) => resolve({ pattern, opts, input, outcome }),
          fail: reject,
        })
      }),
  }
  return { client, calls }
}

const render = (client: YaraClient) =>
  renderHook(({ p, o, i }: { p: string; o: YaraOptions; i: string }) => useYaraScan(p, o, i, client), {
    initialProps: { p: 'a', o: OPTS, i: 'a' },
  })

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useYaraScan', () => {
  it('shows the last result on the first render when nothing changed since', () => {
    const { client, calls } = fakeClient({ pattern: 'a', opts: OPTS, input: 'a', outcome: DONE })
    const { result } = render(client)
    expect(result.current).toMatchObject({ status: 'ready', result: { matches: [{ offset: 0, length: 1 }] } })
    act(() => vi.advanceTimersByTime(1000))
    expect(calls).toHaveLength(0)
  })

  it('scans at once on the first render and waits for a pause after an edit', async () => {
    const { client, calls } = fakeClient()
    const { result, rerender } = render(client)
    expect(result.current.status).toBe('loading')
    expect(calls.map((c) => c.pattern)).toEqual(['a'])
    await act(async () => calls[0].finish(DONE))
    expect(result.current.status).toBe('ready')
    rerender({ p: 'ab', o: OPTS, i: 'a' })
    act(() => vi.advanceTimersByTime(100))
    rerender({ p: 'abc', o: OPTS, i: 'a' })
    act(() => vi.advanceTimersByTime(149))
    expect(calls).toHaveLength(1)
    act(() => vi.advanceTimersByTime(1))
    expect(calls.map((c) => c.pattern)).toEqual(['a', 'abc'])
  })

  it('marks the result stale until it has been computed for the current pattern and options', async () => {
    const { client, calls } = fakeClient()
    const { result, rerender } = render(client)
    const fresh = () => result.current.status === 'ready' && result.current.fresh
    const wide = { ...OPTS, wide: true }
    await act(async () => calls[0].finish(DONE))
    expect(fresh()).toBe(true)
    rerender({ p: 'ab', o: OPTS, i: 'a' })
    act(() => vi.advanceTimersByTime(150))
    expect(fresh()).toBe(false)
    await act(async () => calls[1].finish(DONE))
    expect(fresh()).toBe(true)
    rerender({ p: 'ab', o: wide, i: 'a' })
    expect(fresh()).toBe(false)
    act(() => vi.advanceTimersByTime(150))
    await act(async () => calls[2].finish(DONE))
    // The diagnostics don't depend on the input, so typing there keeps them.
    rerender({ p: 'ab', o: wide, i: 'ab' })
    expect(fresh()).toBe(true)
  })

  it('ignores a result that arrives after a newer edit', async () => {
    const { client, calls } = fakeClient()
    const { result, rerender } = render(client)
    rerender({ p: 'ab', o: OPTS, i: 'a' })
    await act(async () => calls[0].finish(DONE))
    expect(result.current.status).toBe('loading')
  })

  it('replaces the old result once a scan has been running for a while', async () => {
    const { client, calls } = fakeClient()
    const { result, rerender } = render(client)
    await act(async () => calls[0].finish(DONE))
    rerender({ p: 'a.*b', o: OPTS, i: 'a' })
    act(() => vi.advanceTimersByTime(150))
    // Still loading a new engine: the scan's clock hasn't started.
    act(() => vi.advanceTimersByTime(1000))
    expect(result.current.status).toBe('ready')
    act(() => calls[1].start())
    act(() => vi.advanceTimersByTime(300))
    expect(result.current.status).toBe('scanning')
    await act(async () => calls[1].finish({ type: 'stopped', limitMs: 2000, warnings: [] }))
    expect(result.current).toEqual({ status: 'stopped', limitMs: 2000, warnings: [] })
  })

  it('stops calling a pattern too slow as soon as anything is edited', async () => {
    const { client, calls } = fakeClient()
    const { result, rerender } = render(client)
    await act(async () => calls[0].finish({ type: 'stopped', limitMs: 2000, warnings: [] }))
    expect(result.current.status).toBe('stopped')
    rerender({ p: 'a', o: OPTS, i: 'ab' })
    expect(result.current.status).toBe('scanning')
  })

  it('offers a retry after the engine fails to load', async () => {
    const { client, calls } = fakeClient()
    const { result } = render(client)
    await act(async () => calls[0].fail(new Error('offline')))
    const failed = result.current
    expect(failed).toMatchObject({ status: 'unavailable', reason: 'offline' })
    act(() => {
      if (failed.status === 'unavailable') failed.retry()
    })
    act(() => vi.advanceTimersByTime(150))
    expect(calls).toHaveLength(2)
    await act(async () => calls[1].finish(DONE))
    expect(result.current.status).toBe('ready')
  })
})
