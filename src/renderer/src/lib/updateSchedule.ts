import { unwrap } from './api'
import {
  buildXPath,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement,
  type PathStep,
  type XmlElement
} from './configSchema'
import { schemaPathToSteps } from './webuiConfig'

export const UPDATE_SCHEDULE_SCHEMA_PATH =
  'devices.entry.deviceconfig.system.update-schedule'

export type UpdateScheduleType =
  | 'anti-virus'
  | 'threats'
  | 'global-protect-clientless-vpn'
  | 'global-protect-datafile'
  | 'wildfire'
  | 'wf-private'

export type UpdateScheduleBranch =
  | 'none'
  | 'every-5-mins'
  | 'every-15-mins'
  | 'every-30-mins'
  | 'every-min'
  | 'hourly'
  | 'every-hour'
  | 'daily'
  | 'weekly'
  | 'real-time'

export interface UpdateScheduleBranchMeta {
  key: UpdateScheduleBranch
  zh: string
  en: string
  minuteField?: { min: number; max: number; zh: string; en: string }
  timeField?: boolean
  dayField?: boolean
  actionField?: boolean
  disableNewContent?: boolean
}

export interface UpdateScheduleTypeMeta {
  type: UpdateScheduleType
  configTag: string
  zh: string
  en: string
  branches: UpdateScheduleBranchMeta[]
  threshold: boolean
  newAppThreshold: boolean
  actionOrder: string[]
  syncField: 'top' | 'branch' | null
}

export interface UpdateScheduleDraft {
  branch: UpdateScheduleBranch
  minute: string
  time: string
  day: string
  action: string
  disableNewContent: boolean
  threshold: string
  newAppThreshold: string
  syncToPeer: string
}

const ACTION_DEFAULT = ['None', 'download-only', 'download-and-install']
const ACTION_GP = ['None', 'download-and-install', 'download-only']
const DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const

export const UPDATE_SCHEDULE_DAY_OPTIONS: Array<{ value: string; zh: string; en: string }> = [
  { value: 'sunday', zh: '星期日', en: 'Sunday' },
  { value: 'monday', zh: '星期一', en: 'Monday' },
  { value: 'tuesday', zh: '星期二', en: 'Tuesday' },
  { value: 'wednesday', zh: '星期三', en: 'Wednesday' },
  { value: 'thursday', zh: '星期四', en: 'Thursday' },
  { value: 'friday', zh: '星期五', en: 'Friday' },
  { value: 'saturday', zh: '星期六', en: 'Saturday' }
]

// Values and ordering come from the real WebUI's UpdateScheduleViewer fields
// and the server-provided update-schedule schema. Keep the menu labels aligned
// with the WebUI's schedule dialogs rather than exposing raw schema choices.
export const UPDATE_SCHEDULE_TYPES: UpdateScheduleTypeMeta[] = [
  {
    type: 'anti-virus',
    configTag: 'anti-virus',
    zh: '防病毒软件更新调度',
    en: 'Antivirus Update Schedule',
    threshold: true,
    newAppThreshold: false,
    actionOrder: ACTION_DEFAULT,
    syncField: 'top',
    branches: [
      { key: 'none', zh: '无 (手动)', en: 'None (Manual)' },
      {
        key: 'hourly',
        zh: '每小时',
        en: 'Every Hour',
        minuteField: { min: 0, max: 59, zh: '超过一小时的分钟数', en: 'Minutes Past Hour' },
        actionField: true
      },
      { key: 'daily', zh: '日常', en: 'Daily', timeField: true, actionField: true },
      { key: 'weekly', zh: '每周', en: 'Weekly', dayField: true, timeField: true, actionField: true }
    ]
  },
  {
    type: 'threats',
    configTag: 'threats',
    zh: '应用程序和威胁更新计划',
    en: 'Applications and Threats Update Schedule',
    threshold: true,
    newAppThreshold: true,
    actionOrder: ACTION_DEFAULT,
    syncField: 'top',
    branches: [
      { key: 'none', zh: '无 (手动)', en: 'None (Manual)' },
      {
        key: 'every-30-mins',
        zh: '每 30 分钟',
        en: 'Every 30 Minutes',
        minuteField: { min: 0, max: 29, zh: '超过半小时的分钟数', en: 'Minutes Past Half-Hour' },
        actionField: true,
        disableNewContent: true
      },
      {
        key: 'hourly',
        zh: '每小时',
        en: 'Every Hour',
        minuteField: { min: 0, max: 59, zh: '超过一小时的分钟数', en: 'Minutes Past Hour' },
        actionField: true,
        disableNewContent: true
      },
      { key: 'daily', zh: '日常', en: 'Daily', timeField: true, actionField: true, disableNewContent: true },
      { key: 'weekly', zh: '每周', en: 'Weekly', dayField: true, timeField: true, actionField: true, disableNewContent: true }
    ]
  },
  {
    type: 'global-protect-clientless-vpn',
    configTag: 'global-protect-clientless-vpn',
    zh: 'GlobalProtect 无客户端 VPN 更新计划',
    en: 'GlobalProtect Clientless VPN Update Schedule',
    threshold: false,
    newAppThreshold: false,
    actionOrder: ACTION_GP,
    syncField: null,
    branches: [
      { key: 'none', zh: '无 (手动)', en: 'None (Manual)' },
      {
        key: 'hourly',
        zh: '每小时',
        en: 'Every Hour',
        minuteField: { min: 0, max: 59, zh: '超过一小时的分钟数', en: 'Minutes Past Hour' },
        actionField: true
      },
      { key: 'daily', zh: '日常', en: 'Daily', timeField: true, actionField: true },
      { key: 'weekly', zh: '每周', en: 'Weekly', dayField: true, timeField: true, actionField: true }
    ]
  },
  {
    type: 'global-protect-datafile',
    configTag: 'global-protect-datafile',
    zh: 'GlobalProtect 数据文件的更新调度',
    en: 'GlobalProtect Data File Update Schedule',
    threshold: false,
    newAppThreshold: false,
    actionOrder: ACTION_GP,
    syncField: null,
    branches: [
      { key: 'none', zh: '无 (手动)', en: 'None (Manual)' },
      {
        key: 'hourly',
        zh: '每小时',
        en: 'Every Hour',
        minuteField: { min: 0, max: 59, zh: '超过一小时的分钟数', en: 'Minutes Past Hour' },
        actionField: true
      },
      { key: 'daily', zh: '日常', en: 'Daily', timeField: true, actionField: true },
      { key: 'weekly', zh: '每周', en: 'Weekly', dayField: true, timeField: true, actionField: true }
    ]
  },
  {
    type: 'wildfire',
    configTag: 'wildfire',
    zh: 'WildFire 更新计划',
    en: 'WildFire Update Schedule',
    threshold: false,
    newAppThreshold: false,
    actionOrder: ACTION_DEFAULT,
    syncField: 'branch',
    branches: [
      { key: 'none', zh: '无 (手动)', en: 'None (Manual)' },
      { key: 'real-time', zh: '实时', en: 'Real-time' },
      { key: 'every-min', zh: '每分钟', en: 'Every Minute', actionField: true },
      {
        key: 'every-15-mins',
        zh: '每 15 分钟',
        en: 'Every 15 Minutes',
        minuteField: { min: 0, max: 14, zh: '超过一刻钟的分钟数', en: 'Minutes Past Quarter-Hour' },
        actionField: true
      },
      {
        key: 'every-30-mins',
        zh: '每 30 分钟',
        en: 'Every 30 Minutes',
        minuteField: { min: 0, max: 29, zh: '超过半小时的分钟数', en: 'Minutes Past Half-Hour' },
        actionField: true
      },
      {
        key: 'every-hour',
        zh: '每小时',
        en: 'Every Hour',
        minuteField: { min: 0, max: 59, zh: '超过一小时的分钟数', en: 'Minutes Past Hour' },
        actionField: true
      }
    ]
  },
  {
    type: 'wf-private',
    configTag: 'wf-private',
    zh: 'WF-Private 更新计划',
    en: 'WF-Private Update Schedule',
    threshold: false,
    newAppThreshold: false,
    actionOrder: ACTION_DEFAULT,
    syncField: 'top',
    branches: [
      { key: 'none', zh: '无 (手动)', en: 'None (Manual)' },
      {
        key: 'every-5-mins',
        zh: '每 5 分钟',
        en: 'Every 5 Minutes',
        minuteField: { min: 0, max: 4, zh: '五分钟经过的分钟数', en: 'Minutes Past Five Minutes' },
        actionField: true
      },
      {
        key: 'every-15-mins',
        zh: '每 15 分钟',
        en: 'Every 15 Minutes',
        minuteField: { min: 0, max: 14, zh: '超过一刻钟的分钟数', en: 'Minutes Past Quarter-Hour' },
        actionField: true
      },
      {
        key: 'every-30-mins',
        zh: '每 30 分钟',
        en: 'Every 30 Minutes',
        minuteField: { min: 0, max: 29, zh: '超过半小时的分钟数', en: 'Minutes Past Half-Hour' },
        actionField: true
      },
      {
        key: 'every-hour',
        zh: '每小时',
        en: 'Every Hour',
        minuteField: { min: 0, max: 59, zh: '超过一小时的分钟数', en: 'Minutes Past Hour' },
        actionField: true
      }
    ]
  }
]

export const UPDATE_SCHEDULE_TYPE_BY_ID = Object.fromEntries(
  UPDATE_SCHEDULE_TYPES.map((meta) => [meta.type, meta])
) as Record<UpdateScheduleType, UpdateScheduleTypeMeta>

export function scheduleTypeTitle(meta: UpdateScheduleTypeMeta, isEnglish: boolean): string {
  return isEnglish ? meta.en : meta.zh
}

export function scheduleTypeMenuLabel(meta: UpdateScheduleTypeMeta, isEnglish: boolean): string {
  switch (meta.type) {
    case 'anti-virus':
      return isEnglish ? 'Antivirus' : '防病毒软件'
    case 'threats':
      return isEnglish ? 'Applications and Threats' : '应用程序和威胁'
    case 'global-protect-clientless-vpn':
      return isEnglish ? 'GlobalProtect Clientless VPN' : 'GlobalProtect 无客户端 VPN'
    case 'global-protect-datafile':
      return isEnglish ? 'GlobalProtect Data File' : 'GlobalProtect 数据文件'
    case 'wildfire':
      return 'WildFire'
    case 'wf-private':
      return 'WF-Private'
  }
}

export function scheduleBranchLabel(
  branch: UpdateScheduleBranchMeta,
  isEnglish: boolean
): string {
  return isEnglish ? branch.en : branch.zh
}

export function updateScheduleSteps(): PathStep[] {
  const steps = schemaPathToSteps(UPDATE_SCHEDULE_SCHEMA_PATH, 'vsys1')
  if (!steps) throw new Error('无法解析更新调度路径')
  return steps
}

export function updateScheduleXPath(): string {
  return buildXPath(updateScheduleSteps())
}

function child(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((item) => item.tag === tag) ?? null
}

function childText(parent: XmlElement | null | undefined, tag: string): string {
  return child(parent, tag)?.text?.trim() ?? ''
}

function removeChild(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((item) => item.tag !== tag)
}

function setChildText(parent: XmlElement, tag: string, value: string): void {
  const existing = child(parent, tag)
  if (!value) {
    removeChild(parent, tag)
    return
  }
  if (existing) {
    existing.text = value
    existing.children = []
    return
  }
  const element = emptyElement(tag)
  element.text = value
  parent.children.push(element)
}

export function emptyUpdateScheduleDraft(meta: UpdateScheduleTypeMeta): UpdateScheduleDraft {
  return {
    branch: 'none',
    minute: '',
    time: '',
    day: 'sunday',
    action: 'None',
    disableNewContent: false,
    threshold: '',
    newAppThreshold: '',
    syncToPeer: ''
  }
}

const ALL_BRANCH_KEYS = new Set<string>(
  UPDATE_SCHEDULE_TYPES.flatMap((meta) => meta.branches.map((branch) => branch.key))
)

export function updateScheduleDraftFor(
  root: XmlElement | null | undefined,
  meta: UpdateScheduleTypeMeta
): UpdateScheduleDraft {
  const draft = emptyUpdateScheduleDraft(meta)
  const typeNode = child(root, meta.configTag)
  const recurring = child(typeNode, 'recurring')
  if (!recurring) return draft
  const branchMeta = meta.branches.find((branch) => Boolean(child(recurring, branch.key)))
  if (branchMeta) {
    draft.branch = branchMeta.key
    const branchNode = child(recurring, branchMeta.key)
    draft.minute = childText(branchNode, 'at')
    draft.time = branchMeta.timeField ? childText(branchNode, 'at') : ''
    draft.day = childText(branchNode, 'day-of-week') || 'sunday'
    draft.action = childText(branchNode, 'action') || 'None'
    draft.disableNewContent = childText(branchNode, 'disable-new-content') === 'yes'
    draft.syncToPeer = childText(branchNode, 'sync-to-peer')
  }
  if (meta.threshold) draft.threshold = childText(recurring, 'threshold')
  if (meta.newAppThreshold) draft.newAppThreshold = childText(recurring, 'new-app-threshold')
  if (meta.syncField === 'top') draft.syncToPeer = childText(recurring, 'sync-to-peer')
  return draft
}

export function updateScheduleDraftsFromRoot(root: XmlElement | null | undefined): Record<UpdateScheduleType, UpdateScheduleDraft> {
  return Object.fromEntries(
    UPDATE_SCHEDULE_TYPES.map((meta) => [meta.type, updateScheduleDraftFor(root, meta)])
  ) as Record<UpdateScheduleType, UpdateScheduleDraft>
}

export function draftBranchMeta(
  meta: UpdateScheduleTypeMeta,
  branch: UpdateScheduleBranch
): UpdateScheduleBranchMeta | undefined {
  return meta.branches.find((item) => item.key === branch)
}

function normalizeTime(value: string): string {
  return value.trim()
}

function buildBranchElement(
  meta: UpdateScheduleTypeMeta,
  branchMeta: UpdateScheduleBranchMeta,
  draft: UpdateScheduleDraft
): XmlElement {
  const branch = emptyElement(branchMeta.key)
  const action = draft.action || 'None'
  if (branchMeta.dayField) {
    const day = DAY_KEYS.includes(draft.day as (typeof DAY_KEYS)[number]) ? draft.day : 'sunday'
    const dayElement = emptyElement('day-of-week')
    dayElement.text = day
    branch.children.push(dayElement)
  }
  if (branchMeta.timeField) {
    const at = emptyElement('at')
    at.text = normalizeTime(draft.time)
    branch.children.push(at)
  } else if (branchMeta.minuteField) {
    const at = emptyElement('at')
    at.text = draft.minute.trim() || '0'
    branch.children.push(at)
  }
  if (branchMeta.actionField && action !== 'None') {
    const actionElement = emptyElement('action')
    actionElement.text = action
    branch.children.push(actionElement)
  }
  if (branchMeta.disableNewContent && action === 'download-and-install' && draft.disableNewContent) {
    const disable = emptyElement('disable-new-content')
    disable.text = 'yes'
    branch.children.push(disable)
  }
  if (
    meta.syncField === 'branch' &&
    branchMeta.key !== 'none' &&
    branchMeta.key !== 'real-time' &&
    (draft.syncToPeer === 'yes' || draft.syncToPeer === 'no')
  ) {
    const sync = emptyElement('sync-to-peer')
    sync.text = draft.syncToPeer
    branch.children.push(sync)
  }
  return branch
}

function ensureTypeNode(root: XmlElement, meta: UpdateScheduleTypeMeta): XmlElement {
  const existing = child(root, meta.type)
  if (existing) return existing
  const node = emptyElement(meta.type)
  const order = UPDATE_SCHEDULE_TYPES.map((item) => item.type)
  const index = order.indexOf(meta.type)
  let insertAt = root.children.length
  for (let i = 0; i < root.children.length; i += 1) {
    const candidate = root.children[i]
    const candidateIndex = order.indexOf(candidate.tag as UpdateScheduleType)
    if (candidateIndex >= 0 && candidateIndex > index) {
      insertAt = i
      break
    }
  }
  root.children.splice(insertAt, 0, node)
  return node
}

export function applyDraftToRoot(
  root: XmlElement,
  meta: UpdateScheduleTypeMeta,
  draft: UpdateScheduleDraft
): void {
  const typeNode = ensureTypeNode(root, meta)
  let recurring = child(typeNode, 'recurring')
  if (!recurring) {
    recurring = emptyElement('recurring')
    typeNode.children.push(recurring)
  }
  const branchMeta = draftBranchMeta(meta, draft.branch) ?? meta.branches[0]

  recurring.children = recurring.children.filter(
    (item) =>
      !ALL_BRANCH_KEYS.has(item.tag) &&
      item.tag !== 'threshold' &&
      item.tag !== 'new-app-threshold' &&
      item.tag !== 'sync-to-peer'
  )
  recurring.children.unshift(buildBranchElement(meta, branchMeta, draft))

  if (meta.threshold) setChildText(recurring, 'threshold', draft.threshold.trim())
  if (meta.newAppThreshold) setChildText(recurring, 'new-app-threshold', draft.newAppThreshold.trim())
  if (meta.syncField === 'top' && (draft.syncToPeer === 'yes' || draft.syncToPeer === 'no')) {
    setChildText(recurring, 'sync-to-peer', draft.syncToPeer)
  }
}

export interface UpdateScheduleValidation {
  property: 'time' | 'minute' | 'threshold' | 'newAppThreshold'
  message: string
}

export function validateUpdateScheduleDraft(
  meta: UpdateScheduleTypeMeta,
  draft: UpdateScheduleDraft,
  isEnglish: boolean
): UpdateScheduleValidation | null {
  const branch = draftBranchMeta(meta, draft.branch)
  if (branch?.timeField && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(draft.time.trim())) {
    return {
      property: 'time',
      message: isEnglish ? 'Enter a valid time in HH:MM format.' : '请输入 HH:MM 格式的有效时间。'
    }
  }
  if (branch?.minuteField) {
    const value = draft.minute.trim() || '0'
    const number = Number(value)
    if (!/^\d+$/.test(value) || number < branch.minuteField.min || number > branch.minuteField.max) {
      return {
        property: 'minute',
        message: isEnglish
          ? `Enter a whole number between ${branch.minuteField.min} and ${branch.minuteField.max}.`
          : `请输入 ${branch.minuteField.min}–${branch.minuteField.max} 之间的整数。`
      }
    }
  }
  const checkRange = (value: string, property: 'threshold' | 'newAppThreshold', label: string): UpdateScheduleValidation | null => {
    if (!value.trim()) return null
    const number = Number(value)
    if (!/^\d+$/.test(value.trim()) || number < 1 || number > 336) {
      return {
        property,
        message: isEnglish
          ? `${label} must be a whole number between 1 and 336.`
          : `${label}必须为 1–336 之间的整数。`
      }
    }
    return null
  }
  if (meta.threshold) {
    const invalid = checkRange(draft.threshold, 'threshold', isEnglish ? 'Hours' : '小时')
    if (invalid) return invalid
  }
  if (meta.newAppThreshold) {
    const invalid = checkRange(draft.newAppThreshold, 'newAppThreshold', isEnglish ? 'New App-ID threshold' : '新 App-ID 阈值')
    if (invalid) return invalid
  }
  return null
}

export async function fetchUpdateScheduleRoot(): Promise<XmlElement | null> {
  const steps = updateScheduleSteps()
  try {
    const result = await unwrap(
      window.pa.executeRawApi({ action: 'get', xpath: updateScheduleXPath() })
    )
    return parseConfigResponse(result.raw, steps)
  } catch (error) {
    if (isMissingNodeError(error)) return null
    throw error
  }
}

export async function saveUpdateScheduleDraft(
  meta: UpdateScheduleTypeMeta,
  draft: UpdateScheduleDraft
): Promise<void> {
  const fresh = await fetchUpdateScheduleRoot()
  const root = fresh ?? emptyElement('update-schedule')
  applyDraftToRoot(root, meta, draft)
  const xpath = updateScheduleXPath()
  const element = serializeElement(root)
  try {
    await unwrap(
      window.pa.executeRawApi({
        action: 'edit',
        xpath,
        element
      })
    )
  } catch (error) {
    if (fresh === null && isMissingNodeError(error)) {
      const parentXPath = buildXPath(updateScheduleSteps().slice(0, -1))
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: parentXPath,
          element
        })
      )
      return
    }
    throw error
  }
}

export function scheduleSummary(
  meta: UpdateScheduleTypeMeta,
  draft: UpdateScheduleDraft,
  isEnglish: boolean
): string {
  const branch = draftBranchMeta(meta, draft.branch)
  if (!branch || branch.key === 'none') return isEnglish ? 'None' : '无'
  const actionText = draft.action && draft.action !== 'None'
    ? ` (${draft.action})`
    : ''
  if (branch.key === 'real-time') return isEnglish ? 'Real-time' : '实时'
  if (branch.timeField) {
    const day = branch.dayField
      ? `${isEnglish ? 'Every' : '每'} ${isEnglish ? draft.day : (UPDATE_SCHEDULE_DAY_OPTIONS.find((item) => item.value === draft.day)?.zh ?? draft.day)} `
      : ''
    return `${day}${draft.time || '--:--'}${actionText}`
  }
  if (branch.minuteField) {
    return `${scheduleBranchLabel(branch, isEnglish)}${draft.minute ? ` :${draft.minute}` : ''}${actionText}`
  }
  return `${scheduleBranchLabel(branch, isEnglish)}${actionText}`
}
