import { useEffect, useState } from 'react'
import { parseConfigResponse } from './configSchema'
import { useApp } from './app-context'
import { unwrap } from './api'

/** Device-level Network > Network Profiles > Zone Protection profile names. */
export function useZoneProtectionProfiles(): string[] {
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
        const result = await unwrap(window.pa.executeRawApi({
          action: 'get',
          xpath: '/config/devices/entry[@name=\'localhost.localdomain\']/network/profiles/zone-protection-profile'
        }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, [
          { key: 'devices' },
          { key: 'entry', name: 'localhost.localdomain' },
          { key: 'network' },
          { key: 'profiles' },
          { key: 'zone-protection-profile' }
        ])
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
