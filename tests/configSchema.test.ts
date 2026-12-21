import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { SchemaNode } from '../src/renderer/src/lib/configSchema'
import {
  applyChoiceSelection,
  arrayKind,
  asSchemaNode,
  attrOf,
  buildXPath,
  directNavChildren,
  emptyElement,
  entrySupportsName,
  fieldLabel,
  findSchemaChild,
  flattenSchemaDescendants,
  getArrayEntrySchema,
  getArrayMemberSchema,
  initialContexts,
  isMissingNodeError,
  isSensitiveLeaf,
  isSensitiveName,
  nodeTypeOf,
  removeElementsAtPath,
  resolveSchemaPath,
  searchSchemaIndex,
  searchTargetSteps,
  serializeElement,
  setElementTextAtPath,
  stripSensitiveValues,
  summarizeEntry,
  xpathLiteral
} from '../src/renderer/src/lib/configSchema'

const schemaUrl = new URL('../src/renderer/src/assets/panos-schema.json', import.meta.url)
const rawSchema = JSON.parse(readFileSync(schemaUrl, 'utf8')) as SchemaNode
const schema = rawSchema

test('schema snapshot is self-contained and removes disambiguator suffixes', () => {
  assert.ok(schema['@attr'])
  assert.ok(schema.devices)
  assert.ok(schema.shared)
  assert.ok(schema['mgt-config'])
  const devices = asSchemaNode(schema.devices)
  const deviceEntry = devices ? asSchemaNode(devices.entry) : null
  assert.ok(deviceEntry)
  assert.equal('ike__3' in deviceEntry, false)
  const network = resolveSchemaPath(schema, [
    { key: 'devices' },
    { key: 'entry' },
    { key: 'network' }
  ])
  assert.ok(network)
  assert.equal(nodeTypeOf(network), 'sequence')
  assert.ok(findSchemaChild(network, 'ike'))
  assert.equal(findSchemaChild(network, 'ike__3'), null)
})

test('hidden/internal subtrees are absent from the shipped snapshot', () => {
  const mgmt = resolveSchemaPath(schema, [
    { key: 'devices' },
    { key: 'entry' },
    { key: 'deviceconfig' },
    { key: 'setting' },
    { key: 'management' }
  ])
  assert.ok(mgmt)
  assert.equal(findSchemaChild(mgmt, 'initcfg'), null)
})

test('initial contexts address the local device and requested vsys', () => {
  const contexts = initialContexts('vsys-custom')
  assert.equal(
    buildXPath(contexts.find((item) => item.id === 'deviceconfig')!.steps),
    "/config/devices/entry[@name='localhost.localdomain']/deviceconfig"
  )
  assert.equal(
    buildXPath(contexts.find((item) => item.id === 'network')!.steps),
    "/config/devices/entry[@name='localhost.localdomain']/network"
  )
  assert.equal(
    buildXPath(contexts.find((item) => item.id === 'vsys')!.steps),
    "/config/devices/entry[@name='localhost.localdomain']/vsys/entry[@name='vsys-custom']"
  )
  assert.equal(buildXPath(contexts.find((item) => item.id === 'shared')!.steps), '/config/shared')
  assert.equal(
    buildXPath(contexts.find((item) => item.id === 'mgt-config')!.steps),
    '/config/mgt-config'
  )
  assert.equal(initialContexts('').find((item) => item.id === 'vsys')!.steps[3].name, 'vsys1')
})

test('every requested context resolves to a real schema node', () => {
  for (const context of initialContexts('vsys1')) {
    const node = resolveSchemaPath(schema, context.steps)
    assert.ok(node, `missing schema node for ${context.id}`)
  }
})

test('choice branches resolve without a synthetic extra path segment', () => {
  const node = resolveSchemaPath(schema, [
    { key: 'devices' },
    { key: 'entry' },
    { key: 'network' },
    { key: 'interface' },
    { key: 'ethernet' },
    { key: 'entry' },
    { key: 'layer3' }
  ])
  assert.ok(node)
  assert.equal(nodeTypeOf(node), 'sequence')
  assert.ok(findSchemaChild(node, 'units'))
})

test('xpath builder escapes single and double quotes', () => {
  assert.equal(buildXPath([{ key: 'entry', name: "a'b" }]), '/config/entry[@name="a\'b"]')
  assert.equal(xpathLiteral("a'b\"c"), `concat('a', "'", 'b"c')`)
  assert.equal(
    buildXPath([
      { key: 'devices' },
      { key: 'entry', name: 'localhost.localdomain' },
      { key: 'vsys' },
      { key: 'entry', name: "o'brien" }
    ]),
    `/config/devices/entry[@name='localhost.localdomain']/vsys/entry[@name="o'brien"]`
  )
})

test('field label precedence follows field label, help string, then key', () => {
  assert.equal(
    fieldLabel(
      {
        '@attr': {
          'uiHint-fieldLabel': 'Friendly name',
          'help-string': 'Long description'
        }
      },
      'node-key'
    ),
    'Friendly name'
  )
  assert.equal(fieldLabel({ '@attr': { 'help-string': 'Only help' } }, 'node-key'), 'Only help')
  assert.equal(fieldLabel({ '@attr': {} }, 'node-key'), 'node-key')
  assert.equal(fieldLabel({ '@attr': { name: 'afi' } }, 'choice'), 'choice')
})

test('sensitive detection covers encrypt flags, passwords and hashes without hiding labels', () => {
  const encryptAttr = attrOf({
    '@attr': { 'node-type': 'element', type: 'string', encrypt: 'yes' }
  })
  assert.equal(isSensitiveLeaf('any-name', encryptAttr), true)
  assert.equal(isSensitiveLeaf('bind-password', { type: 'string' }), true)
  assert.equal(isSensitiveLeaf('phash', { type: 'string' }), true)
  assert.equal(isSensitiveLeaf('password-label', { type: 'string' }), false)
  assert.equal(isSensitiveLeaf('credential-block-page', { type: 'string' }), false)
  assert.equal(isSensitiveLeaf('save-user-credentials', { type: 'enum' }), false)
  assert.equal(isSensitiveLeaf('password-change-on-first-login', { type: 'bool' }), false)
  assert.equal(isSensitiveName('api-key'), true)
  assert.equal(isSensitiveName('public-key-description'), false)
})

test('sensitive values are blanked in the render tree, not just hidden by CSS', () => {
  const leaf = emptyElement('bind-password')
  leaf.text = 'do-not-render-this'
  stripSensitiveValues(leaf, {
    '@attr': { 'node-type': 'element', type: 'string', encrypt: 'yes' }
  } as SchemaNode)
  assert.equal(leaf.text, '')

  const label = emptyElement('password-label')
  label.text = 'Password'
  stripSensitiveValues(label, { '@attr': { 'node-type': 'element', type: 'string' } } as SchemaNode)
  assert.equal(label.text, 'Password')
})

test('entry summaries expose key fields but never sensitive leaves', () => {
  const ldapEntry = resolveSchemaPath(schema, [
    { key: 'shared' },
    { key: 'server-profile' },
    { key: 'ldap' },
    { key: 'entry' }
  ])
  assert.ok(ldapEntry)
  const entry = emptyElement('entry', { name: 'corp' })
  const bindDn = emptyElement('bind-dn')
  bindDn.text = 'cn=admin,dc=example,dc=com'
  const bindPassword = emptyElement('bind-password')
  bindPassword.text = 'super-secret-value'
  entry.children = [bindDn, bindPassword]
  const summary = summarizeEntry(ldapEntry, entry, 5)
  assert.ok(summary.some((item) => item.value === bindDn.text))
  assert.equal(summary.some((item) => item.value === bindPassword.text), false)

  const addressEntry = resolveSchemaPath(schema, [
    { key: 'devices' },
    { key: 'entry' },
    { key: 'vsys' },
    { key: 'entry' },
    { key: 'address' },
    { key: 'entry' }
  ])
  assert.ok(addressEntry)
  const address = emptyElement('entry', { name: 'web' })
  const netmask = emptyElement('ip-netmask')
  netmask.text = '10.0.0.0/24'
  address.children = [netmask]
  const addressSummary = summarizeEntry(addressEntry, address, 5)
  assert.ok(addressSummary.some((item) => item.value === '10.0.0.0/24'))
})

test('array schema helpers distinguish entry and member arrays', () => {
  const vsys = resolveSchemaPath(schema, [
    { key: 'devices' },
    { key: 'entry' },
    { key: 'vsys' },
    { key: 'entry' }
  ])
  assert.ok(vsys)
  const address = findSchemaChild(vsys, 'address')
  assert.ok(address)
  assert.equal(arrayKind(address), 'entry')
  const entry = getArrayEntrySchema(address)
  assert.ok(entry)
  assert.ok(getArrayMemberSchema(address) === null)
  assert.ok(asSchemaNode(entry.choice))

  const from = resolveSchemaPath(schema, [
    { key: 'devices' },
    { key: 'entry' },
    { key: 'vsys' },
    { key: 'entry' },
    { key: 'rulebase' },
    { key: 'security' },
    { key: 'rules' },
    { key: 'entry' },
    { key: 'from' }
  ])
  assert.ok(from)
  assert.equal(arrayKind(from), 'member')

  const ruleFrom = from
  assert.ok(getArrayMemberSchema(ruleFrom))
})

test('search index marks fields under array entries as needing a selected entry', () => {
  const vsys = resolveSchemaPath(schema, [
    { key: 'devices' },
    { key: 'entry' },
    { key: 'vsys' },
    { key: 'entry' }
  ])
  assert.ok(vsys)
  const index = flattenSchemaDescendants(vsys)
  const ipNetmask = index.find(
    (item) => item.key === 'ip-netmask' && item.steps[0] === 'address'
  )
  assert.ok(ipNetmask)
  assert.deepEqual(searchTargetSteps(ipNetmask), ['address'])
  assert.ok(ipNetmask.blockedAt >= 0)
  assert.deepEqual(
    searchTargetSteps(index.find((item) => item.key === 'address' && item.steps.length === 1)!),
    ['address']
  )
  const results = searchSchemaIndex(index, 'ip-netmask', 20)
  assert.ok(results.length > 0)
  assert.ok(results.some((item) => item.key === 'ip-netmask' && item.steps[0] === 'address'))
})

test('direct navigation lists choice branches but not artificial array entry nodes', () => {
  const network = resolveSchemaPath(schema, [
    { key: 'devices' },
    { key: 'entry' },
    { key: 'network' }
  ])
  assert.ok(network)
  const children = directNavChildren(network)
  assert.ok(children.some((child) => child.key === 'ike'))
  assert.ok(children.every((child) => child.key !== 'entry' && child.key !== 'member'))
  const interfaceNode = findSchemaChild(network, 'interface')
  assert.ok(interfaceNode)
  const ethernet = findSchemaChild(interfaceNode, 'ethernet')
  assert.ok(ethernet)
  const entry = findSchemaChild(ethernet, 'entry')
  assert.ok(entry)
  const branches = directNavChildren(entry)
  assert.ok(branches.some((child) => child.key === 'layer3' && child.viaChoice))
})

test('XML element helpers build, edit, remove and choose branches in place', () => {
  const root = emptyElement('source')
  root.children = [emptyElement('member'), emptyElement('member')]
  root.children[0].text = 'any'

  setElementTextAtPath(root, ['member'], '10.0.0.0/8')
  assert.equal(root.children[0].text, '10.0.0.0/8')

  setElementTextAtPath(root, ['nested', 'leaf'], 'value')
  assert.equal(root.children[2].tag, 'nested')
  assert.equal(root.children[2].children[0].text, 'value')
  assert.equal(removeElementsAtPath(root, ['nested']), true)
  assert.equal(root.children.length, 2)

  const choiceRoot = emptyElement('entry')
  choiceRoot.children = [emptyElement('layer3'), emptyElement('layer2')]
  applyChoiceSelection(choiceRoot, [], ['layer2', 'layer3', 'tap'], 'tap')
  assert.deepEqual(choiceRoot.children.map((child) => child.tag), ['tap'])
  applyChoiceSelection(choiceRoot, [], ['layer2', 'layer3', 'tap'], 'layer2')
  assert.deepEqual(choiceRoot.children.map((child) => child.tag), ['layer2'])
  applyChoiceSelection(choiceRoot, [], ['layer2', 'layer3', 'tap'], null)
  assert.deepEqual(choiceRoot.children.map((child) => child.tag), [])
})

test('serialization escapes text and attributes', () => {
  const root = emptyElement('entry', { name: 'a&"b' })
  root.children = [emptyElement('description')]
  root.children[0].text = '<x> & y'
  assert.equal(
    serializeElement(root),
    '<entry name="a&amp;&quot;b"><description>&lt;x&gt; &amp; y</description></entry>'
  )
  assert.equal(serializeElement(emptyElement('empty')), '<empty/>')
})

test('missing-node API errors are recognized from error codes and messages', () => {
  assert.equal(isMissingNodeError({ code: 'NOT_FOUND', message: 'x' }), true)
  assert.equal(isMissingNodeError(new Error('Object does not exist')), true)
  assert.equal(isMissingNodeError(new Error('Invalid credentials')), false)
})

test('schema navigation handles entries with no name attribute', () => {
  const entrySchema = resolveSchemaPath(schema, [
    { key: 'predefined' },
    { key: 'motd' },
    { key: 'entry' }
  ])
  assert.ok(entrySchema)
  assert.equal(entrySupportsName(entrySchema), false)
})
