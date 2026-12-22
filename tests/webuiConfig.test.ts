import test from 'node:test'
import assert from 'node:assert/strict'
import schemaRoot from '../src/renderer/src/assets/panos-schema.json'
import {
  findWebUiPage,
  findWebUiPageByRoute,
  flattenWebUiTreeWithPages,
  getClassicWebUiPages,
  getMappedWebUiNavigationGroups,
  getWebUiPages,
  getWebUiTree,
  isWebUiRoute,
  resolveWebUiPageRoute,
  resolveWebUiSchemaNode,
  schemaPathToSteps,
  webUiRoute
} from '../src/renderer/src/lib/webuiConfig'
import { attrOf, isHiddenNode } from '../src/renderer/src/lib/configSchema'
import type { SchemaNode } from '../src/renderer/src/lib/configSchema'

test('WebUI 配置页面映射覆盖全部 132 个叶页面且无重复', () => {
  const mapped = flattenWebUiTreeWithPages()
  const pages = getWebUiPages()
  assert.equal(mapped.length, 132)
  assert.equal(pages.length, 132)
  assert.equal(new Set(pages.map((page) => page.id)).size, pages.length)
  assert.equal(mapped.filter((entry) => !entry.page).length, 0)
  const counts = pages.reduce<Record<string, number>>((acc, page) => {
    acc[page.handling] = (acc[page.handling] ?? 0) + 1
    return acc
  }, {})
  assert.deepEqual(counts, { config: 117, exclude: 12, existing: 3 })
  assert.equal(getWebUiTree().length, 4)
})

test('每个 config/existing 作用域都有有效 schema、路径与导航路由', () => {
  const schema = schemaRoot as unknown as SchemaNode
  let scopeCount = 0
  for (const page of getWebUiPages()) {
    if (page.handling === 'exclude') {
      assert.ok(page.reason && page.reason.length > 0, `${page.id} 缺少排除原因`)
      assert.equal(page.scopes?.length ?? 0, 0)
      continue
    }
    const scopes = page.scopes ?? []
    assert.ok(scopes.length > 0, `${page.id} 缺少 scopes`)
    const seen = new Set<string>()
    for (const scope of scopes) {
      scopeCount += 1
      assert.ok(scope.label.length > 0 && scope.labelZh.length > 0, `${page.id} 作用域缺少双语标签`)
      assert.ok(!seen.has(scope.schema), `${page.id} 作用域重复：${scope.schema}`)
      seen.add(scope.schema)
      const node = resolveWebUiSchemaNode(schema, scope.schema)
      assert.ok(node, `${page.id} 作用域不存在：${scope.schema}`)
      assert.equal(isHiddenNode(node as SchemaNode), false, `${page.id} 作用域为隐藏节点`)
      const steps = schemaPathToSteps(scope.schema, 'vsys1')
      assert.ok(steps && steps.length >= 2, `${page.id} 无法构造 XPath：${scope.schema}`)
      const nodeType = attrOf(node as SchemaNode)['node-type']
      assert.ok(
        ['sequence', 'array', 'element', 'choice', 'union', 'attr-req'].includes(nodeType ?? ''),
        `${page.id} 作用域类型异常：${scope.schema} ${nodeType}`
      )
    }
    const route = resolveWebUiPageRoute(page)
    assert.ok(route, `${page.id} 无法解析导航路由`)
    if (page.handling === 'config') {
      assert.ok(isWebUiRoute(route as string))
      assert.equal(findWebUiPageByRoute(route!)?.id, page.id)
    } else {
      assert.ok(page.route, `${page.id} existing 页面缺少路由`)
      assert.equal(route, page.route)
    }
  }
  assert.ok(scopeCount > 150)
})

test('Schema 路径转换为真实 XPath 并处理设备/vsys 名称', () => {
  const deviceVsys = schemaPathToSteps('devices.entry.vsys.entry.address', 'vsys2')
  assert.deepEqual(deviceVsys, [
    { key: 'devices' },
    { key: 'entry', name: 'localhost.localdomain' },
    { key: 'vsys' },
    { key: 'entry', name: 'vsys2' },
    { key: 'address' }
  ])
  assert.deepEqual(schemaPathToSteps('shared.log-settings.profiles', 'vsys1'), [
    { key: 'shared' },
    { key: 'log-settings' },
    { key: 'profiles' }
  ])
  assert.deepEqual(schemaPathToSteps('mgt-config.users', 'vsys1'), [
    { key: 'mgt-config' },
    { key: 'users' }
  ])
  assert.equal(schemaPathToSteps('devices.entry.vsys.entry.address.entry.ip-netmask', 'vsys1'), null)
  assert.equal(schemaPathToSteps('devices.entry.vsys.entry.rulebase.security.rules.entry', 'vsys1'), null)
  assert.equal(schemaPathToSteps('network.vlan', 'vsys1'), null)
})

test('导航树包含四个 WebUI 根分类且所有可导航页都有路由', () => {
  const groups = getMappedWebUiNavigationGroups()
  assert.deepEqual(
    groups.map((group) => group.id),
    ['policies', 'objects', 'network', 'device']
  )
  const classic = getClassicWebUiPages()
  assert.equal(classic.length, 120)
  assert.ok(classic.every((page) => page.route))
  assert.equal(new Set(classic.map((page) => page.route)).size, classic.length)
  assert.equal(getWebUiPages().filter((page) => page.handling === 'exclude').length, 12)
  assert.equal(findWebUiPage('objects/addresses')?.route, 'addresses')
  assert.equal(webUiRoute('network/interfaces'), 'webui:network/interfaces')
})
