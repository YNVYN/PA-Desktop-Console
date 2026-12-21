/**
 * Live CRUD check against a PAN-OS firewall.
 *
 * Required environment variables:
 *   PA_TEST_HOST, PA_TEST_USER, PA_TEST_PASSWORD
 * Optional:
 *   PA_TEST_PORT (default 443), PA_TEST_VSYS (default vsys1),
 *   PA_TEST_TLS_VERIFY (default 0)
 *
 * The script creates unique throw-away objects, verifies them through the API,
 * and removes everything in a finally block. It does not commit candidate
 * configuration. No test objects are left behind.
 */
import type { AddressGroup, AddressObject, NatRule, SecurityRule, ServiceGroup, ServiceObject } from '../src/shared/types'
import { PanosClient, vsysPath } from '../src/main/panosClient'
import {
  buildAddressEntry,
  buildAddressGroupEntry,
  buildRuleEntry,
  buildServiceEntry,
  buildServiceGroupEntry,
  mergeAddressEntry,
  mergeRuleEntry,
  serializeEntry,
  textOf,
  toArray
} from '../src/main/panosMappers'
import { PaError } from '../src/main/errors'

const host = process.env.PA_TEST_HOST ?? ''
const user = process.env.PA_TEST_USER ?? ''
const password = process.env.PA_TEST_PASSWORD ?? ''
const port = Number(process.env.PA_TEST_PORT || 443)
const vsys = process.env.PA_TEST_VSYS || 'vsys1'
const tlsVerify = process.env.PA_TEST_TLS_VERIFY === '1'

if (!host || !user || !password) {
  console.error('Set PA_TEST_HOST, PA_TEST_USER and PA_TEST_PASSWORD to run the live integration test.')
  process.exit(2)
}

const base = vsysPath(vsys)
const collections = {
  addresses: `${base}/address`,
  addressGroups: `${base}/address-group`,
  services: `${base}/service`,
  serviceGroups: `${base}/service-group`,
  tags: `${base}/tag`,
  securityRules: `${base}/rulebase/security/rules`
} as const

type Cleanup = { label: string; xpath: string }

function rowXPath(collection: string, name: string, quoted = true): string {
  return `${collection}/entry[@name=${quoted ? `'${name}'` : name}]`
}

async function rawEntry(client: PanosClient, xpath: string): Promise<Record<string, any> | null> {
  const response = await client.configGet(xpath)
  const entry = toArray(response.result?.entry)[0]
  return entry && typeof entry === 'object' ? entry : null
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`)
}

async function main(): Promise<void> {
  const client = new PanosClient({ host, port, tlsVerify, timeoutMs: 30_000 })
  await client.keygen(user, password)
  const info = await client.getSystemInfo()
  console.log(`Connected to ${info.hostname} (${info.model}, PAN-OS ${info.swVersion})`)

  const stamp = Date.now().toString(36)
  const prefix = `pac-it-${stamp}`
  const tag = `${prefix}-tag`
  const addressName = `${prefix}-host`
  const address2Name = `${prefix}-host2`
  const staticGroupName = `${prefix}-group`
  const dynamicGroupName = `${prefix}-dyn-group`
  const serviceName = `${prefix}-svc`
  const serviceGroupName = `${prefix}-svc-group`
  const rule1 = `${prefix}-rule-a`
  const rule2 = `${prefix}-rule-b`
  const cleanup: Cleanup[] = []

  try {
    console.log('Creating tag...')
    await client.configSet(collections.tags, serializeEntry({ '@_name': tag }))
    cleanup.push({ label: 'tag', xpath: rowXPath(collections.tags, tag) })

    console.log('Creating address objects...')
    const address: AddressObject = {
      name: addressName,
      type: 'ip-netmask',
      value: '10.250.250.10',
      description: 'PA Console integration test address',
      tags: [tag]
    }
    await client.configSet(collections.addresses, serializeEntry(buildAddressEntry(address)))
    cleanup.push({ label: 'address', xpath: rowXPath(collections.addresses, addressName) })

    const address2: AddressObject = {
      name: address2Name,
      type: 'fqdn',
      value: 'integration-test.example.com',
      description: 'FQDN object used by address group',
      tags: []
    }
    await client.configSet(collections.addresses, serializeEntry(buildAddressEntry(address2)))
    cleanup.push({ label: 'address2', xpath: rowXPath(collections.addresses, address2Name) })

    const listedAddresses = await client.fetchAddresses(vsys)
    const createdAddress = listedAddresses.find((item) => item.name === addressName)
    assert(createdAddress, 'created address should appear in list')
    assert(createdAddress?.tags.includes(tag), 'created address should carry the tag')
    assert(createdAddress?.value === '10.250.250.10', 'created address value should match')

    console.log('Updating address object...')
    const rawAddress = await rawEntry(client, rowXPath(collections.addresses, addressName))
    assert(rawAddress, 'raw address entry should be readable')
    const editedAddress: AddressObject = {
      ...address,
      value: '10.250.250.11',
      description: 'PA Console integration test address (edited)'
    }
    await client.configEdit(
      rowXPath(collections.addresses, addressName),
      serializeEntry(mergeAddressEntry(rawAddress, editedAddress))
    )
    const afterAddressEdit = (await client.fetchAddresses(vsys)).find((item) => item.name === addressName)
    assert(afterAddressEdit?.value === '10.250.250.11', 'address edit should be visible')
    assert(afterAddressEdit?.description.includes('(edited)'), 'address description should be updated')

    console.log('Creating address groups...')
    const staticGroup: AddressGroup = {
      name: staticGroupName,
      mode: 'static',
      members: [addressName, address2Name],
      filter: '',
      description: 'Static integration group',
      tags: []
    }
    await client.configSet(collections.addressGroups, serializeEntry(buildAddressGroupEntry(staticGroup)))
    cleanup.push({ label: 'static address group', xpath: rowXPath(collections.addressGroups, staticGroupName) })

    const dynamicGroup: AddressGroup = {
      name: dynamicGroupName,
      mode: 'dynamic',
      members: [],
      filter: `'${tag}'`,
      description: 'Dynamic integration group',
      tags: []
    }
    await client.configSet(collections.addressGroups, serializeEntry(buildAddressGroupEntry(dynamicGroup)))
    cleanup.push({ label: 'dynamic address group', xpath: rowXPath(collections.addressGroups, dynamicGroupName) })
    const groups = await client.fetchAddressGroups(vsys)
    assert(groups.find((item) => item.name === staticGroupName)?.members.length === 2, 'static group members should match')
    assert(groups.find((item) => item.name === dynamicGroupName)?.mode === 'dynamic', 'dynamic group should be dynamic')

    console.log('Creating service objects...')
    const service: ServiceObject = {
      name: serviceName,
      protocol: 'tcp',
      port: '8443',
      sourcePort: 'any',
      description: 'PA Console integration test service',
      tags: [tag]
    }
    await client.configSet(collections.services, serializeEntry(buildServiceEntry(service)))
    cleanup.push({ label: 'service', xpath: rowXPath(collections.services, serviceName) })
    const services = await client.fetchServices(vsys)
    const createdService = services.find((item) => item.name === serviceName)
    assert(createdService?.port === '8443' && createdService.protocol === 'tcp', 'service should be visible')

    const serviceGroup: ServiceGroup = {
      name: serviceGroupName,
      members: [serviceName, 'service-https'],
      tags: []
    }
    await client.configSet(collections.serviceGroups, serializeEntry(buildServiceGroupEntry(serviceGroup)))
    cleanup.push({ label: 'service group', xpath: rowXPath(collections.serviceGroups, serviceGroupName) })
    const serviceGroups = await client.fetchServiceGroups(vsys)
    assert(serviceGroups.find((item) => item.name === serviceGroupName)?.members.includes('service-https'), 'service group should include predefined service')

    console.log('Creating security policies...')
    const rule: SecurityRule = {
      name: rule1,
      description: 'PA Console integration test rule',
      tags: [tag],
      fromZones: ['any'],
      toZones: ['any'],
      sources: [addressName],
      destinations: ['any'],
      sourceUsers: ['any'],
      categories: ['any'],
      applications: ['web-browsing'],
      services: ['any'],
      action: 'deny',
      logSetting: '',
      schedule: '',
      disabled: true,
      negateSource: false,
      negateDestination: false
    }
    await client.configSet(collections.securityRules, serializeEntry(buildRuleEntry(rule)))
    cleanup.push({ label: 'rule A', xpath: rowXPath(collections.securityRules, rule1) })

    const ruleB: SecurityRule = {
      ...rule,
      name: rule2,
      description: 'PA Console integration second rule',
      tags: [],
      sources: ['any'],
      applications: ['any'],
      disabled: false
    }
    await client.configSet(collections.securityRules, serializeEntry(buildRuleEntry(ruleB)))
    cleanup.push({ label: 'rule B', xpath: rowXPath(collections.securityRules, rule2) })

    const rules = await client.fetchSecurityRules(vsys)
    const indexA = rules.findIndex((item) => item.name === rule1)
    const indexB = rules.findIndex((item) => item.name === rule2)
    assert(indexA >= 0 && indexB >= 0, 'both rules should be listed')
    assert(rules[indexA].disabled, 'rule A should be disabled')
    assert(rules[indexA].tags.includes(tag), 'rule A should carry the tag')

    console.log('Moving rule A below rule B...')
    await client.configMove(rowXPath(collections.securityRules, rule1), 'after', rule2)
    const reordered = await client.fetchSecurityRules(vsys)
    assert(
      reordered.findIndex((item) => item.name === rule2) <
        reordered.findIndex((item) => item.name === rule1),
      'rule A should now come after rule B'
    )

    console.log('Editing rule A...')
    const rawRule = await rawEntry(client, rowXPath(collections.securityRules, rule1))
    assert(rawRule, 'raw rule should be readable')
    const editedRule: SecurityRule = { ...rule, description: 'Edited integration rule', disabled: false }
    await client.configEdit(
      rowXPath(collections.securityRules, rule1),
      serializeEntry(mergeRuleEntry(rawRule, editedRule))
    )
    const edited = (await client.fetchSecurityRules(vsys)).find((item) => item.name === rule1)
    assert(edited?.disabled === false, 'rule A should be enabled after edit')
    assert(edited?.description === 'Edited integration rule', 'rule A description should change')

    console.log('All CRUD assertions passed.')
  } finally {
    console.log('Cleaning up test objects...')
    let cleanupFailures = 0
    for (const item of [...cleanup].reverse()) {
      try {
        await client.configDelete(item.xpath)
        console.log(`  deleted ${item.label}`)
      } catch (error) {
        cleanupFailures += 1
        console.error(`  FAILED to delete ${item.label}: ${(error as Error).message}`)
      }
    }
    if (cleanupFailures > 0) {
      console.error(`WARNING: ${cleanupFailures} test object(s) could not be deleted. Please inspect the candidate configuration.`)
      process.exitCode = 1
    }
  }

  const remainingAddresses = (await client.fetchAddresses(vsys)).filter((item) => item.name.startsWith(prefix))
  const remainingServices = (await client.fetchServices(vsys)).filter((item) => item.name.startsWith(prefix))
  const remainingRules = (await client.fetchSecurityRules(vsys)).filter((item) => item.name.startsWith(prefix))
  const remainingTags = (await client.fetchTags(vsys)).filter((item) => item.startsWith(prefix))
  const leftover = [
    ...remainingAddresses.map((item) => item.name),
    ...remainingServices.map((item) => item.name),
    ...remainingRules.map((item) => item.name),
    ...remainingTags
  ]
  assert(leftover.length === 0, `test objects remain: ${leftover.join(', ')}`)
  console.log('Cleanup verified: no test objects remain in the candidate configuration.')
}

main().catch((error) => {
  console.error(error instanceof PaError ? `${error.code}: ${error.message}` : error)
  process.exit(1)
})
