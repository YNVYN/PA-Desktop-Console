import assert from 'node:assert/strict'
import test from 'node:test'
import {
  compareVersions,
  isNewerVersion,
  parseChecksum,
  parseVersion,
  pickUpdateAsset
} from '../src/main/updateUtils'

test('parses stable semantic versions with an optional v prefix', () => {
  assert.deepEqual(parseVersion('v0.0.3'), [0, 0, 3])
  assert.deepEqual(parseVersion(' 1.12.0 '), [1, 12, 0])
  assert.equal(parseVersion('latest'), null)
  assert.equal(parseVersion('1.2'), null)
})

test('compares versions numerically rather than lexically', () => {
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1)
  assert.equal(compareVersions('v1.0.0', '1.0.0'), 0)
  assert.equal(compareVersions('0.0.2', '0.0.3'), -1)
  assert.equal(isNewerVersion('0.0.3', '0.0.2'), true)
  assert.equal(isNewerVersion('0.0.2', '0.0.3'), false)
})

test('selects the MSI installer and its SHA-256 asset', () => {
  const assets = [
    { name: 'PA-Desktop-Console-0.0.3-win-x64-portable.zip', browser_download_url: 'https://example.test/portable.zip', size: 10 },
    { name: 'PA-Desktop-Console-0.0.3-win-x64.msi', browser_download_url: 'https://example.test/app.msi', size: 20 },
    { name: 'PA-Desktop-Console-0.0.3-win-x64.msi.sha256', browser_download_url: 'https://example.test/app.msi.sha256', size: 99 }
  ]
  const picked = pickUpdateAsset(assets, '0.0.3')
  assert.ok(picked)
  assert.equal(picked?.msi.name, 'PA-Desktop-Console-0.0.3-win-x64.msi')
  assert.equal(picked?.checksum.url, 'https://example.test/app.msi.sha256')
})

test('requires both the installer and checksum assets', () => {
  assert.equal(
    pickUpdateAsset(
      [{ name: 'PA-Desktop-Console-0.0.3-win-x64.msi', browser_download_url: 'https://example.test/app.msi' }],
      '0.0.3'
    ),
    null
  )
  assert.equal(pickUpdateAsset('not-an-array', '0.0.3'), null)
})

test('extracts a checksum from sha256sum output and rejects invalid text', () => {
  const digest = 'a'.repeat(64)
  assert.equal(parseChecksum(`${digest}  PA-Desktop-Console-0.0.3-win-x64.msi`), digest)
  assert.equal(parseChecksum('not a checksum'), null)
  assert.equal(parseChecksum('a'.repeat(63)), null)
})
