import type { ChatControls, ChatStage } from '../shared/chat.ts'
import type { Generate, ModelInput, TokenUsage } from './assistant.ts'
import { Problem } from './store.ts'
import { timeModel } from './turnMetrics.ts'
import { maxPromptBytes, maxReplyTokens, stagingBedrock } from './bedrock.ts'

// A provider throttle is retryable. A local daily limit with the same HTTP
// status must stop before another request goes out.
export class ProviderThrottle extends Problem {}

export type Attempt = {
  record?: (outcome: 'returned' | 'failed' | 'cancelled', usage?: TokenUsage) => Promise<void>
}
export type Reserve = (attempt: Attempt) => unknown

export function modelTurn(
  reserve: Reserve,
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
    const images = allowImages ? input.images : undefined
    let maxTokens = input.maxTokens
    if (process.env.AI_PRICE_REVISION === stagingBedrock.AI_PRICE_REVISION) {
      const bytes = Buffer.byteLength(input.system) + Buffer.byteLength(JSON.stringify(input.context))
      if (images?.length || bytes > maxPromptBytes)
        throw new Problem(413, 'That’s too much for one reply. Try a new chat with a shorter résumé or job description.')
      maxTokens = Math.min(maxTokens, maxReplyTokens)
    }
    let refund: unknown
    const attempt: Attempt = {}
    let usage: TokenUsage | undefined
    let returned = false
    try {
      refund = await reserve(attempt)
      signal?.throwIfAborted()
    } catch (error) {
      interrupted = true
      throw error
    }
    attempts++
    const finish = timeModel(signal, images?.length ?? 0)
    // Reset any streamed text from an earlier attempt before starting a new call.
    if (attempts > 1) onResetStream?.()
    try {
      const raw = await model({
        ...input,
        maxTokens,
        signal,
        images,
        onUsage: attempt.record
          ? (counts) => {
              usage = counts
            }
          : undefined,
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
      returned = true
      return raw
    } catch (error) {
      signal?.throwIfAborted()
      interrupted = true
      if (error instanceof Problem && [429, 503].includes(error.status)) {
        if (typeof refund === 'function') await refund()
        if (error.status === 429 && error.resetAt === undefined)
          throw new ProviderThrottle(429, error.message)
      }
      throw error
    } finally {
      finish?.()
      // The full reservation already counts. A missing receipt must never retry a provider call.
      if (attempt.record) {
        await attempt
          .record(returned ? 'returned' : signal?.aborted ? 'cancelled' : 'failed', usage)
          .catch(() => console.error('AI usage receipt unavailable'))
      }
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
