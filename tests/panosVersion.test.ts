import test from 'node:test'
import assert from 'node:assert/strict'
import {
  comparePanosVersions,
  isPanosVersionAtLeast,
  isSupportedPanosVersion,
  panosSupportsFeature,
  parsePanosVersion
} from '../src/renderer/src/lib/panosVersion'

test('parses PAN-OS versions including hotfix and build suffixes', () => {
  assert.deepEqual(parsePanosVersion('11.1.4-h4'), { major: 11, minor: 1, patch: 4, raw: '11.1.4-h4' })
  assert.deepEqual(parsePanosVersion('10.1.7'), { major: 10, minor: 1, patch: 7, raw: '10.1.7' })
  assert.deepEqual(parsePanosVersion('12.2.0'), { major: 12, minor: 2, patch: 0, raw: '12.2.0' })
  assert.equal(parsePanosVersion(''), null)
  assert.equal(parsePanosVersion('unknown'), null)
})

test('compares PAN-OS release numbers', () => {
  assert.equal(comparePanosVersions('10.1.7', '11.1.0'), -1)
  assert.equal(comparePanosVersions('11.1.4', '11.1.4-h4'), 0)
  assert.equal(comparePanosVersions('12.1.0', '11.1.9'), 1)
  assert.equal(isPanosVersionAtLeast('11.1.1', '11.1.1'), true)
  assert.equal(isPanosVersionAtLeast('11.1.0', '11.1.1'), false)
})

test('gates IPSec transport mode to PAN-OS 11.0 and later', () => {
  assert.equal(panosSupportsFeature('10.1.7', 'ipsec.transportMode'), false)
  assert.equal(panosSupportsFeature('11.0.0', 'ipsec.transportMode'), true)
  assert.equal(panosSupportsFeature('11.1.4-h4', 'ipsec.transportMode'), true)
  assert.equal(panosSupportsFeature('12.1.0', 'ipsec.transportMode'), true)
  assert.equal(panosSupportsFeature('12.2.0', 'ipsec.transportMode'), true)
})

test('gates per-policy persistent DIPP to PAN-OS 11.1.1 and later', () => {
  assert.equal(panosSupportsFeature('10.1.7', 'nat.persistentDipp'), false)
  assert.equal(panosSupportsFeature('11.1.0', 'nat.persistentDipp'), false)
  assert.equal(panosSupportsFeature('11.1.1', 'nat.persistentDipp'), true)
  assert.equal(panosSupportsFeature('11.1.4-h4', 'nat.persistentDipp'), true)
  assert.equal(panosSupportsFeature('12.1.0', 'nat.persistentDipp'), true)
  assert.equal(panosSupportsFeature('12.2.0', 'nat.persistentDipp'), true)
})

test('gates transport-mode proxy IDs to PAN-OS 11.1.5 and later', () => {
  assert.equal(panosSupportsFeature('10.1.7', 'ipsec.proxyIdTransport'), false)
  assert.equal(panosSupportsFeature('11.1.4-h4', 'ipsec.proxyIdTransport'), false)
  assert.equal(panosSupportsFeature('11.1.5', 'ipsec.proxyIdTransport'), true)
  assert.equal(panosSupportsFeature('12.1.0', 'ipsec.proxyIdTransport'), true)
  assert.equal(panosSupportsFeature('12.2.0', 'ipsec.proxyIdTransport'), true)
})

test('unknown versions fail open and supported minors are recognized', () => {
  assert.equal(panosSupportsFeature(undefined, 'nat.persistentDipp'), true)
  assert.equal(panosSupportsFeature('', 'ipsec.proxyIdTransport'), true)
  assert.equal(isSupportedPanosVersion('10.1.7'), true)
  assert.equal(isSupportedPanosVersion('11.1.4'), true)
  assert.equal(isSupportedPanosVersion('12.1.0'), true)
  assert.equal(isSupportedPanosVersion('12.2.0'), true)
  assert.equal(isSupportedPanosVersion('11.0.0'), false)
})
