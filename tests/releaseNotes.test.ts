import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMainReleaseNotes, type ReleaseNotesInput } from '../scripts/releaseNotes'

const input: ReleaseNotesInput = {
  version: '0.0.8',
  nsisName: 'PA-Desktop-Console-0.0.8-win-x64.exe',
  nsisSha: 'a'.repeat(64),
  blockmapName: 'PA-Desktop-Console-0.0.8-win-x64.exe.blockmap',
  portableZip: 'PA-Desktop-Console-0.0.8-win-x64-portable.zip',
  portableZipSha: 'b'.repeat(64)
}

test('main release notes contain NSIS, portable and no-MSI details', () => {
  const notes = buildMainReleaseNotes(input)
  assert.match(notes, /PA-Desktop-Console-0\.0\.8-win-x64\.exe/)
  assert.match(notes, /PA-Desktop-Console-0\.0\.8-win-x64-portable\.zip/)
  assert.match(notes, /不再提供 MSI/)
  assert.match(notes, /electron-updater/)
  assert.doesNotMatch(notes, /manual-v0\.0\.8/)
  assert.doesNotMatch(notes, /\$\{|\$env:/)
})

test('main release notes no longer advertise an MSI asset', () => {
  const notes = buildMainReleaseNotes(input)
  assert.doesNotMatch(notes, /\.msi/)
  assert.doesNotMatch(notes, /手动安装版/)
})
