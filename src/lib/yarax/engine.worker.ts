// The worker side of client.ts, and the only non-test import of the engine
// package, which keeps it out of the main bundle.

import init, * as yarax from '@virustotal/yara-x'
import type { ScanRequest, WorkerReply } from './client'
import { runYara, type YaraModule } from './engine'

const send = (reply: WorkerReply) => self.postMessage(reply)

self.onmessage = ({ data }: MessageEvent<ScanRequest>) => {
  const t0 = performance.now()
  const result = runYara(yarax as unknown as YaraModule, data.pattern, data.opts, data.input, (warnings) =>
    send({ type: 'compiled', warnings }),
  )
  send({ type: 'done', result, ms: performance.now() - t0 })
}

init().then(
  () => send({ type: 'ready' }),
  (e: unknown) => send({ type: 'failed', reason: e instanceof Error ? e.message : String(e) }),
)
