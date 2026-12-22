export const DASHBOARD_CARD_IDS = [
  'securityRules',
  'natRules',
  'addresses',
  'addressGroups',
  'services',
  'serviceGroups',
  'tags'
] as const

export type DashboardCardId = (typeof DASHBOARD_CARD_IDS)[number]

/** Default home shortcuts: the four most common configuration entry points. */
export const DEFAULT_HOME_SHORTCUT_IDS = [
  'objects/addresses',
  'policies/security-rulebase',
  'objects/services',
  'policies/nat-rulebase'
]

export interface DashboardPreferences {
  /** Stat cards chosen from the built-in dataset overview cards. */
  cards: DashboardCardId[]
  /** Any mapped WebUI configuration page id from `getHomeShortcutCatalog()`. */
  shortcuts: string[]
}

const STORAGE_KEY = 'pa.dashboard.preferences.v2'
const MAX_SHORTCUTS = 200

export const DEFAULT_DASHBOARD_PREFERENCES: DashboardPreferences = {
  cards: [...DASHBOARD_CARD_IDS],
  shortcuts: [...DEFAULT_HOME_SHORTCUT_IDS]
}

function sanitizeCards(value: unknown): DashboardCardId[] {
  if (!Array.isArray(value)) return []
  const allowed = new Set<string>(DASHBOARD_CARD_IDS)
  const seen = new Set<string>()
  const out: DashboardCardId[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !allowed.has(item) || seen.has(item)) continue
    seen.add(item)
    out.push(item as DashboardCardId)
  }
  return out
}

function sanitizeShortcuts(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const id = item.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
    if (out.length >= MAX_SHORTCUTS) break
  }
  return out
}

export function normalizeDashboardPreferences(value: unknown): DashboardPreferences {
  if (!value || typeof value !== 'object') {
    return {
      cards: [...DEFAULT_DASHBOARD_PREFERENCES.cards],
      shortcuts: [...DEFAULT_DASHBOARD_PREFERENCES.shortcuts]
    }
  }
  const record = value as { cards?: unknown; shortcuts?: unknown }
  return {
    cards: sanitizeCards(record.cards),
    shortcuts: sanitizeShortcuts(record.shortcuts)
  }
}

export function loadDashboardPreferences(): DashboardPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return {
        cards: [...DEFAULT_DASHBOARD_PREFERENCES.cards],
        shortcuts: [...DEFAULT_DASHBOARD_PREFERENCES.shortcuts]
      }
    }
    return normalizeDashboardPreferences(JSON.parse(raw))
  } catch {
    return {
      cards: [...DEFAULT_DASHBOARD_PREFERENCES.cards],
      shortcuts: [...DEFAULT_DASHBOARD_PREFERENCES.shortcuts]
    }
  }
}

export function saveDashboardPreferences(preferences: DashboardPreferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeDashboardPreferences(preferences)))
  } catch {
    // Preferences remain active for this session when local storage is unavailable.
  }
}
