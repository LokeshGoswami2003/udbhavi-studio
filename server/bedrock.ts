// IN Kimi Standard, in millionths of a US dollar. Reserve for
// 24 KiB of text at up to $5.50/M tokens plus 4608 output tokens at $22/M.
// One KiB of that allowance is for Converse framing.
export const stagingBedrock = {
  ENABLE_BEDROCK: 'true',
  BEDROCK_MODEL_ID: 'in.moonshotai.kimi-k3.1',
  BEDROCK_REGION: 'ap-south-1',
  KIMI_VISUAL_REVIEW: 'false',
  AI_PRICE_REVISION: 'kimi-in-standard-2026-12-30',
  AI_ATTEMPT_MICROS: '250000',
  AI_DAILY_MICROS: '5000000',
  AI_SHARED_DAILY_CALLS: '20',
}
export const maxPromptBytes = 23 * 1024
export const maxReplyTokens = 4608
