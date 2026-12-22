import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DASHBOARD_CARD_IDS,
  DEFAULT_DASHBOARD_PREFERENCES,
  DEFAULT_HOME_SHORTCUT_IDS,
  normalizeDashboardPreferences
} from '../src/renderer/src/lib/dashboardPreferences'
import { getHomeShortcutCatalog } from '../src/renderer/src/lib/homeShortcuts'

test('dashboard preferences default to every card and four home shortcuts', () => {
  assert.deepEqual(DEFAULT_DASHBOARD_PREFERENCES.cards, [...DASHBOARD_CARD_IDS])
  assert.deepEqual(DEFAULT_DASHBOARD_PREFERENCES.shortcuts, [...DEFAULT_HOME_SHORTCUT_IDS])
})

test('dashboard preferences allow arbitrary configuration page shortcuts', () => {
  const normalized = normalizeDashboardPreferences({
    cards: ['addresses', 'tags'],
    shortcuts: ['device/setup', 'objects/regions']
  })
  assert.deepEqual(normalized.cards, ['addresses', 'tags'])
  assert.deepEqual(normalized.shortcuts, ['device/setup', 'objects/regions'])
})

test('dashboard preferences preserve an intentionally empty selection', () => {
  assert.deepEqual(normalizeDashboardPreferences({ cards: [], shortcuts: [] }), {
    cards: [],
    shortcuts: []
  })
  assert.deepEqual(normalizeDashboardPreferences({ cards: 'bad', shortcuts: 1 }), {
    cards: [],
    shortcuts: []
  })
})

test('dashboard preferences drop unknown card IDs and duplicate shortcuts', () => {
  const normalized = normalizeDashboardPreferences({
    cards: ['unknown', 'addresses', 'addresses', 3, 'tags'],
    shortcuts: [' objects/tags ', 'objects/tags', '', 5, 'device/setup']
  })
  assert.deepEqual(normalized.cards, ['addresses', 'tags'])
  assert.deepEqual(normalized.shortcuts, ['objects/tags', 'device/setup'])
})

test('dashboard preferences fall back to defaults for invalid data', () => {
  assert.deepEqual(normalizeDashboardPreferences(null), DEFAULT_DASHBOARD_PREFERENCES)
})

test('home shortcut catalog exposes every navigable configuration page', () => {
  const catalog = getHomeShortcutCatalog()
  assert.equal(catalog.length, 120)
  assert.equal(new Set(catalog.map((item) => item.id)).size, 120)
  assert.ok(catalog.every((item) => item.route && item.title && item.titleZh))
  const ids = new Set(catalog.map((item) => item.id))
  for (const id of DEFAULT_HOME_SHORTCUT_IDS) assert.ok(ids.has(id), `missing default shortcut ${id}`)
  assert.ok(catalog.some((item) => item.id === 'objects/application-groups'))
  assert.ok(catalog.some((item) => item.id === 'device/setup'))
})
