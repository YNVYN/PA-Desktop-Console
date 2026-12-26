import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyElement } from '../src/renderer/src/lib/configSchema'
import {
  DEFAULT_RULE_AUDIT_REQUIREMENTS,
  parseRuleAuditRequirements,
  validateRuleAuditComment
} from '../src/renderer/src/lib/ruleAuditSettings'

function management(values: Record<string, string>) {
  const node = emptyElement('management')
  for (const [tag, value] of Object.entries(values)) {
    const child = emptyElement(tag)
    child.text = value
    node.children.push(child)
  }
  return node
}

test('parses missing policy audit requirements as disabled', () => {
  assert.deepEqual(parseRuleAuditRequirements(null), DEFAULT_RULE_AUDIT_REQUIREMENTS)
  assert.deepEqual(parseRuleAuditRequirements(emptyElement('management')), DEFAULT_RULE_AUDIT_REQUIREMENTS)
})

test('parses the audit requirement and regular expression', () => {
  const parsed = parseRuleAuditRequirements(management({
    'rule-require-audit-comment': 'yes',
    'rule-audit-comment-regex': '^CHG-[0-9]+'
  }))
  assert.deepEqual(parsed, { requireAuditComment: true, auditCommentRegex: '^CHG-[0-9]+' })
})

test('rejects an empty audit comment only when required', () => {
  const required = { ...DEFAULT_RULE_AUDIT_REQUIREMENTS, requireAuditComment: true }
  assert.match(validateRuleAuditComment('', required, true) ?? '', /require an audit comment/)
  assert.equal(validateRuleAuditComment('', DEFAULT_RULE_AUDIT_REQUIREMENTS, true), null)
})

test('enforces the configured audit comment regular expression', () => {
  const settings = { requireAuditComment: true, auditCommentRegex: '^CHG-[0-9]+$' }
  assert.match(validateRuleAuditComment('ticket 123', settings, true) ?? '', /must match/)
  assert.equal(validateRuleAuditComment('CHG-123', settings, true), null)
})

test('ignores an invalid regular expression and validates comment whitespace', () => {
  const settings = { requireAuditComment: true, auditCommentRegex: '[' }
  assert.equal(validateRuleAuditComment('CHG-123', settings, true), null)
  assert.match(validateRuleAuditComment('   ', settings, true) ?? '', /require an audit comment/)
})
