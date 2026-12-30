import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maxPromptBytes, maxReplyTokens, stagingBedrock } from '../server/bedrock.ts'
import { modelTurn } from '../server/modelTurn.ts'

test('staging bounds text and output before spending, including repeat attempts', async (t) => {
  const previous = process.env.AI_PRICE_REVISION
  process.env.AI_PRICE_REVISION = stagingBedrock.AI_PRICE_REVISION
  t.after(() => {
    if (previous === undefined) delete process.env.AI_PRICE_REVISION
    else process.env.AI_PRICE_REVISION = previous
  })
  let reserved = 0
  const caps: number[] = []
  const turn = modelTurn(
    () => reserved++,
    async ({ maxTokens }) => {
      caps.push(maxTokens)
      return 'ok'
    },
    2,
  )
  const prompt = { system: 'a'.repeat(maxPromptBytes - 2), context: {}, maxTokens: 12288 }
  await assert.rejects(turn.call({ ...prompt, images: [new Uint8Array(1)] }), { status: 413 })
  await assert.rejects(turn.call({ ...prompt, system: 'é'.repeat(maxPromptBytes / 2) }), { status: 413 })
  assert.equal(reserved, 0)
  await turn.call(prompt)
  await assert.rejects(turn.call({ ...prompt, context: { feedback: 'retry' } }), { status: 413 })
  await turn.call({ ...prompt, maxTokens: 1024 })
  assert.equal(reserved, 2)
  assert.deepEqual(caps, [4608, 1024])
  assert.ok((maxPromptBytes + 1024) * 5.5 + maxReplyTokens * 22 <= Number(stagingBedrock.AI_ATTEMPT_MICROS))
  assert.equal(
    Number(stagingBedrock.AI_SHARED_DAILY_CALLS) * Number(stagingBedrock.AI_ATTEMPT_MICROS),
    Number(stagingBedrock.AI_DAILY_MICROS),
  )
})
