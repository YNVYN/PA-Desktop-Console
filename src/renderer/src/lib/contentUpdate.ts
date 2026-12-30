import {
  CONTENT_CHECK_COMMAND,
  CONTENT_INFO_COMMAND,
  parseContentUpdates,
  runPanosOperation,
  type ContentUpdateInfo
} from './panosOperations'

export const SYSTEM_INFO_COMMAND = '<show><system><info></info></system></show>'
export const CONTENT_DOWNLOAD_LATEST_COMMAND =
  '<request><content><upgrade><download><latest/></download></upgrade></content></request>'
export const CONTENT_INSTALL_LATEST_COMMAND =
  '<request><content><upgrade><install><version>latest</version></install></upgrade></content></request>'
export const ANTIVIRUS_INFO_COMMAND =
  '<request><anti-virus><upgrade><info/></upgrade></anti-virus></request>'
export const ANTIVIRUS_CHECK_COMMAND =
  '<request><anti-virus><upgrade><check/></upgrade></anti-virus></request>'
export const ANTIVIRUS_DOWNLOAD_LATEST_COMMAND =
  '<request><anti-virus><upgrade><download><latest/></download></upgrade></anti-virus></request>'
export const ANTIVIRUS_INSTALL_LATEST_COMMAND =
  '<request><anti-virus><upgrade><install><version>latest</version></install></upgrade></anti-virus></request>'

/** Timeouts for the long-running content operations. */
export const CONTENT_CHECK_TIMEOUT_MS = 180_000
export const CONTENT_OPERATION_TIMEOUT_MS = 60_000
export const CONTENT_JOB_TIMEOUT_MS = 30 * 60_000
export const CONTENT_JOB_POLL_INTERVAL_MS = 1_500

export type ContentLibraryId = 'content' | 'anti-virus'
export type ContentUpdateStepKind = 'check' | 'download' | 'install'
export type ContentUpdatePlanErrorCode = 'no-selection' | 'antivirus-requires-content'

export interface ContentLibraryMeta {
  id: ContentLibraryId
  en: string
  zh: string
  shortEn: string
  shortZh: string
}

export const CONTENT_LIBRARIES: ContentLibraryMeta[] = [
  {
    id: 'content',
    en: 'Applications and Threats',
    zh: '应用和威胁库',
    shortEn: 'Applications and Threats',
    shortZh: '应用和威胁库'
  },
  {
    id: 'anti-virus',
    en: 'Antivirus',
    zh: '病毒库',
    shortEn: 'Antivirus',
    shortZh: '病毒库'
  }
]

export function contentLibraryMeta(library: ContentLibraryId): ContentLibraryMeta {
  return CONTENT_LIBRARIES.find((item) => item.id === library) ?? CONTENT_LIBRARIES[0]
}

export interface ContentSystemVersions {
  swVersion: string
  appVersion: string
  avVersion: string
  threatVersion: string
  wildfireVersion: string
  urlFilteringVersion: string
  globalProtectDatafileVersion: string
  globalProtectClientVersion: string
}

export function parseContentSystemVersions(raw: string): ContentSystemVersions {
  return {
    swVersion: xmlTag(raw, 'sw-version'),
    appVersion: xmlTag(raw, 'app-version'),
    avVersion: xmlTag(raw, 'av-version'),
    threatVersion: xmlTag(raw, 'threat-version'),
    wildfireVersion: xmlTag(raw, 'wildfire-version'),
    urlFilteringVersion: xmlTag(raw, 'url-filtering-version'),
    globalProtectDatafileVersion: xmlTag(raw, 'global-protect-datafile-version'),
    globalProtectClientVersion: xmlTag(raw, 'global-protect-client-package-version')
  }
}

export function isEmptyContentVersion(version: string): boolean {
  const value = version.trim().toLowerCase()
  return value === '' || value === '0' || value === 'none' || value === 'unknown'
}

export function isAntivirusInstalled(versions: ContentSystemVersions): boolean {
  return !isEmptyContentVersion(versions.avVersion)
}

export function currentLibraryVersion(
  library: ContentLibraryId,
  versions: ContentSystemVersions
): string {
  return library === 'content' ? versions.appVersion : versions.avVersion
}

export interface ContentUpdateStep {
  id: string
  library: ContentLibraryId
  kind: ContentUpdateStepKind
  en: string
  zh: string
}

export interface ContentUpdatePlanError {
  code: ContentUpdatePlanErrorCode
  library?: ContentLibraryId
}

export interface ContentUpdatePlan {
  steps: ContentUpdateStep[]
  error?: ContentUpdatePlanError
}

function stepLabels(
  kind: ContentUpdateStepKind,
  library: ContentLibraryId
): { en: string; zh: string } {
  const meta = contentLibraryMeta(library)
  if (kind === 'check') {
    return {
      en: `Checking ${meta.shortEn}`,
      zh: `检查${meta.shortZh}`
    }
  }
  if (kind === 'download') {
    return {
      en: `Downloading latest ${meta.shortEn}`,
      zh: `下载${meta.shortZh}最新版本`
    }
  }
  return {
    en: `Installing latest ${meta.shortEn}`,
    zh: `安装${meta.shortZh}最新版本`
  }
}

/**
 * Build the ordered update plan. PAN-OS requires Applications and Threats to be
 * installed before Antivirus can be downloaded, so content always comes first;
 * Antivirus is checked again after the content install (the required
 * two-phase flow). If Antivirus is empty, Applications and Threats must be part
 * of the selection.
 */
export function buildContentUpdatePlan(input: {
  selectedLibraries: readonly ContentLibraryId[]
  antivirusInstalled: boolean
}): ContentUpdatePlan {
  const selected = new Set(input.selectedLibraries)
  if (selected.size === 0) {
    return { steps: [], error: { code: 'no-selection' } }
  }
  if (selected.has('anti-virus') && !selected.has('content') && !input.antivirusInstalled) {
    return {
      steps: [],
      error: { code: 'antivirus-requires-content', library: 'content' }
    }
  }

  const steps: ContentUpdateStep[] = []
  const appendLibrary = (library: ContentLibraryId, antivirusRecheck: boolean): void => {
    for (const kind of ['check', 'download', 'install'] as const) {
      const labels = stepLabels(kind, library)
      if (antivirusRecheck && library === 'anti-virus' && kind === 'check') {
        labels.en = 'Checking Antivirus again'
        labels.zh = '再次检查病毒库'
      }
      steps.push({
        id: `${library}:${kind}`,
        library,
        kind,
        en: labels.en,
        zh: labels.zh
      })
    }
  }
  const bothSelected = selected.has('content') && selected.has('anti-virus')
  if (selected.has('content')) appendLibrary('content', false)
  if (selected.has('anti-virus')) appendLibrary('anti-virus', bothSelected)
  return { steps }
}

export interface ContentJob {
  id: string
  status: string
  result: string
  progress: number | null
  details: string[]
  warnings: string[]
  finished: boolean
  succeeded: boolean
}

export class ContentUpdateOperationError extends Error {
  readonly code: 'job-timeout' | 'job-failed'
  readonly details: string[]

  constructor(code: 'job-timeout' | 'job-failed', message: string, details: string[] = []) {
    super(message)
    this.name = 'ContentUpdateOperationError'
    this.code = code
    this.details = details
  }
}

function xmlTag(raw: string, tag: string): string {
  const match = raw.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'))
  if (!match) return ''
  return decodeXmlText(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function decodeXmlText(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

function xmlLines(raw: string, container: string): string[] {
  const match = raw.match(new RegExp(`<${container}>([\\s\\S]*?)</${container}>`, 'i'))
  if (!match) return []
  const lines = [...match[1].matchAll(/<line>([\s\S]*?)<\/line>/gi)].map((item) =>
    decodeXmlText(item[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')).trim()
  )
  if (lines.length > 0) return lines.filter(Boolean)
  const text = decodeXmlText(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')).trim()
  return text ? [text] : []
}

export function parseContentJobId(raw: string): string | null {
  const direct = raw.match(/<job>\s*(\d+)\s*<\/job>/i)
  if (direct) return direct[1]
  const nested = raw.match(/<job>[\s\S]*?<id>\s*(\d+)\s*<\/id>[\s\S]*?<\/job>/i)
  return nested ? nested[1] : null
}

export function parseContentJob(raw: string, fallbackId = ''): ContentJob {
  const blockMatch = raw.match(/<job>([\s\S]*?)<\/job>/i)
  const block = blockMatch ? blockMatch[1] : raw
  const status = xmlTag(block, 'status') || 'UNKNOWN'
  const result = xmlTag(block, 'result') || 'PEND'
  const progressText = xmlTag(block, 'progress')
  const matchPercent = progressText.match(/^(\d{1,3})(?:%)?$/)
  const progress =
    matchPercent && Number(matchPercent[1]) <= 100 && status !== 'FIN'
      ? Number(matchPercent[1])
      : null
  return {
    id: xmlTag(block, 'id') || fallbackId,
    status,
    result,
    progress,
    details: xmlLines(block, 'details'),
    warnings: xmlLines(block, 'warnings'),
    finished: status === 'FIN',
    succeeded: status === 'FIN' && result === 'OK'
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, ms))
}

/** Poll a content download/install job until it finishes or times out. */
export async function waitForContentJob(
  jobId: string,
  options: {
    intervalMs?: number
    timeoutMs?: number
    pollTimeoutMs?: number
    onUpdate?: (job: ContentJob) => void
  } = {}
): Promise<ContentJob> {
  const intervalMs = options.intervalMs ?? CONTENT_JOB_POLL_INTERVAL_MS
  const timeoutMs = options.timeoutMs ?? CONTENT_JOB_TIMEOUT_MS
  const pollTimeoutMs = options.pollTimeoutMs ?? 30_000
  const started = Date.now()
  let last: ContentJob | null = null
  for (;;) {
    const raw = await runPanosOperation(`<show><jobs><id>${jobId}</id></jobs></show>`, {
      timeoutMs: pollTimeoutMs
    })
    last = parseContentJob(raw, jobId)
    options.onUpdate?.(last)
    if (last.finished) {
      if (!last.succeeded) {
        const detail = [...last.details, ...last.warnings].filter(Boolean).slice(-3).join(' · ')
        throw new ContentUpdateOperationError(
          'job-failed',
          `Content job ${jobId} finished with status ${last.status}/${last.result}${detail ? `: ${detail}` : ''}`,
          [...last.details, ...last.warnings]
        )
      }
      return last
    }
    if (Date.now() - started > timeoutMs) {
      throw new ContentUpdateOperationError(
        'job-timeout',
        `Timed out waiting for content job ${jobId}`,
        last.details
      )
    }
    await sleep(intervalMs)
  }
}

export async function runContentOperation(
  command: string,
  options: {
    enqueueTimeoutMs?: number
    jobTimeoutMs?: number
    intervalMs?: number
    pollTimeoutMs?: number
    onJobUpdate?: (job: ContentJob) => void
  } = {}
): Promise<{ raw: string; job: ContentJob | null }> {
  const raw = await runPanosOperation(command, {
    timeoutMs: options.enqueueTimeoutMs ?? CONTENT_OPERATION_TIMEOUT_MS
  })
  const jobId = parseContentJobId(raw)
  if (!jobId) return { raw, job: null }
  const job = await waitForContentJob(jobId, {
    intervalMs: options.intervalMs,
    timeoutMs: options.jobTimeoutMs,
    pollTimeoutMs: options.pollTimeoutMs,
    onUpdate: options.onJobUpdate
  })
  return { raw, job }
}

export async function getContentSystemVersions(): Promise<ContentSystemVersions> {
  return parseContentSystemVersions(await runPanosOperation(SYSTEM_INFO_COMMAND))
}

export async function getContentLibraryInfo(library: ContentLibraryId): Promise<ContentUpdateInfo> {
  const command = library === 'content' ? CONTENT_INFO_COMMAND : ANTIVIRUS_INFO_COMMAND
  return parseContentUpdates(await runPanosOperation(command))
}

export function checkContentLibraryCommand(library: ContentLibraryId): string {
  return library === 'content' ? CONTENT_CHECK_COMMAND : ANTIVIRUS_CHECK_COMMAND
}

export function downloadContentLibraryCommand(library: ContentLibraryId): string {
  return library === 'content' ? CONTENT_DOWNLOAD_LATEST_COMMAND : ANTIVIRUS_DOWNLOAD_LATEST_COMMAND
}

export function installContentLibraryCommand(library: ContentLibraryId): string {
  return library === 'content' ? CONTENT_INSTALL_LATEST_COMMAND : ANTIVIRUS_INSTALL_LATEST_COMMAND
}

/** Run a check and then refresh the library's available-version list. */
export async function checkContentLibrary(library: ContentLibraryId): Promise<ContentUpdateInfo> {
  await runPanosOperation(checkContentLibraryCommand(library), {
    timeoutMs: CONTENT_CHECK_TIMEOUT_MS
  })
  return getContentLibraryInfo(library)
}

/** Newest advertised entry, using the fixed `YYYY/MM/DD HH:MM:SS` release timestamp. */
export function latestContentEntry(info: ContentUpdateInfo) {
  let newest = null
  for (const entry of info.entries) {
    if (!newest) {
      newest = entry
      continue
    }
    const left = entry.releasedOn || ''
    const right = newest.releasedOn || ''
    if (left > right) newest = entry
  }
  return newest
}

export function latestContentVersion(info: ContentUpdateInfo): string {
  return latestContentEntry(info)?.version ?? ''
}
