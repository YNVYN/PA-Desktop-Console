import test from 'node:test'
import assert from 'node:assert/strict'
import { uniqueCopyName } from '../src/renderer/src/lib/copyName'

test('uniqueCopyName appends -copy and increments when taken', () => {
  assert.equal(uniqueCopyName('trust', []), 'trust-copy')
  assert.equal(uniqueCopyName('trust', ['trust-copy']), 'trust-copy-2')
  assert.equal(uniqueCopyName('trust', ['TRUST-COPY', 'trust-copy-2']), 'trust-copy-3')
})

test('uniqueCopyName respects max length including suffix', () => {
  const base = 'abcdefghijklmnopqrstuvwxyz1234567890'
  const result = uniqueCopyName(base, [], 31)
  assert.equal(result.length, 31)
  assert.ok(result.endsWith('-copy'))
  const second = uniqueCopyName(base, [result], 31)
  assert.equal(second.length, 31)
  assert.ok(second.endsWith('-copy-2'))
})

test('uniqueCopyName falls back for empty names and trims input', () => {
  assert.equal(uniqueCopyName('', [], 31), 'copy')
  assert.equal(uniqueCopyName('  web  ', [], 31), 'web-copy')
})
