import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDhcpAllocationResponse } from '../src/renderer/src/lib/dhcpAllocation'

const sample = `<response status="success"><result><status>success</status><interface name="ethernet1/8"><entry name="198.51.100.10"><ip>198.51.100.10</ip><mac>00:e0:4c:68:1f:d4</mac><state>committed</state><duration>86400</duration><leasetime>Mon Mar 7 15:48:48 2011</leasetime></entry><entry name="198.51.100.11"><ip>198.51.100.11</ip><mac>00:e0:4c:68:1f:d5</mac><state>offered</state><duration>3600</duration><leasetime>Mon Mar 7 16:48:48 2011</leasetime></entry></interface></result></response>`

test('parses DHCP lease allocations', () => {
  const parsed = parseDhcpAllocationResponse(sample, 'ethernet1/8')
  assert.equal(parsed.interfaceName, 'ethernet1/8')
  assert.equal(parsed.message, '')
  assert.deepEqual(parsed.rows, [
    { ip: '198.51.100.10', mac: '00:e0:4c:68:1f:d4', state: 'committed', duration: '86400', leaseTime: 'Mon Mar 7 15:48:48 2011' },
    { ip: '198.51.100.11', mac: '00:e0:4c:68:1f:d5', state: 'offered', duration: '3600', leaseTime: 'Mon Mar 7 16:48:48 2011' }
  ])
})

test('returns message or empty allocations when no interface data is present', () => {
  assert.deepEqual(parseDhcpAllocationResponse('<response><result><msg>No dhcp client found</msg></result></response>', 'ethernet1/1'), { interfaceName: 'ethernet1/1', rows: [], message: 'No dhcp client found' })
  assert.deepEqual(parseDhcpAllocationResponse('<response><result><interface name="ethernet1/1"/></result></response>', 'ethernet1/1'), { interfaceName: 'ethernet1/1', rows: [], message: '' })
})
