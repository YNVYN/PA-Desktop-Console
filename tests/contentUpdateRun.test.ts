import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ANTIVIRUS_DOWNLOAD_LATEST_COMMAND,
  ANTIVIRUS_INSTALL_LATEST_COMMAND,
  CONTENT_DOWNLOAD_LATEST_COMMAND,
  CONTENT_INSTALL_LATEST_COMMAND,
  buildContentUpdatePlan,
  type ContentJob
} from '../src/renderer/src/lib/contentUpdate'
import {
  getContentUpdateRunSnapshot,
  startContentUpdateRun,
  type ContentUpdateRunRuntime
} from '../src/renderer/src/lib/contentUpdateRun'
import type { ContentUpdateInfo } from '../src/renderer/src/lib/panosOperations'

const FINISHED_JOB: ContentJob = {
  id: '101',
  status: 'FIN',
  result: 'OK',
  progress: null,
  details: ['Job completed successfully'],
  warnings: [],
  finished: true,
  succeeded: true
}

const AVAILABLE_INFO: ContentUpdateInfo = {
  lastUpdatedAt: '2026/12/30 03:00:05 CST',
  message: '',
  entries: [
    {
      version: '9194-10457',
      filename: 'panupv2-all-contents-9194-10457',
      features: 'Apps, Threats',
      type: 'Full',
      size: '125',
      sha256: '',
      releasedOn: '2026/12/30 02:34:29 CST',
      downloaded: 'no',
      current: 'no',
      latest: '',
      releaseNotes: '',
      groupKey: 'content'
    }
  ]
}

function successRuntime(calls: string[]): ContentUpdateRunRuntime {
  return {
    checkContentLibrary: async (library) => {
      calls.push(`check:${library}`)
      return AVAILABLE_INFO
    },
    runContentOperation: async (command, options) => {
      const label =
        command === CONTENT_DOWNLOAD_LATEST_COMMAND
          ? 'content:download'
          : command === CONTENT_INSTALL_LATEST_COMMAND
            ? 'content:install'
            : command === ANTIVIRUS_DOWNLOAD_LATEST_COMMAND
              ? 'anti-virus:download'
              : command === ANTIVIRUS_INSTALL_LATEST_COMMAND
                ? 'anti-virus:install'
                : 'unknown'
      calls.push(label)
      options?.onJobUpdate?.(FINISHED_JOB)
      return { raw: '', job: FINISHED_JOB }
    }
  }
}

test('the run store keeps in-flight progress and completes the two-phase order', async () => {
  const calls: string[] = []
  const notifications: Array<{ message: string; tone?: string }> = []
  const plan = buildContentUpdatePlan({
    selectedLibraries: ['content', 'anti-virus'],
    antivirusInstalled: false
  })
  const runPromise = startContentUpdateRun({
    plan,
    isEnglish: false,
    notify: (message, tone) => notifications.push({ message, tone }),
    runtime: successRuntime(calls)
  })

  const inFlight = getContentUpdateRunSnapshot()
  assert.equal(inFlight.running, true)
  assert.deepEqual(inFlight.selectedLibraries, ['content', 'anti-virus'])
  assert.equal(inFlight.activeStepId, 'content:check')
  assert.equal(inFlight.steps.length, 6)
  assert.equal(inFlight.steps[0].status, 'active')

  await runPromise
  const finished = getContentUpdateRunSnapshot()
  assert.equal(finished.running, false)
  assert.equal(finished.completed, true)
  assert.equal(finished.error, '')
  assert.equal(finished.activeStepId, '')
  assert.equal(finished.steps.every((step) => step.status === 'done'), true)
  assert.deepEqual(calls, [
    'check:content',
    'content:download',
    'content:install',
    'check:anti-virus',
    'anti-virus:download',
    'anti-virus:install'
  ])
  assert.equal(finished.steps[1].detail?.startsWith('作业 101'), true)
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0]?.tone, 'success')
  assert.match(notifications[0]?.message ?? '', /完成/)
})

test('a failed run stores its error and does not mark the plan complete', async () => {
  const notifications: Array<{ message: string; tone?: string }> = []
  const plan = buildContentUpdatePlan({
    selectedLibraries: ['content'],
    antivirusInstalled: true
  })
  await startContentUpdateRun({
    plan,
    isEnglish: false,
    notify: (message, tone) => notifications.push({ message, tone }),
    runtime: {
      checkContentLibrary: async () => ({ ...AVAILABLE_INFO, entries: [] }),
      runContentOperation: async () => ({ raw: '', job: null })
    }
  })
  const failed = getContentUpdateRunSnapshot()
  assert.equal(failed.running, false)
  assert.equal(failed.completed, false)
  assert.match(failed.error, /未报告任何可用更新/)
  assert.equal(failed.steps[0].status, 'error')
  assert.equal(failed.steps[1].status, 'pending')
  assert.equal(notifications[0]?.tone, 'error')
})
