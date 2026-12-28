import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDownUp,
  CircleCheck,
  CircleMinus,
  CirclePlus,
  CircleSlash,
  Copy,
  Eye,
  FileDown,
  Play,
  RotateCcw,
  Settings,
  ShieldCheck,
  Undo2,
  Users
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { buildPolicyAppDetailsCommand, buildPolicyMatchTestCommand, buildRuleHitCountClearCommand, buildRuleHitCountCommand, parsePolicyAppDetails, parsePolicyMatchRules, parseRuleHitUsage, parseUnusedRuleNames, type PolicyMatchRule, type RuleHitUsage } from '../lib/ruleUsage'
import { clearPolicyUsageFilter, ruleNamesForUsageFilter, usePolicyUsageFilter } from '../lib/policyUsageFilter'
import { clearPolicyTagFilter, usePolicyTagFilter } from '../lib/policyTagFilter'
import {
  cloneElement,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { DEFAULT_RULE_AUDIT_REQUIREMENTS, parseRuleAuditRequirements, validateRuleAuditComment, type RuleAuditRequirements } from '../lib/ruleAuditSettings'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar,
  CwTagInput,
  CwTagSelect
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
const RULE_TYPES = ['universal', 'intrazone', 'interzone'] as const
const ACTIONS = ['allow', 'deny', 'drop', 'reset-client', 'reset-server', 'reset-both'] as const
const QOS_DSCP_VALUES = ['af11', 'af12', 'af13', 'af21', 'af22', 'af23', 'af31', 'af32', 'af33', 'af41', 'af42', 'af43', 'cs0', 'cs1', 'cs2', 'cs3', 'cs4', 'cs5', 'cs6', 'cs7', 'ef']
const QOS_PRECEDENCE_VALUES = ['000', '001', '010', '011', '100', '101', '110', '111', 'cs0', 'cs1', 'cs2', 'cs3', 'cs4', 'cs5', 'cs6', 'cs7']

const PROFILE_TYPES = [
  ['virus', 'Antivirus', '防病毒'],
  ['vulnerability', 'Vulnerability Protection', '漏洞保护'],
  ['spyware', 'Anti-Spyware', '反间谍软件'],
  ['url-filtering', 'URL Filtering', 'URL 过滤'],
  ['file-blocking', 'File Blocking', '文件阻断'],
  ['data-filtering', 'Data Filtering', '数据过滤'],
  ['wildfire-analysis', 'WildFire Analysis', 'WildFire 分析'],
  ['gtp', 'Mobile Network Protection', '移动网络保护'],
  ['sctp', 'SCTP Protection', 'SCTP 保护']
] as const
type ProfileType = (typeof PROFILE_TYPES)[number][0]
type ProfileSettingMode = 'none' | 'group' | 'profiles'
const emptyProfileValues = (): Record<ProfileType, string> => ({ virus: '', vulnerability: '', spyware: '', 'url-filtering': '', 'file-blocking': '', 'data-filtering': '', 'wildfire-analysis': '', gtp: '', sctp: '' })
type ProfileOptions = { groups: string[]; profiles: Record<ProfileType, string[]> }
const emptyProfileOptions = (): ProfileOptions => ({
  groups: [],
  profiles: { virus: [], vulnerability: [], spyware: [], 'url-filtering': [], 'file-blocking': [], 'data-filtering': [], 'wildfire-analysis': [], gtp: [], sctp: [] }
})
type QosMarkingType = 'none' | 'ip-dscp' | 'ip-precedence'
type RuleType = (typeof RULE_TYPES)[number]
type RuleAction = (typeof ACTIONS)[number]
type TabKey = 'general' | 'source' | 'destination' | 'application' | 'service' | 'actions'
type RuleRow = {
  entry: XmlElement
  key: string
  uuid: string
  name: string
  isDefault: boolean
  index: number
  tags: string[]
  groupTag: string
  ruleType: RuleType
  from: string[]
  to: string[]
  source: string[]
  destination: string[]
  sourceUser: string[]
  sourceHip: string[]
  sourceImsi: string[]
  sourceImei: string[]
  sourceNwSlice: string[]
  destinationHip: string[]
  application: string[]
  service: string[]
  category: string[]
  action: RuleAction
  description: string
  auditComment: string
  logSetting: string
  logStart: boolean
  logEnd: boolean
  icmpUnreachable: boolean
  disableServerResponseInspection: boolean
  qosMarkingType: QosMarkingType
  qosMarkingValue: string
  schedule: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
  profile: string
  profileSettingMode: ProfileSettingMode
  profileGroup: string
  profileProfiles: Record<ProfileType, string>
  options: string
}
type RuleEditor = {
  isNew: boolean
  originalName: string
  name: string
  ruleType: RuleType
  tags: string[]
  groupTag: string
  from: string[]
  to: string[]
  source: string[]
  destination: string[]
  sourceUser: string[]
  sourceHip: string[]
  sourceImsi: string[]
  sourceImei: string[]
  sourceNwSlice: string[]
  destinationHip: string[]
  application: string[]
  service: string[]
  category: string[]
  action: RuleAction
  description: string
  auditComment: string
  logSetting: string
  logStart: boolean
  logEnd: boolean
  icmpUnreachable: boolean
  disableServerResponseInspection: boolean
  qosMarkingType: QosMarkingType
  qosMarkingValue: string
  schedule: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
  profileSettingMode: ProfileSettingMode
  profileGroup: string
  profileProfiles: Record<ProfileType, string>
  profileSettingDirty: boolean
  entry: XmlElement | null
}
type OptionKey = 'zone' | 'address' | 'service' | 'application' | 'user' | 'hip' | 'category' | 'tag' | 'schedule'
type Options = Record<OptionKey, string[]>
const EMPTY_OPTIONS: Options = { zone: ['any'], address: ['any'], service: ['any', 'application-default'], application: ['any'], user: ['any', 'pre-logon', 'known-user', 'unknown'], hip: ['any', 'no-hip'], category: ['any'], tag: [], schedule: [] }
const EMPTY_EDITOR: RuleEditor = {
  isNew: true,
  originalName: '',
  name: '',
  ruleType: 'universal',
  tags: [],
  groupTag: '',
  from: ['any'],
  to: ['any'],
  source: ['any'],
  destination: ['any'],
  sourceUser: ['any'],
  sourceHip: ['any'],
  sourceImsi: [],
  sourceImei: [],
  sourceNwSlice: [],
  destinationHip: ['any'],
  application: ['any'],
  service: ['application-default'],
  category: ['any'],
  action: 'allow',
  description: '',
  auditComment: '',
  logSetting: '',
  logStart: false,
  logEnd: true,
  icmpUnreachable: false,
  disableServerResponseInspection: false,
  qosMarkingType: 'none',
  qosMarkingValue: '',
  schedule: '',
  disabled: false,
  negateSource: false,
  negateDestination: false,
  profileSettingMode: 'none',
  profileGroup: '',
  profileProfiles: emptyProfileValues(),
  profileSettingDirty: false,
  entry: null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}
function readMembers(entry: XmlElement, tag: string, fallback: string[]): string[] {
  const node = childOf(entry, tag)
  if (!node) return [...fallback]
  const values = node.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}
function readBool(entry: XmlElement | null | undefined, tag: string): boolean {
  return readText(entry, tag) === 'yes'
}
function profileSummary(entry: XmlElement): string {
  const setting = childOf(entry, 'profile-setting')
  if (!setting) return ''
  const names: string[] = []
  const group = childOf(setting, 'group')
  for (const member of group?.children ?? []) if (member.tag === 'member' && member.text?.trim()) names.push(member.text.trim())
  const profiles = childOf(setting, 'profiles')
  for (const profile of profiles?.children ?? []) {
    const member = profile.children.find((child) => child.tag === 'member')
    if (member?.text?.trim()) names.push(member.text.trim())
  }
  return names.join(', ')
}
function readProfileSetting(entry: XmlElement): { profileSettingMode: ProfileSettingMode; profileGroup: string; profileProfiles: Record<ProfileType, string> } {
  const setting = childOf(entry, 'profile-setting')
  const profilesNode = childOf(setting, 'profiles')
  if (profilesNode) {
    const profiles = emptyProfileValues()
    for (const [key] of PROFILE_TYPES) {
      const member = childOf(profilesNode, key)?.children.find((child) => child.tag === 'member')
      if (member?.text?.trim()) profiles[key] = member.text.trim()
    }
    return { profileSettingMode: 'profiles', profileGroup: '', profileProfiles: profiles }
  }
  const groupNode = childOf(setting, 'group')
  const member = groupNode?.children.find((child) => child.tag === 'member')
  if (member?.text?.trim()) return { profileSettingMode: 'group', profileGroup: member.text.trim(), profileProfiles: emptyProfileValues() }
  return { profileSettingMode: 'none', profileGroup: '', profileProfiles: emptyProfileValues() }
}

function readQosMarking(entry: XmlElement): { qosMarkingType: QosMarkingType; qosMarkingValue: string } {
  const marking = childOf(childOf(entry, 'qos'), 'marking')
  const dscp = readText(marking, 'ip-dscp')
  if (dscp) return { qosMarkingType: 'ip-dscp', qosMarkingValue: dscp }
  const precedence = readText(marking, 'ip-precedence')
  if (precedence) return { qosMarkingType: 'ip-precedence', qosMarkingValue: precedence }
  return { qosMarkingType: 'none', qosMarkingValue: '' }
}
function readRule(entry: XmlElement, isDefault: boolean, index: number): RuleRow {
  const name = entry.attributes.name ?? ''
  return {
    entry,
    key: `${isDefault ? 'default' : 'rule'}:${name}`,
    uuid: entry.attributes.uuid ?? '',
    name,
    isDefault,
    index,
    tags: readMembers(entry, 'tag', []),
    groupTag: readText(entry, 'group-tag'),
    ruleType: (readText(entry, 'rule-type', 'universal') as RuleType) ?? 'universal',
    from: readMembers(entry, 'from', ['any']),
    to: readMembers(entry, 'to', ['any']),
    source: readMembers(entry, 'source', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    sourceUser: readMembers(entry, 'source-user', ['any']),
    sourceHip: readMembers(entry, 'source-hip', ['any']),
    sourceImsi: readMembers(entry, 'source-imsi', []),
    sourceImei: readMembers(entry, 'source-imei', []),
    sourceNwSlice: readMembers(entry, 'source-nw-slice', []),
    destinationHip: readMembers(entry, 'destination-hip', ['any']),
    application: readMembers(entry, 'application', ['any']),
    service: readMembers(entry, 'service', ['application-default']),
    category: readMembers(entry, 'category', ['any']),
    action: (readText(entry, 'action', 'allow') as RuleAction) ?? 'allow',
    description: readText(entry, 'description'),
    auditComment: entry.attributes['audit-comment'] ?? '',
    logSetting: readText(entry, 'log-setting'),
    logStart: readBool(entry, 'log-start'),
    logEnd: childOf(entry, 'log-end') ? readBool(entry, 'log-end') : true,
    icmpUnreachable: readBool(entry, 'icmp-unreachable'),
    disableServerResponseInspection: readBool(childOf(entry, 'option'), 'disable-server-response-inspection'),
    ...readQosMarking(entry),
    schedule: readText(entry, 'schedule'),
    disabled: readBool(entry, 'disabled'),
    negateSource: readBool(entry, 'negate-source'),
    negateDestination: readBool(entry, 'negate-destination'),
    profile: profileSummary(entry),
    ...readProfileSetting(entry),
    options: [readBool(entry, 'disabled') ? 'disabled' : '', readBool(entry, 'negate-source') ? 'negate source' : '', readBool(entry, 'negate-destination') ? 'negate destination' : ''].filter(Boolean).join(', ')
  }
}
function toEditor(row: RuleRow): RuleEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    ruleType: row.ruleType,
    tags: [...row.tags],
    groupTag: row.groupTag,
    from: [...row.from],
    to: [...row.to],
    source: [...row.source],
    destination: [...row.destination],
    sourceUser: [...row.sourceUser],
    sourceHip: [...row.sourceHip],
    sourceImsi: [...row.sourceImsi],
    sourceImei: [...row.sourceImei],
    sourceNwSlice: [...row.sourceNwSlice],
    destinationHip: [...row.destinationHip],
    application: [...row.application],
    service: [...row.service],
    category: [...row.category],
    action: row.action,
    description: row.description,
    auditComment: row.auditComment,
    logSetting: row.logSetting,
    logStart: row.logStart,
    logEnd: row.logEnd,
    icmpUnreachable: row.icmpUnreachable,
    disableServerResponseInspection: row.disableServerResponseInspection,
    qosMarkingType: row.qosMarkingType,
    qosMarkingValue: row.qosMarkingValue,
    schedule: row.schedule,
    disabled: row.disabled,
    negateSource: row.negateSource,
    negateDestination: row.negateDestination,
    profileSettingMode: row.profileSettingMode,
    profileGroup: row.profileGroup,
    profileProfiles: { ...row.profileProfiles },
    profileSettingDirty: false,
    entry: cloneElement(row.entry)
  }
}
function setMembers(entry: XmlElement, tag: string, values: string[]): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (values.length === 0) return
  const node = emptyElement(tag)
  for (const value of values) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  entry.children.push(node)
}
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  entry.children.push(node)
}
function setBool(entry: XmlElement, tag: string, value: boolean): void {
  setLeaf(entry, tag, value ? 'yes' : '')
}
function applyProfileSetting(entry: XmlElement, editor: RuleEditor): void {
  if (!editor.profileSettingDirty) return
  entry.children = entry.children.filter((child) => child.tag !== 'profile-setting')
  const mode = editor.profileSettingMode
  if (mode === 'none') return
  const setting = emptyElement('profile-setting')
  if (mode === 'group') {
    const group = editor.profileGroup.trim()
    if (!group) return
    const groupNode = emptyElement('group')
    const member = emptyElement('member')
    member.text = group
    groupNode.children.push(member)
    setting.children.push(groupNode)
  } else {
    const profiles = emptyElement('profiles')
    for (const [key] of PROFILE_TYPES) {
      const name = editor.profileProfiles[key]?.trim() ?? ''
      if (!name) continue
      const profileNode = emptyElement(key)
      const member = emptyElement('member')
      member.text = name
      profileNode.children.push(member)
      profiles.children.push(profileNode)
    }
    if (profiles.children.length === 0) return
    setting.children.push(profiles)
  }
  entry.children.push(setting)
}

function applyRule(editor: RuleEditor): XmlElement {
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  setMembers(entry, 'from', editor.from.length > 0 ? editor.from : ['any'])
  setMembers(entry, 'to', editor.to.length > 0 ? editor.to : ['any'])
  setMembers(entry, 'source', editor.source.length > 0 ? editor.source : ['any'])
  setMembers(entry, 'destination', editor.destination.length > 0 ? editor.destination : ['any'])
  setMembers(entry, 'source-user', editor.sourceUser.length > 0 ? editor.sourceUser : ['any'])
  setMembers(entry, 'source-hip', editor.sourceHip.length > 0 ? editor.sourceHip : ['any'])
  setMembers(entry, 'source-imsi', editor.sourceImsi)
  setMembers(entry, 'source-imei', editor.sourceImei)
  setMembers(entry, 'source-nw-slice', editor.sourceNwSlice)
  setMembers(entry, 'destination-hip', editor.destinationHip.length > 0 ? editor.destinationHip : ['any'])
  setMembers(entry, 'application', editor.application.length > 0 ? editor.application : ['any'])
  setMembers(entry, 'service', editor.service.length > 0 ? editor.service : ['application-default'])
  setMembers(entry, 'category', editor.category.length > 0 ? editor.category : ['any'])
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  setLeaf(entry, 'action', editor.action)
  setLeaf(entry, 'rule-type', editor.ruleType)
  setLeaf(entry, 'description', editor.description.trim())
  const auditComment = editor.auditComment.trim()
  if (auditComment) entry.attributes['audit-comment'] = auditComment
  else delete entry.attributes['audit-comment']
  setLeaf(entry, 'log-setting', editor.logSetting.trim())
  setLeaf(entry, 'log-start', editor.logStart ? 'yes' : 'no')
  setLeaf(entry, 'log-end', editor.logEnd ? 'yes' : 'no')
  const icmpAllowed = editor.action !== 'allow' && editor.action !== 'deny'
  setBool(entry, 'icmp-unreachable', icmpAllowed && editor.icmpUnreachable)
  let optionNode = childOf(entry, 'option')
  if (editor.disableServerResponseInspection) {
    if (!optionNode) {
      optionNode = emptyElement('option')
      entry.children.push(optionNode)
    }
    setBool(optionNode, 'disable-server-response-inspection', true)
  } else if (optionNode) {
    setBool(optionNode, 'disable-server-response-inspection', false)
    if (optionNode.children.length === 0) entry.children = entry.children.filter((child) => child !== optionNode)
  }
  const qosValue = editor.qosMarkingValue.trim()
  if (editor.qosMarkingType === 'none' || !qosValue) {
    const qos = childOf(entry, 'qos')
    if (qos) {
      qos.children = qos.children.filter((child) => child.tag !== 'marking')
      if (qos.children.length === 0) entry.children = entry.children.filter((child) => child !== qos)
    }
  } else {
    let qos = childOf(entry, 'qos')
    if (!qos) { qos = emptyElement('qos'); entry.children.push(qos) }
    let marking = childOf(qos, 'marking')
    if (!marking) { marking = emptyElement('marking'); qos.children.push(marking) }
    marking.children = marking.children.filter((child) => child.tag !== 'ip-dscp' && child.tag !== 'ip-precedence')
    const node = emptyElement(editor.qosMarkingType)
    node.text = qosValue
    marking.children.push(node)
  }
  setLeaf(entry, 'schedule', editor.schedule.trim())
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)
  applyProfileSetting(entry, editor)
  return entry
}
function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,63}$/.test(value)
}
function displayList(values: string[]): string {
  return values.join(', ')
}

function RuleAuditArchiveLink({ isEnglish, ruleName, auditComment }: { isEnglish: boolean; ruleName: string; auditComment: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const title = isEnglish ? `Audit Comment Archive for ${ruleName.trim() || 'New Rule'}` : `${ruleName.trim() || '新规则'}的审核备注存档`
  return (
    <>
      <button type="button" className="cwui-link" id="cw-sp-audit-comment-archive" onClick={() => setOpen(true)}>
        {isEnglish ? 'Audit Comment Archive' : '审核备注存档'}
      </button>
      {open ? (
        <CwDialog
          title={title}
          width={620}
          isEnglish={isEnglish}
          onCancel={() => setOpen(false)}
          onConfirm={() => setOpen(false)}
          footer={<button type="button" className="cwui-btn" onClick={() => setOpen(false)}>{isEnglish ? 'Close' : '关闭'}</button>}
        >
          <div className="cwui-form">
            <div className="cwui-form-note">
              {isEnglish
                ? 'The audit comment archive is built from the device audit log. Historical archive entries are not loaded by this client; use the original Web UI to view the complete archive.'
                : '审核备注存档来自设备审核日志；当前客户端暂未加载历史归档，请在原版 Web UI 中查看完整存档。'}
            </div>
            <CwFormRow label={isEnglish ? 'Current Audit Comment' : '当前审核备注'}>
              <div>{auditComment.trim() || '—'}</div>
            </CwFormRow>
          </div>
        </CwDialog>
      ) : null}
    </>
  )
}

export function ClassicSecurityPolicyPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<RuleRow[]>([])
  const [logForwardingProfiles, setLogForwardingProfiles] = useState<string[]>([])
  const [profileOptions, setProfileOptions] = useState<ProfileOptions>(() => emptyProfileOptions())
  const [gtpEnabled, setGtpEnabled] = useState(false)
  const [auditRequirements, setAuditRequirements] = useState<RuleAuditRequirements>(DEFAULT_RULE_AUDIT_REQUIREMENTS)
  const usageFilter = usePolicyUsageFilter('security')
  const tagFilter = usePolicyTagFilter('security')
  const [filteredRuleNames, setFilteredRuleNames] = useState<Set<string> | null>(null)
  const [filterLoading, setFilterLoading] = useState(false)
  const [highlightUnused, setHighlightUnused] = useState(false)
  const [unusedRuleNames, setUnusedRuleNames] = useState<Set<string>>(new Set())
  const [usageMap, setUsageMap] = useState<Map<string, RuleHitUsage>>(new Map())
  const [appSeenMap, setAppSeenMap] = useState<Map<string, number>>(new Map())
  const [policyMatch, setPolicyMatch] = useState<{ from: string; to: string; source: string; destination: string; protocol: string; destinationPort: string; application: string } | null>(null)
  const [policyMatchResult, setPolicyMatchResult] = useState<PolicyMatchRule[] | null>(null)
  const [policyMatchError, setPolicyMatchError] = useState('')
  const [policyMatchLoading, setPolicyMatchLoading] = useState(false)
  const [unusedLoading, setUnusedLoading] = useState(false)
  const [viewMode, setViewMode] = useState<'default' | 'tags' | 'groups'>('default')
  const [groupMode, setGroupMode] = useState<'change' | 'delete' | 'clone' | 'move' | null>(null)
  const [groupSource, setGroupSource] = useState('')
  const [groupTarget, setGroupTarget] = useState('')
  const [groupError, setGroupError] = useState('')
  const [groupBusy, setGroupBusy] = useState(false)
  const [groupTargetRule, setGroupTargetRule] = useState('')
  const [groupMovePosition, setGroupMovePosition] = useState<'before' | 'after'>('before')
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<RuleEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const ruleBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/security/rules`
  const defaultBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/default-security-rules/rules`
  const customSteps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'rulebase' }, { key: 'security' }, { key: 'rules' }],
    [vsysName]
  )
  const defaultSteps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'rulebase' }, { key: 'default-security-rules' }, { key: 'rules' }],
    [vsysName]
  )

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    if (offline) {
      setAuditRequirements(DEFAULT_RULE_AUDIT_REQUIREMENTS)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/setting/management` }))
        if (cancelled) return
        const management = parseConfigResponse(result.raw, [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'deviceconfig' },
          { key: 'setting' },
          { key: 'management' }
        ])
        setAuditRequirements(parseRuleAuditRequirements(management))
      } catch {
        if (!cancelled) setAuditRequirements(DEFAULT_RULE_AUDIT_REQUIREMENTS)
      }
    })()
    return () => { cancelled = true }
  }, [offline, reloadKey])

  useEffect(() => {
    if (offline) {
      setGtpEnabled(false)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({
          action: 'get',
          xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/setting/gtp`
        }))
        const node = parseConfigResponse(result.raw, [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'deviceconfig' },
          { key: 'setting' },
          { key: 'gtp' }
        ])
        if (!cancelled) setGtpEnabled((node?.text ?? '').trim() === 'yes')
      } catch {
        if (!cancelled) setGtpEnabled(false)
      }
    })()
    return () => { cancelled = true }
  }, [offline, reloadKey])

  useEffect(() => {
    if (offline) {
      setProfileOptions(emptyProfileOptions())
      return
    }
    let cancelled = false
    void (async () => {
      const vsysBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
      const sharedBase = '/config/shared'
      const readNames = async (xpath: string, steps: PathStep[]): Promise<string[]> => {
        try {
          const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath }))
          const node = parseConfigResponse(result.raw, steps)
          return (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((child) => child.attributes.name ?? '')
            .filter(Boolean)
        } catch {
          return []
        }
      }
      const vsysSteps: PathStep[] = [
        { key: 'devices' },
        { key: 'entry', name: DEVICE_NAME },
        { key: 'vsys' },
        { key: 'entry', name: vsysName }
      ]
      const sharedSteps: PathStep[] = [{ key: 'shared' }]
      const [vsysGroups, sharedGroups, ...profileLists] = await Promise.all([
        readNames(`${vsysBase}/profile-group`, [...vsysSteps, { key: 'profile-group' }]),
        readNames(`${sharedBase}/profile-group`, [...sharedSteps, { key: 'profile-group' }]),
        ...PROFILE_TYPES.flatMap(([key]) => [
          readNames(`${vsysBase}/profiles/${key}`, [...vsysSteps, { key: 'profiles' }, { key }]),
          readNames(`${sharedBase}/profiles/${key}`, [...sharedSteps, { key: 'profiles' }, { key }])
        ])
      ])
      if (cancelled) return
      const uniqueSorted = (values: string[]): string[] => [...new Set(values)].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
      const profiles = emptyProfileOptions().profiles
      PROFILE_TYPES.forEach(([key], index) => {
        profiles[key] = uniqueSorted([...(profileLists[index * 2] ?? []), ...(profileLists[index * 2 + 1] ?? [])])
      })
      setProfileOptions({ groups: uniqueSorted([...vsysGroups, ...sharedGroups]), profiles })
    })()
    return () => { cancelled = true }
  }, [offline, reloadKey, vsysName])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const sharedBase = '/config/shared'
        const vsysSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' }, { key: 'entry', name: vsysName }
        ]
        const sharedSteps: PathStep[] = [{ key: 'shared' }]
        const optionSpecs: Array<{ key: OptionKey; path: string; steps: PathStep[] }> = [
          { key: 'zone', path: `${base}/zone`, steps: [...vsysSteps, { key: 'zone' }] },
          { key: 'address', path: `${base}/address`, steps: [...vsysSteps, { key: 'address' }] },
          { key: 'address', path: `${base}/address-group`, steps: [...vsysSteps, { key: 'address-group' }] },
          { key: 'address', path: `${sharedBase}/address`, steps: [...sharedSteps, { key: 'address' }] },
          { key: 'address', path: `${sharedBase}/address-group`, steps: [...sharedSteps, { key: 'address-group' }] },
          { key: 'service', path: `${base}/service`, steps: [...vsysSteps, { key: 'service' }] },
          { key: 'service', path: `${base}/service-group`, steps: [...vsysSteps, { key: 'service-group' }] },
          { key: 'service', path: `${sharedBase}/service`, steps: [...sharedSteps, { key: 'service' }] },
          { key: 'service', path: `${sharedBase}/service-group`, steps: [...sharedSteps, { key: 'service-group' }] },
          { key: 'application', path: `${base}/application`, steps: [...vsysSteps, { key: 'application' }] },
          { key: 'application', path: `${base}/application-group`, steps: [...vsysSteps, { key: 'application-group' }] },
          { key: 'application', path: `${sharedBase}/application`, steps: [...sharedSteps, { key: 'application' }] },
          { key: 'application', path: `${sharedBase}/application-group`, steps: [...sharedSteps, { key: 'application-group' }] },
          { key: 'user', path: `${base}/local-user-database/user`, steps: [...vsysSteps, { key: 'local-user-database' }, { key: 'user' }] },
          { key: 'user', path: `${base}/local-user-database/user-group`, steps: [...vsysSteps, { key: 'local-user-database' }, { key: 'user-group' }] },
          { key: 'user', path: `${base}/dynamic-user-group`, steps: [...vsysSteps, { key: 'dynamic-user-group' }] },
          { key: 'user', path: `${sharedBase}/local-user-database/user`, steps: [...sharedSteps, { key: 'local-user-database' }, { key: 'user' }] },
          { key: 'user', path: `${sharedBase}/local-user-database/user-group`, steps: [...sharedSteps, { key: 'local-user-database' }, { key: 'user-group' }] },
          { key: 'user', path: `${sharedBase}/dynamic-user-group`, steps: [...sharedSteps, { key: 'dynamic-user-group' }] },
          { key: 'hip', path: `${base}/device-object`, steps: [...vsysSteps, { key: 'device-object' }] },
          { key: 'hip', path: `${base}/profiles/hip-profiles`, steps: [...vsysSteps, { key: 'profiles' }, { key: 'hip-profiles' }] },
          { key: 'hip', path: `${sharedBase}/device-object`, steps: [...sharedSteps, { key: 'device-object' }] },
          { key: 'hip', path: `${sharedBase}/profiles/hip-profiles`, steps: [...sharedSteps, { key: 'profiles' }, { key: 'hip-profiles' }] },
          { key: 'category', path: `${base}/profiles/custom-url-category`, steps: [...vsysSteps, { key: 'profiles' }, { key: 'custom-url-category' }] },
          { key: 'category', path: `${sharedBase}/profiles/custom-url-category`, steps: [...sharedSteps, { key: 'profiles' }, { key: 'custom-url-category' }] },
          { key: 'tag', path: `${base}/tag`, steps: [...vsysSteps, { key: 'tag' }] },
          { key: 'tag', path: `${sharedBase}/tag`, steps: [...sharedSteps, { key: 'tag' }] },
          { key: 'schedule', path: `${base}/schedule`, steps: [...vsysSteps, { key: 'schedule' }] }
        ]
        const [customResult, defaultResult, logForwardingResult, ...optionResults] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: ruleBase })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: defaultBase })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/log-settings/profiles' })).catch(emptyIfMissing),
          ...optionSpecs.map((spec) => unwrap(window.pa.executeRawApi({ action: 'get', xpath: spec.path })).catch(emptyIfMissing))
        ])
        if (cancelled) return
        const custom = parseConfigResponse(customResult.raw, customSteps)
        const defaults = parseConfigResponse(defaultResult.raw, defaultSteps)
        const customEntries = (custom?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
        const defaultEntries = (defaults?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
        for (const implied of [{ name: 'intrazone-default', type: 'intrazone' }, { name: 'interzone-default', type: 'interzone' }]) {
          if (defaultEntries.some((entry) => entry.attributes.name === implied.name)) continue
          const synthetic = emptyElement('entry', { name: implied.name })
          const ruleType = emptyElement('rule-type')
          ruleType.text = implied.type
          synthetic.children.push(ruleType)
          const service = emptyElement('service')
          const member = emptyElement('member')
          member.text = 'any'
          service.children.push(member)
          synthetic.children.push(service)
          defaultEntries.push(synthetic)
        }
        const all: RuleRow[] = []
        let index = 0
        for (const entry of customEntries) all.push(readRule(entry, false, ++index))
        for (const entry of defaultEntries) all.push(readRule(entry, true, ++index))
        setEntries(all)
        const nextOptions: Options = { ...EMPTY_OPTIONS }
        optionSpecs.forEach((spec, optionIndex) => {
          const tree = parseConfigResponse(optionResults[optionIndex].raw, spec.steps)
          const names = (tree?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
          nextOptions[spec.key] = [...new Set([...nextOptions[spec.key], ...names])]
        })
        setOptions(nextOptions)
        const logForwardingNode = parseConfigResponse(logForwardingResult.raw, [{ key: 'shared' }, { key: 'log-settings' }, { key: 'profiles' }])
        setLogForwardingProfiles((logForwardingNode?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((child) => child.attributes.name ?? '')
          .filter(Boolean)
          .sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else {
          setError(messageOf(loadError))
          setEntries([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [defaultBase, defaultSteps, customSteps, ruleBase, reloadKey, vsysName])

  useEffect(() => {
    if (!usageFilter) {
      setFilteredRuleNames(null)
      setFilterLoading(false)
      return
    }
    if (entries.length === 0) {
      setFilteredRuleNames(new Set())
      return
    }
    let cancelled = false
    setFilterLoading(true)
    void (async () => {
      try {
        const command = buildRuleHitCountCommand('security', vsysName, entries.map((entry) => entry.name))
        const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
        if (!cancelled) setFilteredRuleNames(ruleNamesForUsageFilter(parseRuleHitUsage(result.raw, 'security', vsysName), usageFilter))
      } catch (filterError) {
        if (!cancelled) {
          setFilteredRuleNames(new Set())
          notify(`${isEnglish ? 'Unable to load rule usage: ' : '无法读取规则使用情况：'}${messageOf(filterError)}`, 'error')
        }
      } finally {
        if (!cancelled) setFilterLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [entries, isEnglish, notify, usageFilter, vsysName])

  useEffect(() => {
    if (entries.length === 0) {
      setUsageMap(new Map())
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const command = buildRuleHitCountCommand('security', vsysName, entries.map((entry) => entry.name))
        const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
        if (!cancelled) setUsageMap(parseRuleHitUsage(result.raw, 'security', vsysName))
      } catch {
        if (!cancelled) setUsageMap(new Map())
      }
    })()
    return () => { cancelled = true }
  }, [entries, vsysName])

  useEffect(() => {
    const uuids = entries.map((entry) => entry.uuid).filter(Boolean)
    if (uuids.length === 0) {
      setAppSeenMap(new Map())
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const command = buildPolicyAppDetailsCommand('security', vsysName, uuids)
        const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
        if (!cancelled) setAppSeenMap(parsePolicyAppDetails(result.raw))
      } catch {
        if (!cancelled) setAppSeenMap(new Map())
      }
    })()
    return () => { cancelled = true }
  }, [entries, vsysName])

  const usageFilterLabel = usageFilter === 'unused30'
    ? isEnglish ? 'Unused in 30 days' : '30 天内未使用'
    : usageFilter === 'unused90'
      ? isEnglish ? 'Unused in 90 days' : '90 天内未使用'
      : usageFilter === 'unused'
        ? isEnglish ? 'Unused' : '未使用'
        : ''
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const matched = !needle ? entries : entries.filter((row) => [
      row.name, row.ruleType, row.description, row.action, row.tags.join(' '), row.groupTag,
      row.from.join(' '), row.to.join(' '), row.source.join(' '), row.destination.join(' '),
      row.sourceUser.join(' '), row.sourceHip.join(' '), row.destinationHip.join(' '),
      row.application.join(' '), row.service.join(' '), row.category.join(' '), row.logSetting, row.schedule
    ].join(' ').toLowerCase().includes(needle))
    const withTag = tagFilter ? matched.filter((row) => tagFilter === 'none' ? row.tags.length === 0 : row.tags.includes(tagFilter)) : matched
    return usageFilter && filteredRuleNames ? withTag.filter((row) => filteredRuleNames.has(row.name)) : withTag
  }, [entries, filteredRuleNames, query, tagFilter, usageFilter])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const policyMatchZoneOptions = useMemo(() => [...new Set(entries.flatMap((row) => [...row.from, ...row.to]))].filter(Boolean), [entries])
  const selectedCustom = useMemo(() => selectedRows.filter((row) => !row.isDefault), [selectedRows])
  const hasSelection = selectedRows.length > 0
  const hasCustomSelection = selectedCustom.length > 0
  const groupNames = useMemo(() => [...new Set(entries.filter((row) => !row.isDefault).map((row) => row.groupTag).filter(Boolean))].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })), [entries])
  const groupTargetOptions = useMemo(() => [...new Set([...options.tag, ...groupNames])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })), [options.tag, groupNames])
  const groupMoveTargets = useMemo(() => entries.filter((row) => !row.isDefault && row.groupTag !== groupSource), [entries, groupSource])

  const openCreate = (): void => {
    setEditor({ ...EMPTY_EDITOR, tags: [], from: ['any'], to: ['any'], source: ['any'], destination: ['any'], sourceUser: ['any'], sourceHip: ['any'], destinationHip: ['any'], application: ['any'], service: ['application-default'], category: ['any'] })
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: RuleRow): void => {
    if (row.isDefault) return
    setEditor(toEditor(row))
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedCustom.length !== 1) return
    const row = selectedCustom[0]
    const editor = toEditor(row)
    setEditor({ ...editor, isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.filter((item) => !item.isDefault).map((item) => item.name), 63), entry: cloneElement(row.entry) })
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<RuleEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this security policy will be lost on close.' : '当前安全策略的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a rule name.' : '请输入策略名称。')
      return
    }
    if (!validName(name)) {
      setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A security policy with this name already exists.' : '已存在同名安全策略。')
      return
    }
    const auditError = validateRuleAuditComment(editor.auditComment, auditRequirements, isEnglish)
    if (auditError) {
      setFormError(auditError)
      return
    }
    for (const [label, values] of [['Source Zone', editor.from], ['Destination Zone', editor.to], ['Source Address', editor.source], ['Destination Address', editor.destination], ['Application', editor.application], ['Service', editor.service]] as const) {
      if (values.length === 0) {
        setFormError(isEnglish ? `${label} requires at least one value.` : `${label === 'Source Zone' ? '源区域' : label === 'Destination Zone' ? '目的区域' : label === 'Source Address' ? '源地址' : label === 'Destination Address' ? '目的地址' : label === 'Application' ? '应用程序' : '服务'}至少需要一个值。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyRule(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: ruleBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${ruleBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Security policy “${name}” created (not yet committed).` : `已创建安全策略“${name}”（尚未提交）。`
        : isEnglish ? `Security policy “${name}” saved (not yet committed).` : `已保存安全策略“${name}”（尚未提交）。`, 'success')
      setEditor(null)
      setDirty(false)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }
  const toggleSelected = async (disabled: boolean): Promise<void> => {
    if (offline || selectedCustom.length === 0) return
    try {
      for (const row of selectedCustom) {
        const entry = cloneElement(row.entry)
        setBool(entry, 'disabled', disabled)
        await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${ruleBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      }
      notify(isEnglish ? `${selectedCustom.length} security polic${selectedCustom.length === 1 ? 'y' : 'ies'} ${disabled ? 'disabled' : 'enabled'} (not yet committed).` : `已${disabled ? '停用' : '启用'} ${selectedCustom.length} 条安全策略（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const moveSelected = async (direction: 'top' | 'up' | 'down' | 'bottom'): Promise<void> => {
    if (offline || selectedCustom.length !== 1) return
    const row = selectedCustom[0]
    const custom = entries.filter((item) => !item.isDefault)
    const currentIndex = custom.findIndex((item) => item.key === row.key)
    const target = direction === 'up' ? custom[currentIndex - 1] : direction === 'down' ? custom[currentIndex + 1] : undefined
    if (currentIndex < 0 || ((direction === 'up' || direction === 'down') && !target)) return
    try {
      const xpath = `${ruleBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
      const request = direction === 'top' || direction === 'bottom'
        ? { action: 'move' as const, xpath, where: direction }
        : { action: 'move' as const, xpath, where: direction === 'up' ? 'before' as const : 'after' as const, dst: target!.name }
      await unwrap(window.pa.executeRawApi(request))
      notify(isEnglish ? `Moved security policy “${row.name}” ${direction === 'top' || direction === 'bottom' ? `to the ${direction}` : direction}.` : `已将安全策略“${row.name}”${direction === 'top' ? '移到顶部' : direction === 'bottom' ? '移到底部' : direction === 'up' ? '上移' : '下移'}。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }
  const toggleHighlightUnused = async (): Promise<void> => {
    if (offline) return
    if (highlightUnused) {
      setHighlightUnused(false)
      return
    }
    if (entries.length === 0) return
    setUnusedLoading(true)
    try {
      const command = buildRuleHitCountCommand('security', vsysName, entries.map((entry) => entry.name))
      const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
      setUnusedRuleNames(parseUnusedRuleNames(result.raw, 'security', vsysName))
      setHighlightUnused(true)
    } catch (highlightError) {
      notify(`${isEnglish ? 'Unable to load rule usage: ' : '无法读取规则使用情况：'}${messageOf(highlightError)}`, 'error')
    } finally {
      setUnusedLoading(false)
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedCustom.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Security Policy' : '删除安全策略',
      message: selectedCustom.length === 1
        ? isEnglish ? `Delete security policy “${selectedCustom[0].name}”?` : `确定删除安全策略“${selectedCustom[0].name}”吗？`
        : isEnglish ? `Delete ${selectedCustom.length} selected security policies?` : `确定删除选中的 ${selectedCustom.length} 条安全策略吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Rule order matters; check references before deleting.'] : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedCustom) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${ruleBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedCustom.length} security polic${selectedCustom.length === 1 ? 'y' : 'ies'} deleted (not yet committed).` : `已删除 ${selectedCustom.length} 条安全策略（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Tags', 'Type', 'Source Zone', 'Source Address', 'Source User', 'Source Device', 'Destination Zone', 'Destination Address', 'Destination Device', 'Application', 'Service', 'Action', 'Profile', 'Options']
    const lines = rows.map((row) => [row.name, row.tags.join('; '), row.ruleType, row.from.join('; '), row.source.join('; '), row.sourceUser.join('; '), row.sourceHip.join('; '), row.to.join('; '), row.destination.join('; '), row.destinationHip.join('; '), row.application.join('; '), row.service.join('; '), row.action, row.profile, row.options].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'security-policies.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'index', label: '', width: 40, render: (row: RuleRow) => String(row.index) },
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 150, render: (row: RuleRow) => row.isDefault ? <span className="cwui-default-rule-name">{row.name}<span className="cwui-default-rule-cog" title={isEnglish ? 'Default rule' : '默认规则'}><Settings size={12} aria-hidden="true" /></span></span> : <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 100, render: (row: RuleRow) => row.tags.join(', ') || 'none' },
    { key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 90, render: (row: RuleRow) => row.ruleType },
    { key: 'sourceZone', label: isEnglish ? 'ZONE' : '区域', width: 100, render: (row: RuleRow) => displayList(row.from) },
    { key: 'sourceAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: RuleRow) => displayList(row.source) },
    { key: 'sourceUser', label: isEnglish ? 'USER' : '用户', width: 100, render: (row: RuleRow) => displayList(row.sourceUser) },
    { key: 'sourceDevice', label: isEnglish ? 'DEVICE' : '设备', width: 100, render: (row: RuleRow) => displayList(row.sourceHip) },
    { key: 'destinationZone', label: isEnglish ? 'ZONE' : '区域', width: 100, render: (row: RuleRow) => displayList(row.to) },
    { key: 'destinationAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: RuleRow) => displayList(row.destination) },
    { key: 'destinationDevice', label: isEnglish ? 'DEVICE' : '设备', width: 100, render: (row: RuleRow) => displayList(row.destinationHip) },
    { key: 'application', label: isEnglish ? 'APPLICATION' : '应用程序', width: 120, render: (row: RuleRow) => displayList(row.application) },
    { key: 'service', label: isEnglish ? 'SERVICE' : '服务', width: 120, render: (row: RuleRow) => displayList(row.service) },
    { key: 'action', label: isEnglish ? 'ACTION' : '操作', width: 90, render: (row: RuleRow) => row.action },
    { key: 'profile', label: isEnglish ? 'PROFILE' : '配置文件', width: 140, render: (row: RuleRow) => row.profile || '—' },
    { key: 'options', label: isEnglish ? 'OPTIONS' : '选项', width: 130, render: (row: RuleRow) => row.options || '—' },
    { key: 'hit-count', label: isEnglish ? 'HIT COUNT' : '命中次数', width: 90, render: (row: RuleRow) => usageMap.get(row.name)?.hitCount ?? '—' },
    { key: 'last-hit', label: isEnglish ? 'LAST HIT' : '最后命中', width: 155, render: (row: RuleRow) => { const lastHit = usageMap.get(row.name)?.lastHit ?? 0; return lastHit > 0 ? new Date(lastHit * 1000).toLocaleString() : '—' } },
    { key: 'first-hit', label: isEnglish ? 'FIRST HIT' : '首次命中', width: 155, render: (row: RuleRow) => { const firstHit = usageMap.get(row.name)?.firstHit ?? 0; return firstHit > 0 ? new Date(firstHit * 1000).toLocaleString() : '—' } },
    { key: 'apps-seen', label: isEnglish ? 'APPS SEEN' : '已见应用', width: 95, render: (row: RuleRow) => appSeenMap.get(row.uuid) ?? '—' }
  ]
  const groups = [
    { columns: columns.slice(0, 4) },
    { label: isEnglish ? 'Source' : '源', columns: columns.slice(4, 8) },
    { label: isEnglish ? 'Destination' : '目的', columns: columns.slice(8, 11) },
    { columns: columns.slice(11) }
  ]
  const customCount = entries.filter((item) => !item.isDefault).length
  const moveIndex = selectedCustom.length === 1 ? entries.filter((item) => !item.isDefault).findIndex((item) => item.key === selectedCustom[0].key) : -1
  const openPolicyMatch = (): void => {
    const reference = selectedCustom.length === 1 ? selectedCustom[0] : entries.find((row) => !row.isDefault) ?? entries[0]
    setPolicyMatch({ from: reference?.from[0] ?? '', to: reference?.to[0] ?? '', source: '', destination: '', protocol: '6', destinationPort: '', application: '' })
    setPolicyMatchResult(null)
    setPolicyMatchError('')
  }
  const runPolicyMatch = async (): Promise<void> => {
    if (!policyMatch || policyMatchLoading) return
    const source = policyMatch.source.trim()
    const destination = policyMatch.destination.trim()
    const protocol = policyMatch.protocol.trim()
    if (!policyMatch.from.trim() || !policyMatch.to.trim()) {
      setPolicyMatchError(isEnglish ? 'Source and destination zones are required.' : '必须填写源区域和目的区域。')
      return
    }
    if (!source || !destination) {
      setPolicyMatchError(isEnglish ? 'Source and destination IP addresses are required.' : '必须填写源 IP 和目的 IP 地址。')
      return
    }
    const port = policyMatch.destinationPort.trim()
    if (protocol === '6' || protocol === '17') {
      if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
        setPolicyMatchError(isEnglish ? 'Enter a TCP/UDP destination port between 1 and 65535.' : '请输入 1-65535 之间的 TCP/UDP 目的端口。')
        return
      }
    }
    setPolicyMatchLoading(true)
    setPolicyMatchError('')
    try {
      const command = buildPolicyMatchTestCommand({ ...policyMatch, protocol })
      const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
      const rules = parsePolicyMatchRules(result.raw)
      setPolicyMatchResult(rules)
      if (rules.length === 0) setPolicyMatchError(isEnglish ? 'No security policy matched.' : '没有匹配的安全策略。')
    } catch (matchError) {
      setPolicyMatchResult(null)
      setPolicyMatchError(`${isEnglish ? 'Policy match failed: ' : '策略匹配失败：'}${messageOf(matchError)}`)
    } finally {
      setPolicyMatchLoading(false)
    }
  }

  const openGroupDialog = (mode: 'change' | 'delete' | 'clone' | 'move'): void => {
    const source = groupNames[0] ?? ''
    const target = mode === 'clone' ? source : (groupTargetOptions.find((tag) => tag !== source) ?? '')
    setGroupMode(mode)
    setGroupSource(source)
    setGroupTarget(target)
    setGroupTargetRule(entries.find((row) => !row.isDefault && row.groupTag !== source)?.name ?? '')
    setGroupMovePosition('before')
    setGroupError('')
  }

  const applyGroupDialog = async (): Promise<void> => {
    if (groupBusy || !groupMode) return
    const source = groupSource.trim()
    if (!source) {
      setGroupError(isEnglish ? 'Select a group.' : '请选择组。')
      return
    }
    const targets = entries.filter((row) => !row.isDefault && row.groupTag === source)
    if (targets.length === 0) {
      setGroupError(isEnglish ? 'No rules were found in that group.' : '该组下没有规则。')
      return
    }
    const target = groupMode === 'clone' ? (groupTarget.trim() || source) : groupTarget.trim()
    if (groupMode === 'change' && (!target || target === source)) {
      setGroupError(isEnglish ? 'Select a different target group.' : '请选择不同的目标组。')
      return
    }
    if (groupMode === 'clone' && !target) {
      setGroupError(isEnglish ? 'Select a target group.' : '请选择目标组。')
      return
    }
    if (groupMode === 'move') {
      const targetRule = entries.find((row) => !row.isDefault && row.name === groupTargetRule && row.groupTag !== source)
      if (!targetRule) {
        setGroupError(isEnglish ? 'Select a target rule outside the source group.' : '请选择源组之外的目标规则。')
        return
      }
    }
    setGroupBusy(true)
    setGroupError('')
    try {
      if (groupMode === 'change') {
        for (const row of targets) {
          const entry = cloneElement(row.entry)
          setLeaf(entry, 'group-tag', target)
          await unwrap(window.pa.executeRawApi({
            action: 'edit',
            xpath: `${ruleBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
            element: serializeElement(entry)
          }))
        }
        notify(isEnglish ? `Moved ${targets.length} rule(s) from group “${source}” to “${target}”.` : `已将 ${targets.length} 条规则从组“${source}”更改到“${target}”。`, 'success')
      } else if (groupMode === 'clone') {
        const existingNames = new Set(entries.filter((row) => !row.isDefault).map((row) => row.name))
        for (const row of targets) {
          const entry = cloneElement(row.entry)
          const newName = uniqueCopyName(row.name, [...existingNames], 63)
          existingNames.add(newName)
          entry.attributes.name = newName
          setLeaf(entry, 'group-tag', target)
          await unwrap(window.pa.executeRawApi({ action: 'set', xpath: ruleBase, element: serializeElement(entry) }))
        }
        notify(isEnglish ? `Cloned ${targets.length} rule(s) in group “${source}” to “${target}”.` : `已将组“${source}”中的 ${targets.length} 条规则克隆到“${target}”。`, 'success')
      } else if (groupMode === 'move') {
        const ordered = groupMovePosition === 'after' ? [...targets].reverse() : targets
        for (const row of ordered) {
          await unwrap(window.pa.executeRawApi({
            action: 'move',
            xpath: `${ruleBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
            where: groupMovePosition,
            dst: groupTargetRule
          }))
        }
        notify(isEnglish ? `Moved all rules in group “${source}” ${groupMovePosition} “${groupTargetRule}”.` : `已将组“${source}”的全部规则移动到“${groupTargetRule}”${groupMovePosition === 'before' ? '之前' : '之后'}。`, 'success')
      } else {
        for (const row of targets) {
          await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${ruleBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
        }
        notify(isEnglish ? `Deleted ${targets.length} rule(s) in group “${source}”.` : `已删除组“${source}”中的 ${targets.length} 条规则。`, 'success')
      }
      setGroupMode(null)
      setSelectedKeys([])
      reload()
    } catch (groupFailure) {
      setGroupError(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(groupFailure)}`)
    } finally {
      setGroupBusy(false)
    }
  }

  const resetHitCounters = async (all: boolean): Promise<void> => {
    if (offline) return
    const selectedRowsForReset = selectedCustom
    if (!all && selectedRowsForReset.length !== 1) return
    const targets = all ? (isEnglish ? 'all rules' : '全部规则') : `“${selectedRowsForReset[0].name}”`
    const ok = await confirm({
      title: isEnglish ? 'Reset Rule Hit Counter' : '重置规则命中计数',
      message: isEnglish ? `Reset rule hit counters for ${targets}?` : `确定重置${targets}的规则命中计数吗？`,
      details: isEnglish
        ? ['This clears runtime hit statistics; it does not change the configuration.', 'Policy Optimizer and Highlight Unused Rules will reflect the reset counters.']
        : ['此操作只清除运行时命中统计，不会修改配置。', 'Policy Optimizer 与高亮未使用规则会反映重置后的计数。'],
      confirmLabel: isEnglish ? 'Reset' : '重置',
      danger: true
    })
    if (!ok) return
    try {
      const command = buildRuleHitCountClearCommand('security', vsysName, all ? undefined : selectedRowsForReset.map((row) => row.name))
      await unwrap(window.pa.executeRawApi({ action: 'op', command }))
      notify(isEnglish ? `Rule hit counters reset for ${targets}.` : `已重置${targets}的规则命中计数。`, 'success')
      setSelectedKeys([])
      setHighlightUnused(false)
      setUnusedRuleNames(new Set())
      reload()
    } catch (resetError) {
      notify(`${isEnglish ? 'Reset failed: ' : '重置失败：'}${messageOf(resetError)}`, 'error')
    }
  }

  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasCustomSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedCustom.length !== 1 },
    { key: 'override', label: isEnglish ? 'Override' : '替代', icon: <ShieldCheck size={14} />, disabled: true },
    { key: 'revert', label: isEnglish ? 'Revert' : '恢复', icon: <Undo2 size={14} />, disabled: true },
    { key: 'enable', label: isEnglish ? 'Enable' : '启用', icon: <CircleCheck size={14} />, onClick: () => void toggleSelected(false), disabled: offline || !hasCustomSelection },
    { key: 'disable', label: isEnglish ? 'Disable' : '禁用', icon: <CircleSlash size={14} />, onClick: () => void toggleSelected(true), disabled: offline || !hasCustomSelection },
    { key: 'move', label: isEnglish ? 'Move' : '移动', icon: <ArrowDownUp size={14} />, disabled: offline || selectedCustom.length !== 1, menu: [
      { key: 'top', label: isEnglish ? 'Top' : '顶部', onClick: () => void moveSelected('top'), disabled: moveIndex <= 0 },
      { key: 'up', label: isEnglish ? 'Up' : '上移', onClick: () => void moveSelected('up'), disabled: moveIndex <= 0 },
      { key: 'down', label: isEnglish ? 'Down' : '下移', onClick: () => void moveSelected('down'), disabled: moveIndex < 0 || moveIndex >= customCount - 1 },
      { key: 'bottom', label: isEnglish ? 'Bottom' : '底部', onClick: () => void moveSelected('bottom'), disabled: moveIndex < 0 || moveIndex >= customCount - 1 }
    ] },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv },
    { key: 'highlight-unused', label: isEnglish ? 'Highlight Unused Rules' : '突出显示未使用的规则', icon: <CircleSlash size={14} />, onClick: () => void toggleHighlightUnused(), disabled: offline || unusedLoading, active: highlightUnused },
    { key: 'view', label: viewMode === 'tags' ? (isEnglish ? 'Rulebase by Tags' : '按标记分组规则库') : viewMode === 'groups' ? (isEnglish ? 'Rulebase by Groups' : '按组分组规则库') : (isEnglish ? 'Default View' : '默认视图'), icon: <Eye size={14} />, menu: [
      { key: 'default', label: isEnglish ? 'Default View' : '默认视图', onClick: () => setViewMode('default') },
      { key: 'tags', label: isEnglish ? 'Rulebase by Tags' : '按标记分组规则库', onClick: () => setViewMode('tags') },
      { key: 'groups', label: isEnglish ? 'Rulebase by Groups' : '按组分组规则库', onClick: () => setViewMode('groups') }
    ] },
    { key: 'reset-hits', label: isEnglish ? 'Reset Rule Hit Counter' : '重置规则命中计数', icon: <RotateCcw size={14} />, menu: [
      { key: 'all', label: isEnglish ? 'Reset All' : '重置全部', onClick: () => void resetHitCounters(true), disabled: offline },
      { key: 'selected', label: isEnglish ? 'Reset Selected' : '重置所选', onClick: () => void resetHitCounters(false), disabled: offline || selectedCustom.length !== 1 }
    ] },
    { key: 'group', label: isEnglish ? 'Group' : '组', icon: <Users size={14} />, disabled: offline || groupNames.length === 0, menu: [
      { key: 'change-group', label: isEnglish ? 'Change Group of All Rules...' : '更改组内全部规则的组...', onClick: () => openGroupDialog('change') },
      { key: 'move-group', label: isEnglish ? 'Move All Rules in Group...' : '移动组内全部规则...', onClick: () => openGroupDialog('move') },
      { key: 'clone-group', label: isEnglish ? 'Clone All Rules in Group...' : '克隆组内全部规则...', onClick: () => openGroupDialog('clone') },
      { key: 'delete-group', label: isEnglish ? 'Delete All Rules in Group...' : '删除组内全部规则...', onClick: () => openGroupDialog('delete') }
    ] },
    { key: 'test-policy', label: isEnglish ? 'Test Policy Match' : '测试策略匹配', icon: <Play size={14} />, onClick: openPolicyMatch, disabled: offline },
  ]
  const tabItems: Array<{ key: TabKey; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'source', label: isEnglish ? 'Source' : '源' },
    { key: 'destination', label: isEnglish ? 'Destination' : '目的' },
    { key: 'application', label: isEnglish ? 'Application' : '应用程序' },
    { key: 'service', label: isEnglish ? 'Service/URL Category' : '服务/URL 类别' },
    { key: 'actions', label: isEnglish ? 'Actions' : '操作' }
  ]

  return (
    <div className="cwui-page cwui-security-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：安全策略编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load security policies: ' : '安全策略读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      {tagFilter ? (
        <div className="cwui-policy-filter-banner">
          <span>{isEnglish ? `Tag filter: ${tagFilter}` : `标签筛选：${tagFilter}`}</span>
          <button type="button" className="cwui-btn" onClick={() => clearPolicyTagFilter()}>{isEnglish ? 'Clear' : '清除'}</button>
        </div>
      ) : null}
      {usageFilter ? (
        <div className="cwui-policy-filter-banner">
          <span>{isEnglish ? `Rule Usage filter: ${usageFilterLabel}` : `规则使用筛选：${usageFilterLabel}`}</span>
          {filterLoading ? <span className="cwui-policy-filter-loading">{isEnglish ? 'Loading…' : '加载中…'}</span> : null}
          <button type="button" className="cwui-btn" onClick={() => clearPolicyUsageFilter()}>{isEnglish ? 'Clear' : '清除'}</button>
        </div>
      ) : null}
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} canSelect={(row) => !row.isDefault} rowClassName={(row) => [row.isDefault ? 'is-default-rule' : '', highlightUnused && unusedRuleNames.has(row.name) ? 'is-unused-rule' : ''].filter(Boolean).join(' ')} groupBy={viewMode === 'default' ? undefined : (row) => viewMode === 'tags' ? (row.tags[0] ?? 'none') : (row.groupTag || 'none')} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'Security Policy Rule' : '安全策略规则'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={1080}
        >
          <div className="cwui-dialog-tabs" role="tablist">
            {tabItems.map((item) => (
              <button key={item.key} type="button" role="tab" aria-selected={dialogTab === item.key} className={`cwui-dialog-tab ${dialogTab === item.key ? 'is-active' : ''}`} onClick={() => setDialogTab(item.key)}>{item.label}</button>
            ))}
          </div>
          {dialogTab === 'general' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}>
                <input id="cw-sp-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Rule Type' : '规则类型'}>
                <select id="cw-sp-type" className="cwui-select" value={editor.ruleType} onChange={(event) => updateEditor({ ruleType: event.target.value as RuleType })}>
                  {RULE_TYPES.map((type) => <option key={type} value={type}>{isEnglish ? (type === 'universal' ? 'universal (default)' : type) : (type === 'universal' ? '通用（默认）' : type)}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '说明'}>
                <textarea id="cw-sp-description" className="cwui-input cwui-textarea" value={editor.description} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Tags' : '标记'}>
                <CwTagSelect value={editor.tags} onChange={(tags) => updateEditor({ tags })} options={options.tag} isEnglish={isEnglish} inputId="cw-sp-tags-input" />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Group Rules By Tag' : '按标记对规则分组'}>
                <select id="cw-sp-group-tag" className="cwui-select" value={editor.groupTag} onChange={(event) => updateEditor({ groupTag: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.groupTag ? [editor.groupTag] : []), ...options.tag])].map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Audit Comment' : '审核备注'}>
                <textarea id="cw-sp-audit-comment" className="cwui-input cwui-textarea" value={editor.auditComment} maxLength={256} spellCheck={false} onChange={(event) => updateEditor({ auditComment: event.target.value })} />
              </CwFormRow>
              <CwFormRow label="">
                <RuleAuditArchiveLink isEnglish={isEnglish} ruleName={editor.name} auditComment={editor.auditComment} />
              </CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'source' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Source Zone' : '源区域'}><CwTagInput value={editor.from} onChange={(from) => updateEditor({ from })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-sp-source-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Address' : '源地址'}><CwTagInput value={editor.source} onChange={(source) => updateEditor({ source })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-sp-source-address-input" /></CwFormRow>
              <CwFormRow label="">
                <label className="cwui-check">
                  <input id="cw-sp-negate-source" type="checkbox" checked={editor.negateSource} onChange={(event) => updateEditor({ negateSource: event.target.checked })} />
                  <span>{isEnglish ? 'Negate' : '求反'}</span>
                </label>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Source User' : '源用户'}><CwTagInput value={editor.sourceUser} onChange={(sourceUser) => updateEditor({ sourceUser })} suggestions={options.user} isEnglish={isEnglish} inputId="cw-sp-source-user-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Device' : '源设备'}><CwTagInput value={editor.sourceHip} onChange={(sourceHip) => updateEditor({ sourceHip })} suggestions={options.hip} isEnglish={isEnglish} inputId="cw-sp-source-device-input" /></CwFormRow>
              {gtpEnabled ? (
                <fieldset className="cwui-fieldset">
                  <legend>{isEnglish ? 'GTP' : 'GTP'}</legend>
                  <CwFormRow label={isEnglish ? 'Source Subscriber' : '源订户'}><CwTagInput value={editor.sourceImsi} onChange={(sourceImsi) => updateEditor({ sourceImsi })} suggestions={[]} isEnglish={isEnglish} inputId="cw-sp-source-imsi-input" /></CwFormRow>
                  <CwFormRow label={isEnglish ? 'Source Equipment' : '源设备'}><CwTagInput value={editor.sourceImei} onChange={(sourceImei) => updateEditor({ sourceImei })} suggestions={[]} isEnglish={isEnglish} inputId="cw-sp-source-imei-input" /></CwFormRow>
                  <CwFormRow label={isEnglish ? 'Network Slice' : '网络切片'}><CwTagInput value={editor.sourceNwSlice} onChange={(sourceNwSlice) => updateEditor({ sourceNwSlice })} suggestions={[]} isEnglish={isEnglish} inputId="cw-sp-source-nw-slice-input" /></CwFormRow>
                </fieldset>
              ) : null}
            </div>
          ) : null}
          {dialogTab === 'destination' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Destination Zone' : '目标区域'}><CwTagInput value={editor.to} onChange={(to) => updateEditor({ to })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-sp-destination-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Address' : '目标地址'}><CwTagInput value={editor.destination} onChange={(destination) => updateEditor({ destination })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-sp-destination-address-input" /></CwFormRow>
              <CwFormRow label="">
                <label className="cwui-check">
                  <input id="cw-sp-negate-destination" type="checkbox" checked={editor.negateDestination} onChange={(event) => updateEditor({ negateDestination: event.target.checked })} />
                  <span>{isEnglish ? 'Negate' : '求反'}</span>
                </label>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Device' : '目标设备'}><CwTagInput value={editor.destinationHip} onChange={(destinationHip) => updateEditor({ destinationHip })} suggestions={options.hip} isEnglish={isEnglish} inputId="cw-sp-destination-device-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'application' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Applications' : '应用程序'}><CwTagInput value={editor.application} onChange={(application) => updateEditor({ application })} suggestions={options.application} isEnglish={isEnglish} inputId="cw-sp-application-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'service' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Service' : '服务'}><CwTagInput value={editor.service} onChange={(service) => updateEditor({ service })} suggestions={options.service} isEnglish={isEnglish} inputId="cw-sp-service-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'URL Category' : 'URL 类别'}><CwTagInput value={editor.category} onChange={(category) => updateEditor({ category })} suggestions={options.category} isEnglish={isEnglish} inputId="cw-sp-category-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'actions' ? (
            <div className="cwui-form">
              <fieldset className="cwui-fieldset">
                <legend>{isEnglish ? 'Action Setting' : '操作设置'}</legend>
                <CwFormRow label={isEnglish ? 'Action' : '操作'}>
                  <select id="cw-sp-action" className="cwui-select" value={editor.action} onChange={(event) => { const action = event.target.value as RuleAction; updateEditor({ action, icmpUnreachable: action === 'allow' || action === 'deny' ? false : editor.icmpUnreachable }) }}>
                    {ACTIONS.map((action) => <option key={action} value={action}>{action}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label="">
                  <label className="cwui-check">
                    <input id="cw-sp-icmp-unreachable" type="checkbox" checked={editor.icmpUnreachable && editor.action !== 'allow' && editor.action !== 'deny'} disabled={editor.action === 'allow' || editor.action === 'deny'} onChange={(event) => updateEditor({ icmpUnreachable: event.target.checked })} />
                    <span>{isEnglish ? 'Send ICMP Unreachable' : '发送 ICMP 无法访问'}</span>
                  </label>
                </CwFormRow>
              </fieldset>
              <fieldset className="cwui-fieldset">
                <legend>{isEnglish ? 'Log Setting' : '日志设置'}</legend>
                <CwFormRow label="">
                  <div className="cwui-check-row">
                    <label className="cwui-check"><input id="cw-sp-log-start" type="checkbox" checked={editor.logStart} onChange={(event) => updateEditor({ logStart: event.target.checked })} /><span>{isEnglish ? 'Log at Session Start' : '在会话开始时记录'}</span></label>
                    <label className="cwui-check"><input id="cw-sp-log-end" type="checkbox" checked={editor.logEnd} onChange={(event) => updateEditor({ logEnd: event.target.checked })} /><span>{isEnglish ? 'Log at Session End' : '在会话结束时记录'}</span></label>
                  </div>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Log Forwarding' : '日志转发'}>
                  <select id="cw-sp-log-setting" className="cwui-select" value={editor.logSetting} onChange={(event) => updateEditor({ logSetting: event.target.value })}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {[...new Set([...(editor.logSetting ? [editor.logSetting] : []), ...logForwardingProfiles])]
                      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
                      .map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
              </fieldset>
              <fieldset className="cwui-fieldset">
                <legend>{isEnglish ? 'Other Settings' : '其他设置'}</legend>
                <CwFormRow label={isEnglish ? 'Schedule' : '计划'}>
                  <select id="cw-sp-schedule" className="cwui-select" value={editor.schedule} onChange={(event) => updateEditor({ schedule: event.target.value })}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {[...new Set([...(editor.schedule ? [editor.schedule] : []), ...options.schedule])].map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'QoS Marking' : 'QoS 标记'}>
                  <div className="cwui-qos-row">
                    <select id="cw-sp-qos-type" className="cwui-select" value={editor.qosMarkingType} onChange={(event) => updateEditor({ qosMarkingType: event.target.value as QosMarkingType, qosMarkingValue: '' })}>
                      <option value="none">{isEnglish ? 'None' : '无'}</option>
                      <option value="ip-dscp">{isEnglish ? 'IP DSCP' : 'IP DSCP'}</option>
                      <option value="ip-precedence">{isEnglish ? 'IP Precedence' : 'IP 优先级'}</option>
                    </select>
                    {editor.qosMarkingType !== 'none' ? (
                      <>
                        <input id="cw-sp-qos-value" className="cwui-input" list="cw-sp-qos-values" value={editor.qosMarkingValue} spellCheck={false} maxLength={31} placeholder={editor.qosMarkingType === 'ip-dscp' ? 'af21' : '011'} onChange={(event) => updateEditor({ qosMarkingValue: event.target.value })} />
                        <datalist id="cw-sp-qos-values">
                          {(editor.qosMarkingType === 'ip-dscp' ? QOS_DSCP_VALUES : QOS_PRECEDENCE_VALUES).map((value) => <option key={value} value={value} />)}
                        </datalist>
                      </>
                    ) : null}
                  </div>
                </CwFormRow>
                <CwFormRow label="">
                  <label className="cwui-check"><input id="cw-sp-disable-inspect" type="checkbox" checked={editor.disableServerResponseInspection} onChange={(event) => updateEditor({ disableServerResponseInspection: event.target.checked })} /><span>{isEnglish ? 'Disable Server Response Inspection' : '禁用服务器响应检查'}</span></label>
                </CwFormRow>
              </fieldset>
              <CwFormRow label="">
                <div className="cwui-check-column">
                  <label className="cwui-check"><input id="cw-sp-disabled" type="checkbox" checked={editor.disabled} onChange={(event) => updateEditor({ disabled: event.target.checked })} /><span>{isEnglish ? 'Disable this rule' : '禁用此规则'}</span></label>
                </div>
              </CwFormRow>
              <fieldset className="cwui-fieldset">
                <legend>{isEnglish ? 'Profile Setting' : '配置文件设置'}</legend>
                <CwFormRow label={isEnglish ? 'Profile Type' : '配置文件类型'}>
                  <select
                    id="cw-sp-profile-mode"
                    className="cwui-select"
                    value={editor.profileSettingMode}
                    onChange={(event) => updateEditor({ profileSettingMode: event.target.value as ProfileSettingMode, profileSettingDirty: true })}
                  >
                    <option value="none">{isEnglish ? 'None' : '无'}</option>
                    <option value="group">{isEnglish ? 'Profile Group' : '配置文件组'}</option>
                    <option value="profiles">{isEnglish ? 'Profiles' : '配置文件'}</option>
                  </select>
                </CwFormRow>
                {editor.profileSettingMode === 'group' ? (
                  <CwFormRow label={isEnglish ? 'Profile Group' : '配置文件组'}>
                    <select
                      id="cw-sp-profile-group"
                      className="cwui-select"
                      value={editor.profileGroup}
                      onChange={(event) => updateEditor({ profileGroup: event.target.value, profileSettingDirty: true })}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {[...new Set([...(editor.profileGroup ? [editor.profileGroup] : []), ...profileOptions.groups])]
                        .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
                        .map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </CwFormRow>
                ) : null}
                {editor.profileSettingMode === 'profiles' ? (
                  <div className="cwui-profile-setting-grid">
                    {(gtpEnabled ? PROFILE_TYPES : PROFILE_TYPES.filter(([key]) => key !== 'gtp' || Boolean(editor.profileProfiles.gtp))).map(([key, english, chinese]) => (
                      <CwFormRow key={key} label={isEnglish ? english : chinese}>
                        <select
                          id={`cw-sp-profile-${key}`}
                          className="cwui-select"
                          value={editor.profileProfiles[key]}
                          onChange={(event) => updateEditor({
                            profileProfiles: { ...editor.profileProfiles, [key]: event.target.value },
                            profileSettingDirty: true
                          })}
                        >
                          <option value="">{isEnglish ? 'None' : '无'}</option>
                          {[...new Set([...(editor.profileProfiles[key] ? [editor.profileProfiles[key]] : []), ...profileOptions.profiles[key]])]
                            .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
                            .map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>
                      </CwFormRow>
                    ))}
                  </div>
                ) : null}
              </fieldset>
            </div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
      {policyMatch ? (
        <CwDialog
          title={isEnglish ? 'Test Policy Match' : '测试策略匹配'}
          isEnglish={isEnglish}
          width={720}
          onCancel={() => { setPolicyMatch(null); setPolicyMatchError(''); setPolicyMatchResult(null) }}
          onConfirm={() => void runPolicyMatch()}
          confirmDisabled={policyMatchLoading}
          confirmLabel={isEnglish ? 'Test' : '测试'}
          cancelLabel={isEnglish ? 'Close' : '关闭'}
        >
          <div className="cwui-form">
            <div className="cwui-section-title">{isEnglish ? 'Traffic Match Criteria' : '流量匹配条件'}</div>
            <div className="cwui-policy-match-grid">
              <CwFormRow label={isEnglish ? 'Source Zone' : '源区域'}><input id="cw-sec-pm-from" className="cwui-input" value={policyMatch.from} list="cw-sec-pm-zones" spellCheck={false} placeholder="trust" onChange={(event) => setPolicyMatch({ ...policyMatch, from: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Zone' : '目的区域'}><input id="cw-sec-pm-to" className="cwui-input" value={policyMatch.to} list="cw-sec-pm-zones" spellCheck={false} placeholder="untrust" onChange={(event) => setPolicyMatch({ ...policyMatch, to: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source IP' : '源 IP'}><input id="cw-sec-pm-source" className="cwui-input" value={policyMatch.source} spellCheck={false} placeholder="10.1.1.1" onChange={(event) => setPolicyMatch({ ...policyMatch, source: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination IP' : '目的 IP'}><input id="cw-sec-pm-destination" className="cwui-input" value={policyMatch.destination} spellCheck={false} placeholder="8.8.8.8" onChange={(event) => setPolicyMatch({ ...policyMatch, destination: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Protocol' : '协议'}>
                <select id="cw-sec-pm-protocol" className="cwui-select" value={policyMatch.protocol} onChange={(event) => setPolicyMatch({ ...policyMatch, protocol: event.target.value })}>
                  <option value="6">TCP (6)</option>
                  <option value="17">UDP (17)</option>
                  <option value="1">ICMP (1)</option>
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Port' : '目的端口'}><input id="cw-sec-pm-port" className="cwui-input" value={policyMatch.destinationPort} disabled={policyMatch.protocol === '1'} inputMode="numeric" spellCheck={false} placeholder={policyMatch.protocol === '1' ? '—' : '443'} onChange={(event) => setPolicyMatch({ ...policyMatch, destinationPort: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Application (optional)' : '应用（可选）'}><input id="cw-sec-pm-app" className="cwui-input" value={policyMatch.application} spellCheck={false} placeholder="ssl" onChange={(event) => setPolicyMatch({ ...policyMatch, application: event.target.value })} /></CwFormRow>
            </div>
            <datalist id="cw-sec-pm-zones">{policyMatchZoneOptions.map((zone) => <option key={zone} value={zone} />)}</datalist>
            {policyMatchError ? <div className="cwui-form-error">{policyMatchError}</div> : null}
            {policyMatchResult !== null ? (
              <div className="cwui-policy-match-result">
                <div className="cwui-section-title">{isEnglish ? 'Match Result' : '匹配结果'}</div>
                {policyMatchResult.length === 0 ? null : policyMatchResult.map((rule, index) => (
                  <div className="cwui-policy-match-card" key={`${rule.name}-${index}`}>
                    <div className="cwui-policy-match-head"><strong>{rule.name}</strong><span>{rule.action}</span></div>
                    <div>{rule.from} → {rule.to}</div>
                    <div>{rule.source} → {rule.destination}</div>
                    <div>{isEnglish ? 'App/Service' : '应用/服务'}: {rule.applicationService || '—'}</div>
                    <div>{isEnglish ? 'User' : '用户'}: {rule.user || '—'}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </CwDialog>
      ) : null}
      {groupMode ? (
        <CwDialog
          title={groupMode === 'change' ? (isEnglish ? 'Change Group of All Rules' : '更改组内全部规则的组') : groupMode === 'clone' ? (isEnglish ? 'Clone All Rules in Group' : '克隆组内全部规则') : groupMode === 'move' ? (isEnglish ? 'Move All Rules in Group' : '移动组内全部规则') : (isEnglish ? 'Delete All Rules in Group' : '删除组内全部规则')}
          isEnglish={isEnglish}
          width={520}
          onCancel={() => { if (!groupBusy) { setGroupMode(null); setGroupError('') } }}
          onConfirm={() => void applyGroupDialog()}
          confirmDisabled={groupBusy || !groupSource || ((groupMode === 'change' || groupMode === 'clone') && !groupTarget) || (groupMode === 'move' && !groupTargetRule)}
          confirmLabel={groupMode === 'change' ? (isEnglish ? 'Change' : '更改') : groupMode === 'clone' ? (isEnglish ? 'Clone' : '克隆') : groupMode === 'move' ? (isEnglish ? 'Move' : '移动') : (isEnglish ? 'Delete' : '删除')}
          cancelLabel={isEnglish ? 'Cancel' : '取消'}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Group' : '组'}>
              <select id="cw-sp-group-source" className="cwui-select" value={groupSource} onChange={(event) => { const nextSource = event.target.value; const previousSource = groupSource; setGroupSource(nextSource); if (groupMode === 'move') setGroupTargetRule(entries.find((row) => !row.isDefault && row.groupTag !== nextSource)?.name ?? ''); else if (groupMode === 'clone' && (groupTarget === previousSource || !groupTarget)) setGroupTarget(nextSource); else if (groupTarget === nextSource) setGroupTarget(groupTargetOptions.find((tag) => tag !== nextSource) ?? '') }}>
                {groupNames.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
              </select>
            </CwFormRow>
            {groupMode === 'change' || groupMode === 'clone' ? (
              <CwFormRow label={groupMode === 'clone' ? (isEnglish ? 'Target Group' : '目标组') : (isEnglish ? 'New Group' : '新组')}>
                <select id="cw-sp-group-target" className="cwui-select" value={groupTarget} onChange={(event) => setGroupTarget(event.target.value)}>
                  {groupTargetOptions.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </CwFormRow>
            ) : null}
            {groupMode === 'move' ? (
              <>
                <CwFormRow label={isEnglish ? 'Target Rule' : '目标规则'}>
                  <select id="cw-sp-group-target-rule" className="cwui-select" value={groupTargetRule} onChange={(event) => setGroupTargetRule(event.target.value)}>
                    {groupMoveTargets.map((row) => <option key={row.key} value={row.name}>{row.name}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Position' : '位置'}>
                  <select id="cw-sp-group-move-position" className="cwui-select" value={groupMovePosition} onChange={(event) => setGroupMovePosition(event.target.value === 'after' ? 'after' : 'before')}>
                    <option value="before">{isEnglish ? 'Before' : '之前'}</option>
                    <option value="after">{isEnglish ? 'After' : '之后'}</option>
                  </select>
                </CwFormRow>
              </>
            ) : null}
            <div className="cwui-form-note">
              {groupMode === 'change'
                ? (isEnglish ? 'Changes the group tag of every rule currently in the selected group.' : '更改当前所选组中全部规则的组标签。')
                : groupMode === 'clone'
                  ? (isEnglish ? 'Clones every rule currently in the source group with new unique names, placing the clones at the end of the rulebase.' : '克隆源组中的所有规则并生成唯一的新名称，克隆规则追加到规则库末尾。')
                  : groupMode === 'move'
                    ? (isEnglish ? 'Moves every rule currently in the source group before or after the selected target rule.' : '将源组中的全部规则移动到所选目标规则之前或之后。')
                    : (isEnglish ? 'Deletes every rule currently in the selected group. This cannot be undone without a config backup.' : '删除当前所选组中的全部规则；没有配置备份时无法恢复。')}
            </div>
            {groupError ? <div className="cwui-form-error">{groupError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
