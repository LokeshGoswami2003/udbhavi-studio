import { tabStorage } from './storage.ts'

// Only failed requests survive refresh. Keep them in this browser tab and
// chat, never in a shared account preference or localStorage.
export type Attempt = { text: string; turnId: string; version: number; revision: number; preview: boolean; retryable?: boolean }
const prefix = 'studio:failed:'
export function recoverAttempt(id: string): Attempt | undefined {
  try {
    const value = JSON.parse(tabStorage.getItem(prefix + id) ?? 'null')
    if (typeof value?.text === 'string' && typeof value.turnId === 'string') return value
  } catch { /* Ignore a malformed recovery record. */ }
}
export function rememberAttempt(id: string, attempt?: Attempt) {
  if (attempt) tabStorage.setItem(prefix + id, JSON.stringify(attempt))
  else tabStorage.removeItem(prefix + id)
}
export function clearAttempts() {
  for (const key of tabStorage.keys()) if (key.startsWith(prefix)) tabStorage.removeItem(key)
}
