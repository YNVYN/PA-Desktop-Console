import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMainReleaseNotes, buildMsiReleaseNotes, type ReleaseNotesInput } from '../scripts/releaseNotes'

const input: ReleaseNotesInput = {
  version: '0.0.8',
  nsisName: 'PA-Desktop-Console-0.0.8-win-x64.exe',
  nsisSha: 'a'.repeat(64),
  blockmapName: 'PA-Desktop-Console-0.0.8-win-x64.exe.blockmap',
  portableZip: 'PA-Desktop-Console-0.0.8-win-x64-portable.zip',
  portableZipSha: 'b'.repeat(64),
  msiName: 'PA-Desktop-Console-0.0.8-win-x64.msi',
  msiSha: 'c'.repeat(64)
}

test('main release notes contain the NSIS, MSI and manual migration details', () => {
  const notes = buildMainReleaseNotes(input)
  assert.match(notes, /PA-Desktop-Console-0\.0\.8-win-x64\.exe/)
  assert.match(notes, /PA-Desktop-Console-0\.0\.8-win-x64\.msi/)
  assert.match(notes, /releases\/tag\/manual-v0\.0\.8/)
  assert.match(notes, /electron-updater/)
  assert.doesNotMatch(notes, /\$\{|\$env:/)
})

test('MSI release notes are marked as the manual installation package', () => {
  const notes = buildMsiReleaseNotes(input)
  assert.match(notes, /^PA Desktop Console 0\.0\.8 MSI（手动安装包）/)
  assert.match(notes, /不参与应用内自动更新/)
  assert.match(notes, new RegExp(input.msiSha))
})
