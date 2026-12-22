import test from 'node:test'
import assert from 'node:assert/strict'
import { buildWindowsUpdateInstallArgs } from '../src/main/updateInstallArgs'

test('update installer keeps the current installation directory', () => {
  const args = buildWindowsUpdateInstallArgs(
    'C:\\Users\\alice\\AppData\\Local\\Temp\\PA-Desktop-Console-0.0.6-win-x64.msi',
    'D:\\Apps\\PA Desktop Console'
  )
  assert.deepEqual(args, [
    '/i',
    'C:\\Users\\alice\\AppData\\Local\\Temp\\PA-Desktop-Console-0.0.6-win-x64.msi',
    '/qb',
    '/norestart',
    'APPLICATIONFOLDER=D:\\Apps\\PA Desktop Console'
  ])
})

test('update installer omits empty install directory override', () => {
  const args = buildWindowsUpdateInstallArgs('update.msi', '  ')
  assert.deepEqual(args, ['/i', 'update.msi', '/qb', '/norestart'])
})
