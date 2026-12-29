// Only failed requests survive refresh. Keep them in this browser tab and
// chat, never in a shared account preference or localStorage.
export type Attempt = { text: string; turnId: string; version: number; revision: number; preview: boolean; retryable?: boolean }
const prefix = 'studio:failed:'
export function recoverAttempt(id: string): Attempt | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(prefix + id) ?? 'null')
    if (typeof value?.text === 'string' && typeof value.turnId === 'string') return value
  } catch { /* In-memory drafts still work without storage. */ }
}
export function rememberAttempt(id: string, attempt?: Attempt) {
  try {
    if (attempt) sessionStorage.setItem(prefix + id, JSON.stringify(attempt))
    else sessionStorage.removeItem(prefix + id)
  } catch { /* Preserve the in-memory draft when storage is full. */ }
}
export function clearAttempts() {
  for (const key of Object.keys(sessionStorage)) if (key.startsWith(prefix)) sessionStorage.removeItem(key)
}
