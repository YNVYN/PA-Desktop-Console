import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildAddressEntry,
  buildAddressGroupEntry,
  buildNatEntry,
  buildRuleEntry,
  buildServiceEntry,
  buildServiceGroupEntry,
  mergeAddressEntry,
  mergeNatEntry,
  mergeRuleEntry,
  normalizeAddress,
  normalizeAddressGroup,
  normalizeNatRule,
  normalizeRule,
  normalizeService,
  parseXml,
  serializeEntry,
  stripMetadata
} from '../src/main/panosMappers'

test('serializes address objects without double-wrapped nodes', () => {
  const xml = serializeEntry(
    buildAddressEntry({
      name: 'web-server',
      type: 'ip-netmask',
      value: '10.0.0.10',
      description: 'Web server',
      tags: ['prod', 'web']
    })
  )
  assert.equal(
    xml,
    '<entry name="web-server"><ip-netmask>10.0.0.10</ip-netmask><description>Web server</description><tag><member>prod</member><member>web</member></tag></entry>'
  )
})

test('builds address groups, services and service groups', () => {
  const group = serializeEntry(
    buildAddressGroupEntry({
      name: 'web-servers',
      mode: 'static',
      members: ['web-1', 'web-2'],
      filter: '',
      description: '',
      tags: []
    })
  )
  assert.match(group, /<static><member>web-1<\/member><member>web-2<\/member><\/static>/)

  const dynamic = serializeEntry(
    buildAddressGroupEntry({
      name: 'dynamic-web',
      mode: 'dynamic',
      members: [],
      filter: "'web' and 'prod'",
      description: '',
      tags: []
    })
  )
  assert.match(dynamic, /<dynamic><filter>&apos;web&apos; and &apos;prod&apos;<\/filter><\/dynamic>/)

  const service = serializeEntry(
    buildServiceEntry({
      name: 'app-https',
      protocol: 'tcp',
      port: '443',
      sourcePort: 'any',
      description: '',
      tags: []
    })
  )
  assert.match(service, /<protocol><tcp><port>443<\/port><\/tcp><\/protocol>/)

  const groupServices = serializeEntry(
    buildServiceGroupEntry({
      name: 'web-services',
      members: ['service-https', 'app-https'],
      tags: []
    })
  )
  assert.match(groupServices, /<members><member>service-https<\/member><member>app-https<\/member><\/members>/)
})

test('builds a security rule with list fields and action', () => {
  const xml = serializeEntry(
    buildRuleEntry({
      name: 'allow-web',
      description: 'Allow web',
      tags: ['prod'],
      fromZones: ['trust'],
      toZones: ['untrust'],
      sources: ['web-server'],
      destinations: ['any'],
      sourceUsers: ['any'],
      categories: ['any'],
      applications: ['web-browsing', 'ssl'],
      services: ['application-default'],
      action: 'allow',
      logSetting: '',
      schedule: '',
      disabled: true,
      negateSource: false,
      negateDestination: false
    })
  )
  assert.match(xml, /<source><member>web-server<\/member><\/source>/)
  assert.match(xml, /<application><member>web-browsing<\/member><member>ssl<\/member><\/application>/)
  assert.match(xml, /<action>allow<\/action><disabled>yes<\/disabled>/)
  assert.ok(!xml.includes('negate-source'))
})

test('merges rule edits while preserving unknown nodes and stripping metadata', () => {
  const raw = {
    '@_name': 'allow-web',
    '@_admin': 'admin',
    '@_dirtyId': '5',
    '@_uuid': 'abc',
    description: { '@_admin': 'admin', '#text': 'old' },
    'profile-setting': { group: { member: ['best-practice'] } },
    source: { member: [{ '@_admin': 'admin', '#text': 'old-source' }] },
    action: 'deny'
  }
  const merged = mergeRuleEntry(raw, {
    name: 'allow-web',
    description: 'new',
    tags: [],
    fromZones: ['trust'],
    toZones: ['untrust'],
    sources: ['any'],
    destinations: ['any'],
    sourceUsers: ['any'],
    categories: ['any'],
    applications: ['any'],
    services: ['application-default'],
    action: 'allow',
    logSetting: '',
    schedule: '',
    disabled: false,
    negateSource: false,
    negateDestination: false
  })
  assert.equal(merged['@_admin'], undefined)
  assert.equal(merged['@_dirtyId'], undefined)
  assert.equal(merged['@_uuid'], undefined)
  assert.deepEqual(merged['profile-setting'], { group: { member: ['best-practice'] } })
  const xml = serializeEntry(merged)
  assert.match(xml, /<profile-setting><group><member>best-practice<\/member><\/group><\/profile-setting>/)
  assert.match(xml, /<description>new<\/description>/)
  assert.match(xml, /<action>allow<\/action>/)
  assert.ok(!xml.includes('admin='))
})

test('normalizes API entries containing display-only attributes and CDATA text', () => {
  const parsed = parseXml(
    '<entry name="host1" admin="admin" dirtyId="2" time="now"><ip-netmask admin="admin" dirtyId="2"><![CDATA[10.0.0.1]]></ip-netmask><description admin="admin">Primary &lt;b&gt;host&lt;/b&gt;</description><tag><member admin="admin">prod</member></tag></entry>'
  )
  const entry = parsed.entry
  const address = normalizeAddress(entry)
  assert.deepEqual(address, {
    name: 'host1',
    type: 'ip-netmask',
    value: '10.0.0.1',
    description: 'Primary <b>host</b>',
    tags: ['prod']
  })
  const stripped = stripMetadata(entry)
  assert.equal(stripped['@_admin'], undefined)
  assert.equal(stripped['@_name'], 'host1')
})

test('normalizes services, groups and NAT rules', () => {
  const service = normalizeService({
    '@_name': 'svc-udp',
    protocol: { udp: { port: '514', 'source-port': 'any' } },
    description: 'syslog'
  })
  assert.equal(service.protocol, 'udp')
  assert.equal(service.port, '514')

  const group = normalizeAddressGroup({
    '@_name': 'grp',
    static: { member: [{ '#text': 'a' }, { '#text': 'b' }] },
    description: 'group'
  })
  assert.deepEqual(group.members, ['a', 'b'])
  assert.equal(group.mode, 'static')

  const nat = normalizeNatRule({
    '@_name': 'snat',
    from: { member: [{ '#text': 'trust' }] },
    to: { member: [{ '#text': 'untrust' }] },
    source: { member: [{ '#text': 'any' }] },
    destination: { member: [{ '#text': 'any' }] },
    service: 'any',
    'to-interface': 'ethernet1/2',
    'source-translation': {
      'dynamic-ip-and-port': {
        'interface-address': { interface: 'ethernet1/2' }
      }
    },
    disabled: 'no'
  })
  assert.equal(nat.sourceTranslation.type, 'dynamic-ip-and-port')
  assert.equal(nat.sourceTranslation.interfaceAddress, 'ethernet1/2')
  assert.equal(nat.toZones[0], 'untrust')
})

test('builds and merges NAT rules', () => {
  const payload = {
    name: 'dnat-web',
    description: 'web dnat',
    tags: [],
    fromZones: ['untrust'],
    toZones: ['trust'],
    sources: ['any'],
    destinations: ['203.0.113.10'],
    service: 'service-http',
    toInterface: '',
    sourceTranslation: { type: 'none' as const, translatedAddresses: [] },
    destinationTranslation: { translatedAddress: '10.0.0.100', translatedPort: '8080' },
    disabled: false
  }
  const xml = serializeEntry(buildNatEntry(payload))
  assert.match(xml, /<destination-translation><translated-address>10.0.0.100<\/translated-address><translated-port>8080<\/translated-port><\/destination-translation>/)
  assert.ok(!xml.includes('source-translation'))

  const raw = {
    '@_name': 'dnat-web',
    '@_time': 'now',
    'tag': { member: ['existing'] },
    'audit-comment': 'keep me',
    'destination-translation': { 'translated-address': '10.0.0.1' }
  }
  const merged = mergeNatEntry(raw, payload)
  const output = serializeEntry(merged)
  assert.match(output, /<audit-comment>keep me<\/audit-comment>/)
  assert.match(output, /<destination-translation><translated-address>10.0.0.100<\/translated-address><translated-port>8080<\/translated-port><\/destination-translation>/)
  assert.ok(!output.includes('existing'))
})

test('merges address edits preserving unknown fields', () => {
  const raw = {
    '@_name': 'host1',
    '@_admin': 'admin',
    'ip-netmask': { '@_admin': 'admin', '#text': '10.0.0.1' },
    description: 'old',
    'custom-field': 'keep'
  }
  const merged = mergeAddressEntry(raw, {
    name: 'host1',
    type: 'fqdn',
    value: 'example.com',
    description: 'new',
    tags: []
  })
  const xml = serializeEntry(merged)
  assert.match(xml, /<fqdn>example.com<\/fqdn>/)
  assert.ok(!xml.includes('ip-netmask'))
  assert.match(xml, /<custom-field>keep<\/custom-field>/)
})

test('builds intrazone security rules with log, ICMP and option fields', () => {
  const xml = serializeEntry(
    buildRuleEntry({
      name: 'intra-web',
      description: '',
      tags: [],
      fromZones: ['trust'],
      toZones: ['untrust'],
      sources: ['any'],
      destinations: ['any'],
      sourceUsers: ['any'],
      categories: ['any'],
      applications: ['any'],
      services: ['application-default'],
      action: 'reset-both',
      logSetting: '',
      schedule: '',
      disabled: false,
      negateSource: false,
      negateDestination: false,
      ruleType: 'intrazone',
      logStart: true,
      logEnd: false,
      icmpUnreachable: true,
      disableServerResponseInspection: true,
      groupTag: 'grp'
    })
  )
  assert.match(xml, /<from><member>trust<\/member><\/from><to><member>trust<\/member><\/to>/)
  assert.match(xml, /<rule-type>intrazone<\/rule-type>/)
  assert.match(xml, /<log-start>yes<\/log-start><log-end>no<\/log-end>/)
  assert.match(xml, /<icmp-unreachable>yes<\/icmp-unreachable>/)
  assert.match(xml, /<option><disable-server-response-inspection>yes<\/disable-server-response-inspection><\/option>/)
  assert.match(xml, /<group-tag>grp<\/group-tag>/)
  assert.match(xml, /<action>reset-both<\/action>/)
})

test('normalizes security rule type, logging flags and server response option', () => {
  const rule = normalizeRule({
    '@_name': 'intra-web',
    'rule-type': 'intrazone',
    'log-start': 'yes',
    'log-end': 'no',
    'icmp-unreachable': 'yes',
    option: { 'disable-server-response-inspection': 'yes' },
    'group-tag': 'grp',
    action: 'reset-both'
  })
  assert.equal(rule.ruleType, 'intrazone')
  assert.equal(rule.logStart, true)
  assert.equal(rule.logEnd, false)
  assert.equal(rule.icmpUnreachable, true)
  assert.equal(rule.disableServerResponseInspection, true)
  assert.equal(rule.groupTag, 'grp')
  assert.equal(rule.action, 'reset-both')
  const defaults = normalizeRule({ '@_name': 'default-log', action: 'allow' })
  assert.equal(defaults.logStart, false)
  assert.equal(defaults.logEnd, true)
})

test('builds extended NAT options and dynamic destination translation', () => {
  const base = {
    description: '',
    tags: [],
    fromZones: ['any'],
    toZones: ['untrust'],
    sources: ['any'],
    destinations: ['any'],
    service: 'any',
    toInterface: '',
    disabled: false
  }
  const staticXml = serializeEntry(
    buildNatEntry({
      ...base,
      name: 'nat-dns',
      natType: 'ipv4',
      haBinding: 'both',
      groupTag: 'grp',
      sourceTranslation: {
        type: 'persistent-dynamic-ip-and-port',
        translatedAddresses: ['203.0.113.11']
      },
      destinationTranslation: {
        translatedAddress: '10.0.0.100',
        translatedPort: '8080',
        dnsRewrite: true,
        dnsRewriteDirection: 'forward'
      }
    })
  )
  assert.match(staticXml, /<persistent-dynamic-ip-and-port><translated-address><member>203\.0\.113\.11<\/member><\/translated-address><\/persistent-dynamic-ip-and-port>/)
  assert.match(staticXml, /<destination-translation><translated-address>10\.0\.0\.100<\/translated-address><translated-port>8080<\/translated-port><dns-rewrite><direction>forward<\/direction><\/dns-rewrite><\/destination-translation>/)
  assert.match(staticXml, /<active-active-device-binding>both<\/active-active-device-binding>/)
  assert.match(staticXml, /<group-tag>grp<\/group-tag>/)

  const dynamicXml = serializeEntry(
    buildNatEntry({
      ...base,
      name: 'nat-dyn',
      natType: 'ipv4',
      sourceTranslation: {
        type: 'dynamic-ip',
        translatedAddresses: ['203.0.113.20'],
        fallbackTranslatedAddresses: ['203.0.113.21']
      },
      destinationTranslation: {},
      dynamicDestinationTranslation: {
        translatedAddress: '10.0.0.200',
        translatedPort: '8443',
        distribution: 'source-ip-hash'
      }
    })
  )
  assert.match(dynamicXml, /<fallback><translated-address><member>203\.0\.113\.21<\/member><\/translated-address><\/fallback>/)
  assert.match(dynamicXml, /<dynamic-destination-translation><translated-address>10\.0\.0\.200<\/translated-address><translated-port>8443<\/translated-port><distribution>source-ip-hash<\/distribution><\/dynamic-destination-translation>/)
  assert.ok(!dynamicXml.includes('<destination-translation>'))
})
