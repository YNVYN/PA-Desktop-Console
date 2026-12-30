const STORAGE_PREFIX = 'pa-console.log-columns.v1.'

function storageKey(logType: string): string {
  return `${STORAGE_PREFIX}${logType}`
}

/** Read the persisted per-log-type column selection; null means "use WebUI defaults". */
export function readStoredLogColumns(logType: string): string[] | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    const raw = window.localStorage.getItem(storageKey(logType))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const keys = parsed.filter((key): key is string => typeof key === 'string')
    return keys.length > 0 ? keys : null
  } catch {
    return null
  }
}

export function writeStoredLogColumns(logType: string, keys: readonly string[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    window.localStorage.setItem(storageKey(logType), JSON.stringify(keys))
  } catch {
    // A disabled/quota-full localStorage should not break the log viewer.
  }
}

export function clearStoredLogColumns(logType: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    window.localStorage.removeItem(storageKey(logType))
  } catch {
    // A disabled localStorage should not break the log viewer.
  }
}
