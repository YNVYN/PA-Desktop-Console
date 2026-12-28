import fs from 'node:fs'
import path from 'node:path'
import { buildMainReleaseNotes, type ReleaseNotesInput } from './releaseNotes'

function requiredEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing environment variable: ${name}`)
  return value
}

const packagePath = path.resolve('package.json')
const version = (JSON.parse(fs.readFileSync(packagePath, 'utf8')) as { version: string }).version
const input: ReleaseNotesInput = {
  version,
  nsisName: requiredEnv('NSIS_NAME'),
  nsisSha: requiredEnv('NSIS_SHA'),
  blockmapName: requiredEnv('BLOCKMAP_NAME'),
  portableZip: requiredEnv('PORTABLE_ZIP'),
  portableZipSha: requiredEnv('PORTABLE_ZIP_SHA')
}

const releaseDir = path.resolve('release')
fs.mkdirSync(releaseDir, { recursive: true })
fs.writeFileSync(path.join(releaseDir, 'RELEASE_NOTES.md'), buildMainReleaseNotes(input), 'utf8')
console.log('Release notes written.')
