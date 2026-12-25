import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRuleHitCountCommand, type RuleHitUsage } from '../src/renderer/src/lib/ruleUsage'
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
    ['never', { name: 'never', hitCount: 0, lastHit: 0 }],
    ['recent', { name: 'recent', hitCount: 5, lastHit: now - 10 * 86400 }],
    ['old30', { name: 'old30', hitCount: 2, lastHit: now - 40 * 86400 }],
    ['old90', { name: 'old90', hitCount: 2, lastHit: now - 100 * 86400 }]
  ])
  assert.deepEqual([...ruleNamesForUsageFilter(usage, 'unused', now)].sort(), ['never'])
  assert.deepEqual([...ruleNamesForUsageFilter(usage, 'unused30', now)].sort(), ['never', 'old30', 'old90'])
  assert.deepEqual([...ruleNamesForUsageFilter(usage, 'unused90', now)].sort(), ['never', 'old90'])
})
