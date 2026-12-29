import { useCallback, useEffect, useState } from 'react'
import { messageOf } from './api'
import { useApp } from './app-context'
import {
  LICENSE_INFO_COMMAND,
  parseLicenseInfo,
  runPanosOperation,
  type LicenseEntry
} from './panosOperations'

export interface LicenseInfoState {
  entries: LicenseEntry[]
  loading: boolean
  error: string
  reload: () => void
}

export function useLicenseInfo(): LicenseInfoState {
  const { language, offline, session } = useApp()
  const [entries, setEntries] = useState<LicenseEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    if (offline) {
      setLoading(false)
      setError(language === 'en' ? 'Offline: licenses cannot be read.' : '当前离线，无法读取许可证信息。')
      return
    }
    let cancelled = false
    setLoading(true)
    setError('')
    void runPanosOperation(LICENSE_INFO_COMMAND)
      .then((raw) => {
        if (!cancelled) setEntries(parseLicenseInfo(raw).entries)
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(`${language === 'en' ? 'Failed to read licenses: ' : '读取许可证失败：'}${messageOf(loadError)}`)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [language, offline, reloadKey, session.id])

  return { entries, loading, error, reload }
}
