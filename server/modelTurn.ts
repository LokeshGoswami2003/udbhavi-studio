import type { ChatControls, ChatStage } from '../shared/chat.ts'
import type { Generate, ModelInput } from './assistant.ts'
import { Problem } from './store.ts'
import { timeModel } from './turnMetrics.ts'

// A provider throttle is retryable. A local daily limit with the same HTTP
// status must stop before another request goes out.
export class ProviderThrottle extends Problem {}

export function modelTurn(
  reserve: () => void,
  model: Generate,
  limit: 2 | 3,
  { signal, progress, onDelta, onResetStream, allowImages = true }: ChatControls = {},
) {
  let attempts = 0
  let interrupted = false
  const stage = (name: ChatStage) => {
    signal?.throwIfAborted()
    progress?.(name)
  }
  async function call(input: ModelInput) {
    signal?.throwIfAborted()
    if (attempts >= limit) throw new Problem(429, 'This request reached its AI limit.')
    let refund: unknown
    try {
      refund = reserve()
    } catch (error) {
      interrupted = true
      throw error
    }
    attempts++
    const images=allowImages ? input.images : undefined
    const finish=timeModel(signal,images?.length??0)
    // Reset any streamed text from an earlier attempt before starting a new call.
    if (attempts > 1) onResetStream?.()
    try {
      const raw = await model({
        ...input,
        signal,
        images,
        onDelta: onDelta
          ? (delta: string) => {
              if (!signal?.aborted) onDelta(delta)
            }
          : undefined,
      })
      signal?.throwIfAborted()
      // A successful retry after throttling can still use the last attempt
      // to check the PDF. The failed call continues to count toward the cap.
      interrupted = false
      return raw
    } catch (error) {
      signal?.throwIfAborted()
      interrupted = true
      if (error instanceof Problem && [429, 503].includes(error.status)) {
        if (typeof refund === 'function') refund()
        if (error.status === 429 && error.resetAt === undefined)
          throw new ProviderThrottle(429, error.message)
      }
      throw error
    } finally {
      finish?.()
    }
  }
  return {
    stage,
    call,
    signal,
    allowImages,
    get remaining() {
      return interrupted ? 0 : limit - attempts
    },
  }
}
export type ModelTurn = ReturnType<typeof modelTurn>
