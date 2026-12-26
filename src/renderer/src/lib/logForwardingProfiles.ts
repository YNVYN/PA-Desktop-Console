import { useEffect, useState } from 'react'
import { parseConfigResponse } from './configSchema'
import { useApp } from './app-context'
import { unwrap } from './api'

/** Shared Objects > Log Forwarding profile names for policy selectors. */
export function useSharedLogForwardingProfiles(): string[] {
  const { offline } = useApp()
  const [profiles, setProfiles] = useState<string[]>([])

  useEffect(() => {
    if (offline) {
      setProfiles([])
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/log-settings/profiles' }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, [{ key: 'shared' }, { key: 'log-settings' }, { key: 'profiles' }])
        setProfiles((node?.children ?? [])
          .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((child) => child.attributes.name ?? '')
          .filter(Boolean)
          .sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
      } catch {
        if (!cancelled) setProfiles([])
      }
    })()
    return () => { cancelled = true }
  }, [offline])

  return profiles
}
