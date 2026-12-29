import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SERVICE_ROUTE_SERVICES,
  applyServiceRouteStateToRoot,
  emptyServiceRouteState,
  serviceRouteDefaultDisplay,
  serviceRouteLabel,
  serviceRouteStateFromRoot
} from '../src/renderer/src/lib/serviceRoute'
import { emptyElement, serializeElement, type XmlElement } from '../src/renderer/src/lib/configSchema'

function textElement(tag: string, value: string): XmlElement {
  const node = emptyElement(tag)
  node.text = value
  return node
}

function sourceElement(interfaceName: string, address: string): XmlElement {
  const source = emptyElement('source')
  if (interfaceName) source.children.push(textElement('interface', interfaceName))
  if (address) source.children.push(textElement('address', address))
  return source
}

function serviceEntry(name: string, interfaceName: string, address: string, extra?: XmlElement): XmlElement {
  const entry = emptyElement('entry', { name })
  entry.children.push(sourceElement(interfaceName, address))
  if (extra) entry.children.push(extra)
  return entry
}

test('service route catalog matches the WebUI service list', () => {
  assert.equal(SERVICE_ROUTE_SERVICES.length, 31)
  assert.equal(new Set(SERVICE_ROUTE_SERVICES.map((service) => service.id)).size, 31)
  assert.equal(SERVICE_ROUTE_SERVICES[0].id, 'adem')
  assert.equal(SERVICE_ROUTE_SERVICES.at(-1)?.id, 'ztp')
  assert.ok(SERVICE_ROUTE_SERVICES.some((service) => service.id === 'wildfire-private'))
  assert.equal(serviceRouteLabel(SERVICE_ROUTE_SERVICES[0], false), 'Adem')
  assert.equal(serviceRouteLabel(SERVICE_ROUTE_SERVICES[0], true), 'Adem')
})

test('service route state parses custom entries and falls back to management', () => {
  const empty = serviceRouteStateFromRoot(null)
  assert.equal(empty.mode, 'management')
  assert.equal(empty.services.length, 31)
  assert.equal(empty.destinations.length, 0)

  const root = emptyElement('route')
  const service = emptyElement('service')
  service.children.push(serviceEntry('autofocus', 'vlan.10', '10.115.100.1/24'))
  root.children.push(service)
  const destination = emptyElement('destination')
  const dest = emptyElement('entry', { name: 'corp-dns' })
  dest.children.push(sourceElement('management', '192.168.13.94'))
  destination.children.push(dest)
  root.children.push(destination)

  const parsed = serviceRouteStateFromRoot(root)
  assert.equal(parsed.mode, 'custom')
  assert.equal(parsed.services.find((row) => row.name === 'autofocus')?.ipv4Interface, 'vlan.10')
  assert.equal(parsed.services.find((row) => row.name === 'autofocus')?.ipv4Address, '10.115.100.1/24')
  assert.equal(parsed.destinations[0].name, 'corp-dns')
  assert.equal(parsed.destinations[0].interface, 'management')
  assert.equal(parsed.destinations[0].address, '192.168.13.94')
})

test('custom service routes rebuild known rows and preserve unknown data', () => {
  const root = emptyElement('route')
  const customRoute = textElement('custom-route-setting', 'keep-me')
  root.children.push(customRoute)
  const service = emptyElement('service')
  const extra = textElement('extra-setting', 'keep-service-extra')
  service.children.push(
    serviceEntry('autofocus', 'vlan.10', '10.115.100.1/24', extra),
    serviceEntry('my-custom-service', 'vlan.10', '10.115.100.1/24')
  )
  root.children.push(service)
  const destination = emptyElement('destination')
  const dest = emptyElement('entry', { name: 'old-dest' })
  dest.children.push(sourceElement('management', '192.168.13.94'), textElement('extra-setting', 'keep-dest-extra'))
  destination.children.push(dest)
  root.children.push(destination)

  const state = emptyServiceRouteState()
  state.mode = 'custom'
  const auto = state.services.find((row) => row.name === 'autofocus')
  assert.ok(auto)
  auto.ipv4Interface = 'vlan.10'
  auto.ipv4Address = '10.115.100.2/24'
  auto.ipv6Interface = 'vlan.10'
  auto.ipv6Address = 'fd00::1/64'
  state.services.find((row) => row.name === 'adem')!.ipv4Interface = 'management'
  state.services.find((row) => row.name === 'adem')!.ipv4Address = '192.168.13.94'
  state.destinations = [
    { name: 'old-dest', interface: 'vlan.10', address: '10.115.100.5/24' },
    { name: 'new-dest', interface: 'management', address: '192.168.13.94' }
  ]

  applyServiceRouteStateToRoot(root, state)
  const xml = serializeElement(root)
  assert.match(xml, /<interface>vlan.10<\/interface>/)
  assert.match(xml, /<address>192.168.13.94<\/address>/)
  assert.match(xml, /<source-v6>/)
  assert.match(xml, /<entry name="my-custom-service">/)
  assert.match(xml, /<extra-setting>keep-service-extra<\/extra-setting>/)
  assert.match(xml, /<entry name="new-dest">/)
  assert.match(xml, /<extra-setting>keep-dest-extra<\/extra-setting>/)
  assert.match(xml, /<custom-route-setting>keep-me<\/custom-route-setting>/)

  const parsed = serviceRouteStateFromRoot(root)
  assert.equal(parsed.mode, 'custom')
  const autofocus = parsed.services.find((row) => row.name === 'autofocus')
  assert.equal(autofocus?.ipv4Address, '10.115.100.2/24')
  assert.equal(autofocus?.ipv6Address, 'fd00::1/64')
  assert.equal(parsed.services.find((row) => row.name === 'adem')?.ipv4Interface, 'management')
  assert.equal(parsed.destinations.length, 2)
  assert.equal(parsed.destinations.find((row) => row.name === 'old-dest')?.address, '10.115.100.5/24')
})

test('management mode clears custom routes but preserves unrelated route data', () => {
  const root = emptyElement('route')
  root.children.push(textElement('custom-route-setting', 'keep-me'))
  const service = emptyElement('service')
  service.children.push(serviceEntry('autofocus', 'vlan.10', '10.115.100.1/24'))
  root.children.push(service)
  const destination = emptyElement('destination')
  const dest = emptyElement('entry', { name: 'corp' })
  dest.children.push(sourceElement('management', '192.168.13.94'))
  destination.children.push(dest)
  root.children.push(destination)

  applyServiceRouteStateToRoot(root, emptyServiceRouteState())
  const xml = serializeElement(root)
  assert.doesNotMatch(xml, /<service>/)
  assert.doesNotMatch(xml, /<destination>/)
  assert.match(xml, /<custom-route-setting>keep-me<\/custom-route-setting>/)
  assert.equal(serviceRouteStateFromRoot(root).mode, 'management')
})

test('service route source display follows WebUI defaults', () => {
  assert.equal(serviceRouteDefaultDisplay('', false, 'service'), '使用默认值')
  assert.equal(serviceRouteDefaultDisplay('', true, 'service'), 'Use default')
  assert.equal(serviceRouteDefaultDisplay('', false, 'destination'), '任何')
  assert.equal(serviceRouteDefaultDisplay('', true, 'destination'), 'Any')
  assert.equal(serviceRouteDefaultDisplay('management', false, 'service'), '管理')
  assert.equal(serviceRouteDefaultDisplay('management', true, 'destination'), 'MGT')
  assert.equal(serviceRouteDefaultDisplay('vlan.10', false, 'service'), 'vlan.10')
})
