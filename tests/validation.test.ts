import test from 'node:test'
import assert from 'node:assert/strict'
import {
  validateAddress,
  validateAddressGroup,
  validateNat,
  validateName,
  validatePortList,
  validateRule,
  validateService
} from '../src/main/validation'
import { PaError } from '../src/main/errors'
import { normalizeTarget } from '../src/main/service'

function throwsCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (error: unknown) => error instanceof PaError && error.code === code)
}

test('validates address types', () => {
  assert.equal(
    validateAddress({ name: 'host1', type: 'ip-netmask', value: '10.0.0.0/24', description: '', tags: [] }).value,
    '10.0.0.0/24'
  )
  assert.equal(
    validateAddress({ name: 'host6', type: 'ip-netmask', value: '2001:db8::1/128', description: '', tags: [] }).value,
    '2001:db8::1/128'
  )
  assert.equal(
    validateAddress({ name: 'host2', type: 'ip-range', value: '10.0.0.1-10.0.0.20', description: '', tags: [] }).type,
    'ip-range'
  )
  assert.equal(
    validateAddress({ name: 'host3', type: 'ip-wildcard', value: '10.0.0.0/255.255.255.0', description: '', tags: [] }).type,
    'ip-wildcard'
  )
  assert.equal(
    validateAddress({ name: 'host4', type: 'fqdn', value: '*.example.com', description: '', tags: [] }).type,
    'fqdn'
  )
  throwsCode(
    () => validateAddress({ name: 'bad', type: 'ip-netmask', value: 'not-an-ip', description: '', tags: [] }),
    'VALIDATION'
  )
  throwsCode(
    () => validateAddress({ name: 'bad', type: 'fqdn', value: 'localhost', description: '', tags: [] }),
    'VALIDATION'
  )
})

test('validates service ports and protocols', () => {
  assert.equal(validatePortList('443', '目的端口', false), '443')
  assert.equal(validatePortList('80,443,8000-8080', '目的端口', false), '80,443,8000-8080')
  assert.equal(validatePortList('any', '源端口', true), 'any')
  throwsCode(() => validatePortList('70000', '目的端口', false), 'VALIDATION')
  throwsCode(() => validatePortList('8080-8000', '目的端口', false), 'VALIDATION')
  throwsCode(
    () =>
      validateService({
        name: 'svc',
        protocol: 'tcp',
        port: '',
        sourcePort: 'any',
        description: '',
        tags: []
      }),
    'VALIDATION'
  )
})

test('validates names and duplicate-sensitive data', () => {
  assert.equal(validateName('  web-server  ', '名称'), 'web-server')
  throwsCode(() => validateName('', '名称'), 'VALIDATION')
  throwsCode(() => validateName('bad/name', '名称'), 'VALIDATION')
  throwsCode(() => validateName('any', '名称'), 'VALIDATION')
  throwsCode(
    () =>
      validateAddressGroup({
        name: 'grp',
        mode: 'static',
        members: [],
        filter: '',
        description: '',
        tags: []
      }),
    'VALIDATION'
  )
  throwsCode(
    () =>
      validateAddressGroup({
        name: 'grp',
        mode: 'dynamic',
        members: [],
        filter: '',
        description: '',
        tags: []
      }),
    'VALIDATION'
  )
})

test('validates security rules', () => {
  const rule = validateRule({
    name: 'allow-web',
    description: '',
    tags: [],
    fromZones: ['any'],
    toZones: ['any'],
    sources: ['any'],
    destinations: ['any'],
    sourceUsers: [],
    categories: [],
    applications: ['any'],
    services: ['application-default'],
    action: 'allow',
    logSetting: '',
    schedule: '',
    disabled: false,
    negateSource: false,
    negateDestination: false
  })
  assert.deepEqual(rule.fromZones, ['any'])
  throwsCode(
    () =>
      validateRule({
        ...rule,
        action: 'permit'
      }),
    'VALIDATION'
  )
  throwsCode(
    () =>
      validateRule({
        ...rule,
        sources: []
      }),
    'VALIDATION'
  )
})

test('validates NAT translation requirements', () => {
  const base = {
    name: 'snat',
    description: '',
    tags: [],
    fromZones: ['any'],
    toZones: ['untrust'],
    sources: ['any'],
    destinations: ['any'],
    service: 'any',
    toInterface: '',
    sourceTranslation: {
      type: 'dynamic-ip-and-port' as const,
      translatedAddresses: ['203.0.113.5']
    },
    destinationTranslation: {},
    disabled: false
  }
  assert.equal(validateNat(base).name, 'snat')
  throwsCode(() => validateNat({ ...base, toZones: ['any'] }), 'VALIDATION')
  throwsCode(
    () =>
      validateNat({
        ...base,
        sourceTranslation: { type: 'dynamic-ip', translatedAddresses: [] }
      }),
    'VALIDATION'
  )
  throwsCode(
    () =>
      validateNat({
        ...base,
        sourceTranslation: { type: 'none', translatedAddresses: [] },
        destinationTranslation: {}
      }),
    'VALIDATION'
  )
  assert.equal(
    validateNat({
      ...base,
      sourceTranslation: { type: 'none', translatedAddresses: [] },
      destinationTranslation: { translatedAddress: '10.0.0.10', translatedPort: '8443' }
    }).destinationTranslation.translatedPort,
    '8443'
  )
})

test('normalizes user-entered firewall targets', () => {
  assert.deepEqual(normalizeTarget('192.0.2.10', 443), { host: '192.0.2.10', port: 443 })
  assert.deepEqual(normalizeTarget('https://192.0.2.10/', 443), { host: '192.0.2.10', port: 443 })
  assert.deepEqual(normalizeTarget('https://firewall.example.com:8443', 443), {
    host: 'firewall.example.com',
    port: 8443
  })
  assert.deepEqual(normalizeTarget('firewall.example.com:8443', 443), {
    host: 'firewall.example.com',
    port: 8443
  })
  throwsCode(() => normalizeTarget('', 443), 'VALIDATION')
  throwsCode(() => normalizeTarget('host name', 443), 'VALIDATION')
})

test('validates extended NAT type, DNS rewrite and dynamic destination options', () => {
  const base = {
    name: 'nat-ext',
    description: '',
    tags: [],
    fromZones: ['any'],
    toZones: ['untrust'],
    sources: ['any'],
    destinations: ['any'],
    service: 'any',
    toInterface: '',
    sourceTranslation: {
      type: 'persistent-dynamic-ip-and-port' as const,
      translatedAddresses: ['203.0.113.11']
    },
    destinationTranslation: {},
    disabled: false
  }
  const accepted = validateNat({
    ...base,
    natType: 'ipv4',
    destinationTranslation: { dnsRewrite: true, dnsRewriteDirection: 'forward' }
  })
  assert.equal(accepted.natType, 'ipv4')
  assert.equal(accepted.destinationTranslation.dnsRewrite, true)
  assert.equal(accepted.destinationTranslation.dnsRewriteDirection, 'forward')
  throwsCode(
    () =>
      validateNat({
        ...base,
        natType: 'nat64',
        destinationTranslation: { dnsRewrite: true }
      }),
    'VALIDATION'
  )
  throwsCode(
    () =>
      validateNat({
        ...base,
        natType: 'nptv6',
        sourceTranslation: { type: 'dynamic-ip', translatedAddresses: ['203.0.113.11'] }
      }),
    'VALIDATION'
  )
  throwsCode(
    () =>
      validateNat({
        ...base,
        destinationTranslation: { translatedAddress: '10.0.0.1' },
        dynamicDestinationTranslation: { translatedAddress: '10.0.0.2' }
      }),
    'VALIDATION'
  )
  throwsCode(
    () =>
      validateNat({
        ...base,
        sourceTranslation: {
          type: 'dynamic-ip',
          translatedAddresses: ['203.0.113.11'],
          fallbackTranslatedAddresses: ['203.0.113.12'],
          fallbackInterfaceAddress: 'ethernet1/1'
        }
      }),
    'VALIDATION'
  )
  const dynamic = validateNat({
    ...base,
    sourceTranslation: {
      type: 'dynamic-ip',
      translatedAddresses: ['203.0.113.20'],
      fallbackTranslatedAddresses: ['203.0.113.21']
    },
    dynamicDestinationTranslation: {
      translatedAddress: '10.0.0.200',
      translatedPort: '8443',
      distribution: 'source-ip-hash'
    }
  })
  assert.equal(dynamic.dynamicDestinationTranslation?.distribution, 'source-ip-hash')
  assert.deepEqual(dynamic.sourceTranslation.fallbackTranslatedAddresses, ['203.0.113.21'])
})
