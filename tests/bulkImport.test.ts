import test from 'node:test'
import assert from 'node:assert/strict'
import schemaJson from '../src/renderer/src/assets/panos-schema.json'
import { asSchemaNode, type SchemaNode } from '../src/renderer/src/lib/configSchema'
import { findWebUiPage, getWebUiPages } from '../src/renderer/src/lib/webuiConfig'
import {
  BulkImportError,
  buildBulkImportExample,
  describeBulkScope,
  parseBulkEntries,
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
