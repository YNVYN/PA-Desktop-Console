import test from 'node:test'
import assert from 'node:assert/strict'
import type { ContentUpdateInfo } from '../src/renderer/src/lib/panosOperations'
import {
  ANTIVIRUS_CHECK_COMMAND,
  ANTIVIRUS_DOWNLOAD_LATEST_COMMAND,
  ANTIVIRUS_INFO_COMMAND,
  ANTIVIRUS_INSTALL_LATEST_COMMAND,
  CONTENT_CHECK_TIMEOUT_MS,
  buildContentUpdatePlan,
  checkContentLibraryCommand,
  contentLibraryMeta,
  currentLibraryVersion,
  downloadContentLibraryCommand,
  installContentLibraryCommand,
  isAntivirusInstalled,
  isEmptyContentVersion,
  latestContentEntry,
  latestContentVersion,
  parseContentJob,
  parseContentJobId,
  parseContentSystemVersions
} from '../src/renderer/src/lib/contentUpdate'

function entry(
  version: string,
  releasedOn: string,
  options: { current?: string; downloaded?: string; features?: string } = {}
): ContentUpdateInfo['entries'][number] {
  return {
    version,
    filename: `panup-${version}`,
    features: options.features ?? 'Apps, Threats',
    type: 'Full',
    size: '125',
    sha256: '',
    releasedOn,
    downloaded: options.downloaded ?? 'no',
    current: options.current ?? 'no',
    latest: '',
    releaseNotes: '',
    groupKey: 'content'
  }
}

test('system versions detect an empty antivirus library', () => {
  const installed = parseContentSystemVersions(
    '<response><result><system><sw-version>11.1.16-h6</sw-version><app-version>9193-10452</app-version><av-version>5790-6318</av-version><threat-version>9193-10452</threat-version><wildfire-version>1148522-1153254</wildfire-version><url-filtering-version>20261230.20127</url-filtering-version></system></result></response>'
  )
  assert.equal(installed.appVersion, '9193-10452')
  assert.equal(installed.avVersion, '5790-6318')
  assert.equal(installed.swVersion, '11.1.16-h6')
  assert.equal(installed.wildfireVersion, '1148522-1153254')
  assert.equal(isAntivirusInstalled(installed), true)
  assert.equal(currentLibraryVersion('content', installed), '9193-10452')
  assert.equal(currentLibraryVersion('anti-virus', installed), '5790-6318')

  const empty = parseContentSystemVersions(
    '<response><result><system><app-version>8790-8462</app-version><av-version>0</av-version></system></result></response>'
  )
  assert.equal(isAntivirusInstalled(empty), false)
  assert.equal(isEmptyContentVersion('0'), true)
  assert.equal(isEmptyContentVersion('unknown'), true)
  assert.equal(isEmptyContentVersion('5790-6318'), false)
})

test('latest available version is computed from release time, not a latest flag', () => {
  const info: ContentUpdateInfo = {
    lastUpdatedAt: '2026/12/30 03:00:05 CST',
    message: '',
    entries: [
      entry('9193-10452', '2026/12/29 04:14:23 CST', { current: 'yes', downloaded: 'yes' }),
      entry('9194-10457', '2026/12/30 02:34:29 CST'),
      entry('9182-10393', '2026/12/04 06:33:02 CST')
    ]
  }
  assert.equal(info.entries.some((item) => item.latest === 'yes'), false)
  assert.equal(latestContentEntry(info)?.version, '9194-10457')
  assert.equal(latestContentEntry(info)?.downloaded, 'no')
  assert.equal(latestContentVersion(info), '9194-10457')
  assert.equal(latestContentVersion({ lastUpdatedAt: 'never', message: '', entries: [] }), '')

  const avInfo: ContentUpdateInfo = {
    lastUpdatedAt: '',
    message: '',
    entries: [
      entry('5790-6318', '2026/12/29 20:00:03 CST', { current: 'yes', features: 'virus' }),
      entry('5791-6319', '2026/12/30 01:00:03 CST', { features: 'virus' })
    ]
  }
  assert.equal(latestContentVersion(avInfo), '5791-6319')
})

test('both selected libraries run content first and re-check antivirus', () => {
  const plan = buildContentUpdatePlan({
    selectedLibraries: ['anti-virus', 'content'],
    antivirusInstalled: false
  })
  assert.equal(plan.error, undefined)
  assert.deepEqual(
    plan.steps.map((step) => step.id),
    [
      'content:check',
      'content:download',
      'content:install',
      'anti-virus:check',
      'anti-virus:download',
      'anti-virus:install'
    ]
  )
  assert.equal(plan.steps[3].zh, '再次检查病毒库')
  assert.equal(plan.steps[3].en, 'Checking Antivirus again')
  assert.equal(plan.steps[1].zh, '下载应用和威胁库最新版本')
  assert.equal(plan.steps[5].en, 'Installing latest Antivirus')
})

test('both selected libraries use the same dependency order when antivirus exists', () => {
  const plan = buildContentUpdatePlan({
    selectedLibraries: ['content', 'anti-virus'],
    antivirusInstalled: true
  })
  assert.equal(plan.error, undefined)
  assert.deepEqual(
    plan.steps.map((step) => step.library),
    ['content', 'content', 'content', 'anti-virus', 'anti-virus', 'anti-virus']
  )
  assert.equal(plan.steps[3].zh, '再次检查病毒库')
})

test('single-library plans validate the empty-antivirus dependency', () => {
  const contentOnly = buildContentUpdatePlan({
    selectedLibraries: ['content'],
    antivirusInstalled: true
  })
  assert.deepEqual(
    contentOnly.steps.map((step) => step.id),
    ['content:check', 'content:download', 'content:install']
  )

  const avOnly = buildContentUpdatePlan({
    selectedLibraries: ['anti-virus'],
    antivirusInstalled: true
  })
  assert.deepEqual(
    avOnly.steps.map((step) => step.id),
    ['anti-virus:check', 'anti-virus:download', 'anti-virus:install']
  )
  assert.equal(avOnly.steps[0].zh, '检查病毒库')

  const emptyAvOnly = buildContentUpdatePlan({
    selectedLibraries: ['anti-virus'],
    antivirusInstalled: false
  })
  assert.equal(emptyAvOnly.error?.code, 'antivirus-requires-content')
  assert.deepEqual(emptyAvOnly.steps, [])

  const empty = buildContentUpdatePlan({ selectedLibraries: [], antivirusInstalled: true })
  assert.equal(empty.error?.code, 'no-selection')
})

test('content and antivirus commands match the PAN-OS XML API', () => {
  assert.equal(
    checkContentLibraryCommand('content'),
    '<request><content><upgrade><check/></upgrade></content></request>'
  )
  assert.equal(
    checkContentLibraryCommand('anti-virus'),
    '<request><anti-virus><upgrade><check/></upgrade></anti-virus></request>'
  )
  assert.equal(
    downloadContentLibraryCommand('content'),
    '<request><content><upgrade><download><latest/></download></upgrade></content></request>'
  )
  assert.equal(
    installContentLibraryCommand('content'),
    '<request><content><upgrade><install><version>latest</version></install></upgrade></content></request>'
  )
  assert.equal(
    downloadContentLibraryCommand('anti-virus'),
    '<request><anti-virus><upgrade><download><latest/></download></upgrade></anti-virus></request>'
  )
  assert.equal(
    installContentLibraryCommand('anti-virus'),
    '<request><anti-virus><upgrade><install><version>latest</version></install></upgrade></anti-virus></request>'
  )
  assert.equal(
    ANTIVIRUS_INFO_COMMAND,
    '<request><anti-virus><upgrade><info/></upgrade></anti-virus></request>'
  )
  assert.equal(ANTIVIRUS_CHECK_COMMAND, checkContentLibraryCommand('anti-virus'))
  assert.equal(ANTIVIRUS_DOWNLOAD_LATEST_COMMAND, downloadContentLibraryCommand('anti-virus'))
  assert.equal(ANTIVIRUS_INSTALL_LATEST_COMMAND, installContentLibraryCommand('anti-virus'))
  assert.ok(CONTENT_CHECK_TIMEOUT_MS >= 120_000)
  assert.equal(contentLibraryMeta('content').shortZh, '应用和威胁库')
})

test('job responses expose id, state, progress and failure details', () => {
  assert.equal(
    parseContentJobId('<response status="success" code="19"><result><job>299</job></result></response>'),
    '299'
  )
  assert.equal(
    parseContentJobId('<response><result><job><id>300</id><status>ACT</status></job></result></response>'),
    '300'
  )
  assert.equal(parseContentJobId('<response><result><msg>completed</msg></result></response>'), null)

  const active = parseContentJob(
    '<response><result><job><id>299</id><status>ACT</status><result>PEND</result><progress>42%</progress><details><line>Downloading</line><line>Waiting</line></details><warnings><line>Low disk</line></warnings></job></result></response>'
  )
  assert.equal(active.id, '299')
  assert.equal(active.status, 'ACT')
  assert.equal(active.finished, false)
  assert.equal(active.progress, 42)
  assert.deepEqual(active.details, ['Downloading', 'Waiting'])
  assert.deepEqual(active.warnings, ['Low disk'])

  const finished = parseContentJob(
    '<response><result><job><id>299</id><status>FIN</status><result>OK</result><progress>2026/12/30 03:00:05</progress><details><line>Job completed successfully</line></details></job></result></response>',
    '299'
  )
  assert.equal(finished.finished, true)
  assert.equal(finished.succeeded, true)
  assert.equal(finished.progress, null)

  const failed = parseContentJob(
    '<response><result><job><id>300</id><status>FIN</status><result>FAIL</result><details><line>Download failed</line></details></job></result></response>',
    '300'
  )
  assert.equal(failed.finished, true)
  assert.equal(failed.succeeded, false)
})
