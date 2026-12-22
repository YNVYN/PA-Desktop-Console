import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pagesData from '../src/renderer/src/assets/webui-config-pages.json'
import {
  NATIVE_WEBUI_ICON_NAMES,
  WEBUI_ICON_PAGE_IDS,
  webUiIconFileName
} from '../src/renderer/src/lib/webuiPageIconNames'
import {
  NATIVE_WEBUI_PAGE_ICONS,
  getNativeWebUiPageIcon
} from '../src/renderer/src/lib/webuiNativePageIcons'

interface WebUiConfigPageSummary {
  id: string
  handling: string
}

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
)
const iconDirectory = path.join(
  repositoryRoot,
  'src',
  'renderer',
  'src',
  'assets',
  'webui-icons'
)
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const mappedPageIds = (
  pagesData as { pages: WebUiConfigPageSummary[] }
).pages
  .filter((page) => page.handling === 'config' || page.handling === 'existing')
  .map((page) => page.id)

test('WebUI 图标映射与 120 个 mapped 页面完全对应', () => {
  assert.equal(mappedPageIds.length, 120)
  assert.equal(new Set(mappedPageIds).size, 120)
  assert.deepEqual(
    [...WEBUI_ICON_PAGE_IDS].sort(),
    [...mappedPageIds].sort()
  )
  assert.deepEqual(
    Object.keys(NATIVE_WEBUI_ICON_NAMES).sort(),
    [...mappedPageIds].sort()
  )
  for (const pageId of mappedPageIds) {
    assert.ok(
      NATIVE_WEBUI_ICON_NAMES[pageId as keyof typeof NATIVE_WEBUI_ICON_NAMES],
      `${pageId} 缺少原生图标映射`
    )
  }
  // exclude 页面不应进入映射。
  const excluded = (pagesData as { pages: WebUiConfigPageSummary[] }).pages
    .filter((page) => page.handling === 'exclude')
    .map((page) => page.id)
  for (const pageId of excluded) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(NATIVE_WEBUI_ICON_NAMES, pageId),
      false,
      `exclude 页面不应有图标映射：${pageId}`
    )
  }
})

test('每个 mapped 页面都有真实的 WebUI PNG 图标（非空且 PNG 魔数正确）', () => {
  const expectedFiles = mappedPageIds.map(webUiIconFileName).sort()
  const actualFiles = fs.readdirSync(iconDirectory).sort()
  assert.equal(actualFiles.length, 120)
  assert.deepEqual(actualFiles, expectedFiles)

  for (const pageId of mappedPageIds) {
    const fileName = webUiIconFileName(pageId)
    const buffer = fs.readFileSync(path.join(iconDirectory, fileName))
    assert.ok(buffer.length > 33, `${fileName} 不是有效的 PNG（文件过小）`)
    assert.deepEqual(
      buffer.subarray(0, 8),
      PNG_MAGIC,
      `${fileName} 文件头不是 PNG`
    )
    assert.equal(
      buffer.subarray(12, 16).toString('ascii'),
      'IHDR',
      `${fileName} 缺少 IHDR chunk`
    )
    const width = buffer.readUInt32BE(16)
    const height = buffer.readUInt32BE(20)
    assert.ok(
      width > 0 && height > 0,
      `${fileName} 的 PNG 宽高无效：${width}x${height}`
    )
  }
})

test('每个 mapped 页面拥有互不相同的原生 Lucide 图标组件', () => {
  assert.deepEqual(
    Object.keys(NATIVE_WEBUI_PAGE_ICONS).sort(),
    [...mappedPageIds].sort()
  )
  assert.equal(WEBUI_ICON_PAGE_IDS.length, 120)
  assert.equal(
    new Set(Object.values(NATIVE_WEBUI_ICON_NAMES)).size,
    120,
    'NATIVE_WEBUI_ICON_NAMES 存在重复图标名'
  )

  const componentOwners = new Map<unknown, string>()
  for (const pageId of mappedPageIds) {
    const icon = getNativeWebUiPageIcon(pageId)
    assert.ok(icon, `${pageId} 缺少 Lucide 图标组件`)
    assert.equal(
      icon,
      NATIVE_WEBUI_PAGE_ICONS[pageId],
      `${pageId} 的图标组件与映射表不一致`
    )
    const owner = componentOwners.get(icon)
    assert.equal(
      owner,
      undefined,
      `${pageId} 与 ${owner} 复用了同一个 Lucide 图标组件`
    )
    componentOwners.set(icon, pageId)
  }
  assert.equal(componentOwners.size, 120)
})
