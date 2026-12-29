import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const pagesJson = JSON.parse(readFileSync(`${root}src/renderer/src/assets/webui-config-pages.json`, 'utf8')) as {
  pages: Array<{ id: string; handling: string }>
}
const routeSource = readFileSync(`${root}src/renderer/src/pages/WebUiConfigPage.tsx`, 'utf8')
const configPageIds = pagesJson.pages
  .filter((page) => page.handling === 'config')
  .map((page) => page.id)

test('native mode has exactly one dedicated native page for every mapped config page', () => {
  const branches = [...routeSource.matchAll(/props\.pageId === '([^']+)'/g)].map((match) => match[1])
  assert.equal(branches.length, configPageIds.length)
  assert.equal(new Set(branches).size, branches.length)
  assert.deepEqual([...new Set(branches)].sort(), [...configPageIds].sort())
})

test('native mode routes do not import a Classic component', () => {
  const imports = [...routeSource.matchAll(/^import .* from '([^']+)'$/gm)].map((match) => match[1])
  const classicImports = imports.filter((specifier) => /(^|\/)Classic|classic\//.test(specifier))
  assert.deepEqual(classicImports, [])
})

test('the classic native-mode fallback wrapper has been removed', () => {
  assert.equal(existsSync(`${root}src/renderer/src/pages/NativeClassicWebUiPage.tsx`), false)
  assert.equal(/NativeClassicWebUiPage/.test(routeSource), false)
})
