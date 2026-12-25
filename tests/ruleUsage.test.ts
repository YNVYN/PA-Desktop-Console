import test from 'node:test'
import assert from 'node:assert/strict'
import { buildNatPolicyMatchTestCommand, buildPolicyAppDetailsCommand, buildPolicyMatchTestCommand, buildRuleHitCountClearCommand, buildRuleHitCountCommand, type RuleHitUsage } from '../src/renderer/src/lib/ruleUsage'
import { ruleNamesForUsageFilter } from '../src/renderer/src/lib/policyUsageFilter'

test('buildRuleHitCountCommand includes rulebase, vsys and escaped rule names', () => {
  const command = buildRuleHitCountCommand('security', 'vsys1', ['rule-one', 'rule&two'])
  assert.match(command, /<rule-hit-count>/)
  assert.match(command, /<entry name="security"><rules><list>/)
  assert.match(command, /<member>rule-one<\/member>/)
  assert.match(command, /<member>rule&amp;two<\/member>/)
})

test('ruleNamesForUsageFilter applies unused and 30/90-day windows', () => {
  const now = 1_800_000_000
  const usage = new Map<string, RuleHitUsage>([
    ['never', { name: 'never', hitCount: 0, lastHit: 0, firstHit: 0 }],
    ['recent', { name: 'recent', hitCount: 5, lastHit: now - 10 * 86400, firstHit: now - 20 * 86400 }],
    ['old30', { name: 'old30', hitCount: 2, lastHit: now - 40 * 86400, firstHit: now - 50 * 86400 }],
    ['old90', { name: 'old90', hitCount: 2, lastHit: now - 100 * 86400, firstHit: now - 120 * 86400 }]
  ])
  assert.deepEqual([...ruleNamesForUsageFilter(usage, 'unused', now)].sort(), ['never'])
  assert.deepEqual([...ruleNamesForUsageFilter(usage, 'unused30', now)].sort(), ['never', 'old30', 'old90'])
  assert.deepEqual([...ruleNamesForUsageFilter(usage, 'unused90', now)].sort(), ['never', 'old90'])
})

test('buildRuleHitCountClearCommand supports all rules and a selected list', () => {
  const all = buildRuleHitCountClearCommand('security', 'vsys1')
  assert.match(all, /^<clear><rule-hit-count>/)
  assert.match(all, /<entry name="security"><rules><all\/><\/rules>/)
  const selected = buildRuleHitCountClearCommand('nat', 'vsys1', ['rule one'])
  assert.match(selected, /<entry name="nat"><rules><list><member>rule one<\/member><\/list><\/rules>/)
})

test('buildPolicyAppDetailsCommand includes rule UUIDs and app fields', () => {
  const command = buildPolicyAppDetailsCommand('security', 'vsys1', ['uuid-one', 'uuid-two'])
  assert.match(command, /<policy-app-details>/)
  assert.match(command, /<rules><member>uuid-one<\/member><member>uuid-two<\/member><\/rules>/)
  assert.match(command, /<member>apps-seen-count<\/member>/)
  assert.match(command, /<vsysName>vsys1<\/vsysName>/)
})

test('buildPolicyMatchTestCommand escapes inputs and includes optional fields', () => {
  const command = buildPolicyMatchTestCommand({ from: 'trust', to: 'untrust', source: '10.1.1.1', destination: '8.8.8.8', protocol: '6', destinationPort: '443', application: 'ssl' })
  assert.match(command, /^<test><security-policy-match>/)
  assert.match(command, /<from>trust<\/from><to>untrust<\/to>/)
  assert.match(command, /<source>10.1.1.1<\/source><destination>8.8.8.8<\/destination>/)
  assert.match(command, /<protocol>6<\/protocol><destination-port>443<\/destination-port><application>ssl<\/application>/)
})

test('buildNatPolicyMatchTestCommand includes zones and optional destination port', () => {
  const command = buildNatPolicyMatchTestCommand({ from: 'trust', to: 'untrust', source: '10.1.1.1', destination: '8.8.8.8', protocol: '6', destinationPort: '443' })
  assert.match(command, /^<test><nat-policy-match>/)
  assert.match(command, /<from>trust<\/from><to>untrust<\/to>/)
  assert.match(command, /<destination-port>443<\/destination-port><\/nat-policy-match>/)
})
