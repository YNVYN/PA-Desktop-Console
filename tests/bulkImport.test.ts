import test from 'node:test'
import assert from 'node:assert/strict'
import schemaJson from '../src/renderer/src/assets/panos-schema.json'
import { asSchemaNode, type SchemaNode, type XmlElement } from '../src/renderer/src/lib/configSchema'
import { findWebUiPage, getWebUiPages } from '../src/renderer/src/lib/webuiConfig'
import {
  BulkImportError,
  type BulkImportErrorCode,
  buildBulkImportExample,
  bulkImportErrorMessage,
  describeBulkScope,
  flattenBulkEntriesToCsv,
  isLegacyXmlBulkImportInput,
  parseBulkEntries,
  parseCsvEntries,
  parseCsvTable,
  resolveScopeEntrySchema,
  resolveBulkImportPage,
  serializeBulkEntry,
  summarizeScopeFields
} from '../src/renderer/src/lib/bulkImport'

const schemaRoot = asSchemaNode(schemaJson as unknown as Record<string, unknown>) as SchemaNode

function errorCode(fn: () => unknown): string {
  try {
    fn()
  } catch (error) {
    if (error instanceof BulkImportError) return error.code
    throw error
  }
  return 'none'
}

function bulkError(fn: () => unknown): BulkImportError {
  try {
    fn()
  } catch (error) {
    if (error instanceof BulkImportError) return error
    throw error
  }
  throw new Error('Expected a BulkImportError')
}

function entrySchemaFor(pageId: string, scopeIndex = 0, vsys = 'vsys1'): SchemaNode {
  const page = findWebUiPage(pageId)
  const scope = page?.scopes?.[scopeIndex]
  assert.ok(scope, `${pageId} has no scope at index ${scopeIndex}`)
  const entryNode = resolveScopeEntrySchema(schemaRoot, scope, vsys)
  assert.ok(entryNode, `${pageId} scope ${scopeIndex} has no entry schema`)
  return entryNode
}

/**
 * Formatting-independent XML comparison: element order among distinct fields
 * is not semantically significant, but array entries (same tag) stay ordered.
 */
function canonicalXml(element: XmlElement): string {
  const attrs = Object.entries(element.attributes)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => ` ${key}=${JSON.stringify(value)}`)
    .join('')
  if (element.children.length === 0) return `<${element.tag}${attrs}>${element.text}</${element.tag}>`
  const children = element.children
    .map((child, index) => ({ tag: child.tag, index, canonical: canonicalXml(child) }))
    .sort((left, right) => left.tag.localeCompare(right.tag) || left.index - right.index)
    .map((child) => child.canonical)
  return `<${element.tag}${attrs}>{${children.join('')}}</${element.tag}>`
}

function exampleFor(pageId: string, scopeIndex = 0) {
  const page = findWebUiPage(pageId)
  const scope = page?.scopes?.[scopeIndex]
  assert.ok(scope, `${pageId} has no scope at index ${scopeIndex}`)
  return buildBulkImportExample({
    pageId,
    scope,
    vsys: 'vsys1',
    isEnglish: true,
    schemaRoot
  })
}

test('classic Objects/Policies routes resolve to their bulk import page', () => {
  assert.equal(resolveBulkImportPage('addresses')?.pageId, 'objects/addresses')
  assert.equal(resolveBulkImportPage('addressGroups')?.pageId, 'objects/address-groups')
  assert.equal(resolveBulkImportPage('serviceGroups')?.pageId, 'objects/service-groups')
  assert.equal(resolveBulkImportPage('webui:objects/application-filters')?.pageId, 'objects/application-filters')
  assert.equal(resolveBulkImportPage('webui:policies/security-rulebase')?.pageId, 'policies/security-rulebase')
  assert.equal(resolveBulkImportPage('webui:objects/sdwan/sdwan-profile')?.pageId, 'objects/sdwan/sdwan-profile')
  assert.equal(resolveBulkImportPage('dashboard'), null)
  assert.equal(resolveBulkImportPage('webui:network/interfaces'), null)
  assert.equal(resolveBulkImportPage('webui:device/setup'), null)
})

test('scope collection XPath follows the page schema, including shared and secondary scopes', () => {
  const security = findWebUiPage('policies/security-rulebase')
  assert.ok(security?.scopes?.length === 2)
  assert.equal(
    describeBulkScope(security.scopes[0], 'vsys2').xpath,
    "/config/devices/entry[@name='localhost.localdomain']/vsys/entry[@name='vsys2']/rulebase/security/rules"
  )
  assert.equal(
    describeBulkScope(security.scopes[1], 'vsys2').xpath,
    "/config/devices/entry[@name='localhost.localdomain']/vsys/entry[@name='vsys2']/rulebase/default-security-rules/rules"
  )
  const applications = findWebUiPage('objects/applications')
  assert.ok(applications?.scopes && applications.scopes.length === 4)
  assert.equal(describeBulkScope(applications.scopes[2], 'vsys1').xpath, '/config/shared/override/application')
  assert.equal(describeBulkScope(applications.scopes[3], 'vsys1').xpath, '/config/shared/alg-override/application')
})

test('parseBulkEntries accepts the entries wrapper, a single entry, XML declarations and comments', () => {
  const entries = parseBulkEntries(`<?xml version="1.0"?>
  <!-- example fragment -->
  <entries>
    <entry name=" web-1 " location="shared">
      <ip-netmask>10.0.0.0/24</ip-netmask>
      <unknown-field foo="bar"><nested>value &amp; more</nested></unknown-field>
    </entry>
    <entry name="web-2"><fqdn><![CDATA[example.com]]></fqdn></entry>
  </entries>`)
  assert.equal(entries.length, 2)
  assert.deepEqual(entries.map((entry) => entry.attributes.name), ['web-1', 'web-2'])
  assert.equal(entries[0].attributes.location, 'shared')
  const serialized = serializeBulkEntry(entries[0])
  assert.ok(serialized.includes('<unknown-field foo="bar"><nested>value &amp; more</nested></unknown-field>'))
  assert.ok(serialized.includes('name="web-1"'))

  const single = parseBulkEntries('<entry name="only-one"><ip-netmask>192.0.2.1</ip-netmask></entry>')
  assert.equal(single.length, 1)
  assert.equal(single[0].tag, 'entry')
})

test('parseBulkEntries rejects malformed XML, DOCTYPE/ENTITY, missing/duplicate names and bad roots', () => {
  assert.equal(errorCode(() => parseBulkEntries('   ')), 'empty')
  assert.equal(errorCode(() => parseBulkEntries('<entries><entry name="a"></entries>')), 'malformed')
  assert.equal(errorCode(() => parseBulkEntries('<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><entries><entry name="a"/></entries>')), 'doctype')
  assert.equal(errorCode(() => parseBulkEntries('<!ENTITY xxe "boom"><entries><entry name="a"/></entries>')), 'doctype')
  assert.equal(errorCode(() => parseBulkEntries('<entries><entry name="a"/><entry name="a"/></entries>')), 'duplicate-name')
  assert.equal(errorCode(() => parseBulkEntries('<entries><entry name="A"/><entry name="a"/></entries>')), 'duplicate-name')
  assert.equal(errorCode(() => parseBulkEntries('<entries><entry name="a"/><entry><x>1</x></entry></entries>')), 'entry-name')
  assert.equal(errorCode(() => parseBulkEntries('<entries><entry name=" "/></entries>')), 'entry-name')
  assert.equal(errorCode(() => parseBulkEntries('<entries><not-an-entry/></entries>')), 'root')
  assert.equal(errorCode(() => parseBulkEntries('<entries/>')), 'no-entries')
  assert.equal(errorCode(() => parseBulkEntries('<entry name="a"/><entry name="b"/>')), 'root')
  assert.equal(errorCode(() => parseBulkEntries('<entries>text<entry name="a"/></entries>')), 'root')
  assert.equal(errorCode(() => parseBulkEntries('<address><entry name="a"/></address>')), 'root')
})

test('every Objects/Policies scope produces a parseable page/scope-specific example', () => {
  let count = 0
  for (const page of getWebUiPages()) {
    if (!page.id.startsWith('objects/') && !page.id.startsWith('policies/')) continue
    for (const scope of page.scopes ?? []) {
      count += 1
      const example = buildBulkImportExample({
        pageId: page.id,
        scope,
        vsys: 'vsys1',
        isEnglish: true,
        schemaRoot
      })
      const entries = parseBulkEntries(example.xml)
      assert.ok(entries.length > 0, `${page.id} / ${scope.label} produced no entries`)
      assert.ok(entries.every((entry) => Boolean(entry.attributes.name)), `${page.id} / ${scope.label} is missing an entry name`)
      assert.ok(example.fields.required.length >= 0, `${page.id} / ${scope.label} has no field summary`)
      assert.ok(!example.xml.includes('-----BEGIN '), `${page.id} / ${scope.label} must not contain key material`)
    }
  }
  assert.equal(count, 52)
})

test('common examples are curated and explain required vs optional fields', () => {
  const addressPage = findWebUiPage('objects/addresses')
  assert.ok(addressPage?.scopes?.[0])
  const address = buildBulkImportExample({
    pageId: 'objects/addresses',
    scope: addressPage.scopes[0],
    vsys: 'vsys1',
    isEnglish: true,
    schemaRoot
  })
  assert.equal(address.source, 'curated')
  assert.ok(address.xml.includes('example-web-server'))
  assert.ok(address.xml.includes('<ip-netmask>10.0.0.10/32</ip-netmask>'))
  assert.deepEqual(address.fields.required, ['ip-netmask | ip-range | ip-wildcard | fqdn'])
  assert.ok(address.fields.optional.includes('description'))

  const securityPage = findWebUiPage('policies/security-rulebase')
  assert.ok(securityPage?.scopes && securityPage.scopes.length === 2)
  const security = buildBulkImportExample({
    pageId: 'policies/security-rulebase',
    scope: securityPage.scopes[0],
    vsys: 'vsys1',
    isEnglish: true,
    schemaRoot
  })
  assert.equal(security.source, 'curated')
  assert.ok(security.xml.includes('<action>allow</action>'))
  assert.ok(security.xml.includes('<application><member>web-browsing</member></application>'))
  assert.ok(security.fields.required.includes('action'))
  assert.ok(security.fields.optional.includes('log-setting'))

  const defaultRules = buildBulkImportExample({
    pageId: 'policies/security-rulebase',
    scope: securityPage.scopes[1],
    vsys: 'vsys1',
    isEnglish: true,
    schemaRoot
  })
  assert.notEqual(defaultRules.xml, security.xml)
  assert.ok(defaultRules.xml.includes('<action>allow</action>'))
  assert.deepEqual(defaultRules.fields.required, ['action'])
})

test('schema-based fallback generates required fields for scopes without a curated example', () => {
  const page = findWebUiPage('policies/qos-rulebase')
  assert.ok(page?.scopes?.[0])
  const example = buildBulkImportExample({
    pageId: 'policies/qos-rulebase',
    scope: page.scopes[0],
    vsys: 'vsys1',
    isEnglish: true,
    schemaRoot
  })
  assert.equal(example.source, 'schema')
  const entries = parseBulkEntries(example.xml)
  assert.equal(entries.length, 2)
  const tags = entries[0].children.map((child) => child.tag)
  for (const required of ['from', 'to', 'source', 'destination', 'service', 'application', 'action']) {
    assert.ok(tags.includes(required), `QoS example is missing required field ${required}`)
  }
  assert.ok(entries[0].children.find((child) => child.tag === 'action')?.children.length)
})

test('summarizeScopeFields lists required and optional top-level schema fields', () => {
  const page = findWebUiPage('objects/services')
  assert.ok(page?.scopes?.[0])
  const entrySchema = resolveScopeEntrySchema(schemaRoot, page.scopes[0], 'vsys1')
  assert.ok(entrySchema)
  const summary = summarizeScopeFields(entrySchema)
  assert.ok(summary.required.includes('protocol'))
  assert.ok(summary.optional.includes('description'))
  assert.ok(summary.optional.includes('tag'))
})

function xmlChild(element: XmlElement, tag: string): XmlElement {
  const child = element.children.find((candidate) => candidate.tag === tag)
  assert.ok(child, `missing <${tag}> under <${element.tag}>`)
  return child
}

/* -------------------------------------------------------------------------- */
/* CSV parsing                                                                */
/* -------------------------------------------------------------------------- */

test('parseCsvTable handles RFC 4180 quoting, CRLF, BOM, trailing newlines and blank rows', () => {
  const table = parseCsvTable(
    '\uFEFFname,description\r\n"web, one","line 1\nline 2"\r\n"say ""hi""","a,b"\r\n\r\nlast,plain\r\n'
  )
  assert.deepEqual(table.header, ['name', 'description'])
  assert.deepEqual(table.rows.map((row) => row.row), [2, 3, 5])
  assert.deepEqual(table.rows[0].cells, ['web, one', 'line 1\nline 2'])
  assert.deepEqual(table.rows[1].cells, ['say "hi"', 'a,b'])
  assert.deepEqual(table.rows[2].cells, ['last', 'plain'])

  const shorter = parseCsvTable('name,description,extra\nonly-name\n')
  assert.deepEqual(shorter.rows[0].cells, ['only-name'])
})

test('parseCsvTable rejects malformed quoting, bad headers and oversized rows with context', () => {
  assert.equal(errorCode(() => parseCsvTable('')), 'empty')
  assert.equal(errorCode(() => parseCsvTable('  \n\n')), 'empty')
  assert.equal(errorCode(() => parseCsvTable('name,description\n"unclosed')), 'csv-syntax')
  assert.equal(errorCode(() => parseCsvTable('name\nfoo"bar')), 'csv-syntax')
  assert.equal(errorCode(() => parseCsvTable('name\n"foo"x')), 'csv-syntax')
  assert.equal(errorCode(() => parseCsvTable('name,\nfoo,bar')), 'invalid-column')
  assert.equal(errorCode(() => parseCsvTable('name,name\nfoo,bar')), 'duplicate-column')
  const width = bulkError(() => parseCsvTable('name,description\nfoo,bar,baz'))
  assert.equal(width.code, 'row-width')
  assert.equal(width.row, 2)
  assert.match(width.detail ?? '', /Row 2/)
})

test('parseCsvEntries builds address entries from choice branches and member lists', () => {
  const entryNode = entrySchemaFor('objects/addresses')
  const entries = parseCsvEntries(
    [
      'name,ip-netmask,description,tag',
      'web-1,10.0.0.10/32,"Web, server",web; prod',
      'web-2,10.0.0.20/32,,"web\\;prod;ops"'
    ].join('\n'),
    entryNode
  )
  assert.equal(entries.length, 2)
  assert.deepEqual(entries.map((entry) => entry.attributes.name), ['web-1', 'web-2'])
  assert.deepEqual(entries[0].children.map((child) => child.tag), ['ip-netmask', 'description', 'tag'])
  assert.equal(xmlChild(entries[0], 'ip-netmask').text, '10.0.0.10/32')
  assert.equal(xmlChild(entries[0], 'description').text, 'Web, server')
  assert.deepEqual(xmlChild(entries[0], 'tag').children.map((child) => child.text), ['web', 'prod'])
  // Empty cells are omitted, semicolons can be escaped, and items are trimmed.
  assert.deepEqual(entries[1].children.map((child) => child.tag), ['ip-netmask', 'tag'])
  assert.deepEqual(xmlChild(entries[1], 'tag').children.map((child) => child.text), ['web;prod', 'ops'])
  assert.ok(serializeBulkEntry(entries[1]).includes('<member>web;prod</member>'))
})

test('parseCsvEntries maps indexed arrays of entries and nested names', () => {
  const virusNode = entrySchemaFor('objects/security-profiles/antivirus')
  const [antivirus] = parseCsvEntries(
    [
      'name,description,decoder[0].@name,decoder[0].action,decoder[0].wildfire-action,decoder[1].@name,decoder[1].action',
      'av,Profile,http,default,alert,smtp,reset-both'
    ].join('\n'),
    virusNode
  )
  const decoder = xmlChild(antivirus, 'decoder')
  assert.deepEqual(decoder.children.map((entry) => entry.attributes.name), ['http', 'smtp'])
  assert.deepEqual(
    decoder.children[0].children.map((child) => [child.tag, child.text]),
    [['action', 'default'], ['wildfire-action', 'alert']]
  )
  assert.equal(xmlChild(decoder.children[1], 'action').text, 'reset-both')

  // Indexes may be declared out of order; entries are still emitted in index order.
  const [reordered] = parseCsvEntries(
    [
      'name,decoder[1].@name,decoder[1].action,decoder[0].@name,decoder[0].action',
      'av,smtp,default,http,default'
    ].join('\n'),
    virusNode
  )
  const reorderedDecoder = xmlChild(reordered, 'decoder')
  assert.deepEqual(reorderedDecoder.children.map((entry) => entry.attributes.name), ['http', 'smtp'])

  const logNode = entrySchemaFor('objects/log-forwarding')
  const [log] = parseCsvEntries(
    [
      'name,match-list[0].@name,match-list[0].log-type,match-list[0].send-syslog',
      'example-log,traffic,traffic,example-syslog;other-syslog'
    ].join('\n'),
    logNode
  )
  const match = xmlChild(xmlChild(log, 'match-list'), 'entry')
  assert.equal(match.attributes.name, 'traffic')
  assert.equal(xmlChild(match, 'log-type').text, 'traffic')
  assert.deepEqual(xmlChild(match, 'send-syslog').children.map((member) => member.text), [
    'example-syslog',
    'other-syslog'
  ])
})

test('parseCsvEntries rejects unknown columns, bad headers/names and row-width errors', () => {
  const address = entrySchemaFor('objects/addresses')
  assert.equal(errorCode(() => parseCsvEntries('name,unknown-field\nweb,value', address)), 'unknown-column')
  assert.equal(errorCode(() => parseCsvEntries('ip-netmask\n10.0.0.1/32', address)), 'missing-name')
  assert.equal(errorCode(() => parseCsvEntries('name,description,description\nweb,a,b', address)), 'duplicate-column')
  assert.equal(errorCode(() => parseCsvEntries('name,,description\nweb,x,y', address)), 'invalid-column')
  assert.equal(errorCode(() => parseCsvEntries('name,description\n,desc', address)), 'entry-name')
  assert.equal(errorCode(() => parseCsvEntries('name,description\nweb,a\nweb,b', address)), 'duplicate-name')
  assert.equal(errorCode(() => parseCsvEntries('name,description\nWeb,a\nweb,b', address)), 'duplicate-name')
  assert.equal(errorCode(() => parseCsvEntries('name,description\nweb,a,b', address)), 'row-width')
  assert.equal(errorCode(() => parseCsvEntries('name,description\n', address)), 'no-entries')
  assert.equal(errorCode(() => parseCsvEntries('name,description', address)), 'no-entries')
  assert.equal(errorCode(() => parseCsvEntries('', address)), 'empty')
  assert.equal(errorCode(() => parseCsvEntries('name\nweb', null)), 'schema-unavailable')

  const nameError = bulkError(() => parseCsvEntries('name,description\n,desc', address))
  assert.equal(nameError.row, 2)
  assert.equal(nameError.column, 'name')
  const unknown = bulkError(() => parseCsvEntries('name,unknown-field\nweb,value', address))
  assert.equal(unknown.column, 'unknown-field')
  assert.match(unknown.detail ?? '', /unknown-field/)
})

test('parseCsvEntries rejects conflicting branches, bad container paths and bad indexes', () => {
  const address = entrySchemaFor('objects/addresses')
  const conflict = bulkError(() =>
    parseCsvEntries('name,ip-netmask,fqdn\nweb,10.0.0.1/32,example.com', address)
  )
  assert.equal(conflict.code, 'branch-conflict')
  assert.equal(conflict.row, 2)
  assert.match(conflict.detail ?? '', /ip-netmask/)
  assert.match(conflict.detail ?? '', /fqdn/)
  // An empty branch cell does not select or conflict with anything.
  const single = parseCsvEntries('name,ip-netmask,fqdn\nweb,10.0.0.1/32,', address)
  assert.deepEqual(single[0].children.map((child) => child.tag), ['ip-netmask'])

  const service = entrySchemaFor('objects/services')
  assert.equal(
    errorCode(() => parseCsvEntries('name,protocol.tcp.port,protocol.udp.port\nsvc,80,53', service)),
    'branch-conflict'
  )
  const multi = parseCsvEntries('name,protocol.tcp.port,protocol.tcp.source-port\nsvc,80,1024', service)
  const tcp = xmlChild(xmlChild(multi[0], 'protocol'), 'tcp')
  assert.equal(xmlChild(tcp, 'port').text, '80')
  assert.equal(xmlChild(tcp, 'source-port').text, '1024')
  assert.equal(errorCode(() => parseCsvEntries('name,protocol\nsvc,x', service)), 'invalid-column')

  const virus = entrySchemaFor('objects/security-profiles/antivirus')
  assert.equal(errorCode(() => parseCsvEntries('name,decoder.action\nav,default', virus)), 'array-index')
  assert.equal(errorCode(() => parseCsvEntries('name,decoder[0].action\nav,default', virus)), 'nested-name')
  const rule = entrySchemaFor('policies/security-rulebase')
  assert.equal(errorCode(() => parseCsvEntries('name,from[0]\nrule,trust', rule)), 'array-index')
  assert.equal(errorCode(() => parseCsvEntries('name,from[x]\nrule,trust', rule)), 'array-index')
  assert.equal(errorCode(() => parseCsvEntries('name,description[0]\nweb,x', address)), 'array-index')
  assert.equal(errorCode(() => parseCsvEntries('name,rules[0].@name\nrule,x', rule)), 'unknown-column')

  const gap = bulkError(() =>
    parseCsvEntries(
      'name,decoder[0].@name,decoder[0].action,decoder[2].@name,decoder[2].action\nav,a,default,c,default',
      virus
    )
  )
  assert.equal(gap.code, 'array-index')
  assert.match(gap.detail ?? '', /index 1/)
  assert.equal(
    errorCode(() => parseCsvEntries('name,decoder[1].@name,decoder[1].action\nav,a,default', virus)),
    'array-index'
  )
  assert.equal(
    errorCode(() => parseCsvEntries('name,decoder[0].@name,decoder[1].@name\nav,http,HTTP', virus)),
    'duplicate-name'
  )
})

test('CSV presence columns emit empty branches and reject non-truthy values', () => {
  const spyware = entrySchemaFor('objects/security-profiles/anti-spyware')
  const [entry] = parseCsvEntries('name,rules[0].@name,rules[0].action.default\nprofile,rule-1,yes', spyware)
  const defaultBranch = xmlChild(xmlChild(xmlChild(xmlChild(entry, 'rules'), 'entry'), 'action'), 'default')
  assert.equal(defaultBranch.text, '')
  assert.equal(defaultBranch.children.length, 0)

  const bad = bulkError(() => parseCsvEntries('name,rules[0].@name,rules[0].action.default\nprofile,rule-1,no', spyware))
  assert.equal(bad.code, 'invalid-value')
  assert.equal(bad.row, 2)
  assert.equal(bad.column, 'rules[0].action.default')

  const [blocked] = parseCsvEntries('name,rules[0].@name,rules[0].action.block-ip.track-by\nprofile,rule-1,source', spyware)
  const blockedAction = xmlChild(xmlChild(xmlChild(blocked, 'rules'), 'entry'), 'action')
  assert.equal(xmlChild(xmlChild(blockedAction, 'block-ip'), 'track-by').text, 'source')

  // `yes` is ordinary text for a boolean leaf, not a presence marker.
  const rule = entrySchemaFor('policies/security-rulebase')
  const [ruleEntry] = parseCsvEntries('name,negate-source\nrule,yes', rule)
  assert.equal(xmlChild(ruleEntry, 'negate-source').text, 'yes')
})

/* -------------------------------------------------------------------------- */
/* CSV examples and flattening                                                */
/* -------------------------------------------------------------------------- */

test('CSV examples round-trip every Objects/Policies scope', () => {
  let count = 0
  for (const page of getWebUiPages()) {
    if (!page.id.startsWith('objects/') && !page.id.startsWith('policies/')) continue
    for (const scope of page.scopes ?? []) {
      count += 1
      const example = buildBulkImportExample({
        pageId: page.id,
        scope,
        vsys: 'vsys1',
        isEnglish: true,
        schemaRoot
      })
      const entryNode = resolveScopeEntrySchema(schemaRoot, scope, 'vsys1')
      assert.ok(entryNode, `${page.id} / ${scope.label} has no entry schema`)
      assert.ok(example.csv, `${page.id} / ${scope.label} produced no CSV example`)
      assert.equal(example.csv.split('\n')[0]?.split(',')[0], 'name', `${page.id} / ${scope.label} CSV must start with name`)

      const fromXml = parseBulkEntries(example.xml)
      const fromCsv = parseCsvEntries(example.csv, entryNode)
      assert.deepEqual(
        fromCsv.map(canonicalXml).sort(),
        fromXml.map(canonicalXml).sort(),
        `${page.id} / ${scope.label} CSV did not reproduce the XML entries`
      )
      assert.equal(
        flattenBulkEntriesToCsv(fromCsv, entryNode),
        example.csv,
        `${page.id} / ${scope.label} CSV is not stable after parsing`
      )
    }
  }
  assert.equal(count, 52)
})

test('curated CSV examples cover lists, indexed arrays and nested entries', () => {
  const address = exampleFor('objects/addresses')
  assert.equal(address.source, 'curated')
  assert.equal(
    address.csv,
    [
      'name,ip-netmask,description,tag',
      'example-web-server,10.0.0.10/32,Example web server,web',
      'example-db-server,10.0.0.20/32,Example database server'
    ].join('\n')
  )
  assert.equal(
    exampleFor('objects/address-groups').csv,
    [
      'name,static,description,dynamic.filter',
      'example-web-servers,example-web-server;example-web-server-2,Example static address group',
      'example-tagged-servers,,,tag example'
    ].join('\n')
  )
  assert.equal(
    exampleFor('objects/services').csv,
    [
      'name,protocol.tcp.port,description,protocol.udp.port',
      'example-web-8080,8080,Example TCP service',
      'example-dns-udp,,,53'
    ].join('\n')
  )

  const security = exampleFor('policies/security-rulebase')
  assert.ok(security.csv.includes('from,to,source,destination,service,application,action'))
  assert.ok(
    security.csv.includes(
      'example-allow-web,trust,untrust,any,any,application-default,web-browsing,allow,Example security rule'
    )
  )
  const antivirus = exampleFor('objects/security-profiles/antivirus')
  assert.ok(antivirus.csv.includes('decoder[0].@name'))
  assert.ok(antivirus.csv.includes('example-antivirus,Example antivirus profile,http,default,smtp,default'))
  const logForwarding = exampleFor('objects/log-forwarding')
  assert.ok(logForwarding.csv.includes('match-list[0].@name'))
  assert.ok(
    logForwarding.csv.includes(
      'example-log-forwarding,Example log forwarding profile,traffic,traffic,(action eq allow),example-syslog'
    )
  )
  // The PBF `from` field is a choice; the curated sample uses its zone branch.
  assert.ok(exampleFor('policies/pbf-rulebase').csv.includes('from.zone'))
})

test('flattenBulkEntriesToCsv quotes special characters and round-trips member lists', () => {
  const address = entrySchemaFor('objects/addresses')
  const entries = parseBulkEntries(`<entries>
  <entry name="quoted-entry">
    <ip-netmask>10.0.0.1/32</ip-netmask>
    <description>Line one
Line two, "quoted"</description>
    <tag><member>a;b</member><member>c\\d</member></tag>
  </entry>
  <entry name="second-entry">
    <fqdn>example.com</fqdn>
  </entry>
</entries>`)
  const csv = flattenBulkEntriesToCsv(entries, address)
  const table = parseCsvTable(csv)
  assert.deepEqual(table.header, ['name', 'ip-netmask', 'description', 'tag', 'fqdn'])
  assert.equal(table.rows.length, 2)
  assert.equal(table.rows[0].cells[2], 'Line one\nLine two, "quoted"')
  assert.equal(table.rows[0].cells[3], 'a\\;b;c\\\\d')
  assert.deepEqual(table.rows[1].cells, ['second-entry', '', '', '', 'example.com'])

  const roundTripped = parseCsvEntries(csv, address)
  assert.equal(xmlChild(roundTripped[0], 'description').text, 'Line one\nLine two, "quoted"')
  assert.deepEqual(xmlChild(roundTripped[0], 'tag').children.map((member) => member.text), ['a;b', 'c\\d'])
  assert.equal(xmlChild(roundTripped[1], 'fqdn').text, 'example.com')
})

test('bulkImportErrorMessage formats every error code and the legacy XML detector is exported', () => {
  const codes: BulkImportErrorCode[] = [
    'empty',
    'doctype',
    'malformed',
    'root',
    'no-entries',
    'entry-name',
    'duplicate-name',
    'csv-syntax',
    'missing-name',
    'duplicate-column',
    'unknown-column',
    'invalid-column',
    'row-width',
    'schema-unavailable',
    'branch-conflict',
    'array-index',
    'invalid-value',
    'nested-name'
  ]
  for (const code of codes) {
    const error = new BulkImportError(code, 'detail')
    assert.ok(bulkImportErrorMessage(error, true).length > 0, code)
    assert.ok(bulkImportErrorMessage(error, false).length > 0, code)
  }
  const unknown = bulkError(() => parseCsvEntries('name,bogus\nweb,x', entrySchemaFor('objects/addresses')))
  assert.match(bulkImportErrorMessage(unknown, true), /Column "bogus"/)
  assert.match(bulkImportErrorMessage(unknown, false), /CSV/)
  assert.equal(bulkImportErrorMessage(new Error('boom'), true), 'boom')

  assert.equal(isLegacyXmlBulkImportInput('\uFEFF  <entries></entries>'), true)
  assert.equal(isLegacyXmlBulkImportInput('name,ip-netmask\nweb,10.0.0.1/32'), false)
  assert.equal(isLegacyXmlBulkImportInput('  '), false)
})
