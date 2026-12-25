// The worker side of regexClient.ts.

import { answer, type RegexReply, type RegexRequest } from './regexClient'

const send = (reply: RegexReply) => self.postMessage(reply)

self.onmessage = ({ data }: MessageEvent<RegexRequest>) => send(answer(data))
send({ type: 'ready' })
