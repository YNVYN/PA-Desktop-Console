import test from 'node:test'
import assert from 'node:assert/strict'
import catalog from '../src/renderer/src/lib/locales/en.json'
import { setActiveLanguage, translateText } from '../src/renderer/src/lib/i18n'
import { timeAgo } from '../src/renderer/src/lib/format'

const CJK = /[\u4e00-\u9fff]/

test('English catalog is complete, non-empty, and free of Chinese copy', () => {
  const strings = catalog.strings as Record<string, string>
  assert.ok(Object.keys(strings).length > 500)
  for (const [source, target] of Object.entries(strings)) {
    assert.ok(source.trim().length > 0)
    assert.ok(target.trim().length > 0, `empty translation for ${source}`)
    assert.equal(CJK.test(target), false, `untranslated Chinese for ${source}: ${target}`)
  }
})

test('English patterns preserve their placeholder tokens', () => {
  const patterns = catalog.patterns as Array<{ source: string; target: string }>
  assert.ok(patterns.length > 100)
  for (const item of patterns) {
    assert.ok(item.target.trim().length > 0, `empty target for ${item.source}`)
    const sourceTokens = (item.source.match(/__PA\d+__/g) ?? []).sort()
    const targetTokens = (item.target.match(/__PA\d+__/g) ?? []).sort()
    assert.deepEqual(targetTokens, sourceTokens, `placeholder mismatch for ${item.source}`)
  }
})

test('English copy follows official PAN-OS terminology', () => {
  setActiveLanguage('en')
  const cases: Array<[string, string]> = [
    ['提交', 'Commit'],
    ['安全策略', 'Security Policy'],
    ['NAT 策略', 'NAT Policy'],
    ['地址对象', 'Address'],
    ['源地址', 'Source Address'],
    ['目的地址', 'Destination Address'],
    ['虚拟路由器', 'Virtual Router'],
    ['设备设置', 'Device Setup'],
    ['原版 Web UI', 'Original Web UI']
  ]
  for (const [source, expected] of cases) {
    assert.equal(translateText(source), expected, `unexpected translation for ${source}`)
  }
})

test('dynamic templates localize both text and captured labels', () => {
  setActiveLanguage('en')
  assert.equal(translateText('新建静态路由'), 'New Static Route')
  assert.equal(translateText('还没有静态路由'), 'No Static Route configured yet')
  assert.equal(translateText('上次同步：5 分钟前'), 'Last synced: 5 minutes ago')
  assert.equal(translateText('共 3 条'), 'Total: 3 entries')
  // Arrows and user data are not rewritten when no catalog entry matches.
  assert.equal(translateText('普通用户数据 123'), '普通用户数据 123')
})

test('Chinese remains the default source language', () => {
  setActiveLanguage('zh-CN')
  assert.equal(translateText('安全策略'), '安全策略')
  assert.equal(timeAgo(null), '从未')
  setActiveLanguage('en')
  assert.equal(timeAgo(null), 'Never')
  setActiveLanguage('zh-CN')
})
