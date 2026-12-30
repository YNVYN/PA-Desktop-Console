import test from 'node:test'
import assert from 'node:assert/strict'
import type { PanosClient } from '../src/main/panosClient'
import { getSystemSettings, updateSystemSettings } from '../src/main/extraConfig'

function fakeClient(system: Record<string, unknown>) {
  const calls: Array<{ action: 'set' | 'delete'; path: string; element?: string }> = []
  const client = {
    configGet: async () => ({ result: { system: structuredClone(system) } }),
    configSet: async (path: string, element: string) => {
      calls.push({ action: 'set', path, element })
      const locale = element.match(/<locale>([^<]*)<\/locale>/)?.[1]
      if (locale !== undefined) system.locale = locale
      return { status: 'success' }
    },
    configDelete: async (path: string) => {
      calls.push({ action: 'delete', path })
      return { status: 'success' }
    }
  }
  return { client: client as unknown as PanosClient, calls, system }
}

const BASE_SYSTEM = {
  timezone: 'Asia/Shanghai',
  locale: 'zh_CN',
  'dns-setting': { servers: { primary: '223.5.5.5', secondary: '114.114.114.114' } },
  'ntp-servers': {
    'primary-ntp-server': { 'ntp-server-address': 'time.windows.com' },
    'secondary-ntp-server': { 'ntp-server-address': 'ntp1.aliyun.com' }
  }
}

test('system settings read the saved locale and default an absent locale to en', async () => {
  const withLocale = fakeClient(BASE_SYSTEM)
  const settings = await getSystemSettings(withLocale.client)
  assert.equal(settings.locale, 'zh_CN')
  assert.equal(settings.timezone, 'Asia/Shanghai')
  assert.equal(settings.dnsPrimary, '223.5.5.5')
  assert.equal(settings.ntpSecondary, 'ntp1.aliyun.com')

  const withoutLocale = fakeClient({ ...BASE_SYSTEM, locale: undefined })
  const fallback = await getSystemSettings(withoutLocale.client)
  assert.equal(fallback.locale, 'en')
})

test('updating locale writes only the locale scalar and keeps other fields', async () => {
  const fake = fakeClient({ ...BASE_SYSTEM, locale: 'zh_CN' })
  const before = await getSystemSettings(fake.client)
  const updated = await updateSystemSettings(fake.client, { locale: 'en' })
  assert.equal(updated.locale, 'en')
  assert.equal(updated.timezone, before.timezone)
  assert.equal(updated.dnsPrimary, before.dnsPrimary)
  assert.equal(updated.ntpPrimary, before.ntpPrimary)
  assert.equal(fake.calls.length, 1)
  assert.equal(fake.calls[0].action, 'set')
  assert.match(fake.calls[0].element ?? '', /^<locale>en<\/locale>$/)
})

test('updating locale rejects an unsupported value before writing config', async () => {
  const fake = fakeClient({ ...BASE_SYSTEM, locale: 'zh_CN' })
  await assert.rejects(
    () => updateSystemSettings(fake.client, { locale: 'de_DE' }),
    /系统默认区域设置/
  )
  assert.equal(fake.calls.length, 0)
  assert.equal(fake.system.locale, 'zh_CN')
})
