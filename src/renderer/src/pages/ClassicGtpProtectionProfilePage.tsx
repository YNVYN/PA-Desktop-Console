import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicSecurityProfiles2.css'

const DEVICE_NAME = 'localhost.localdomain'
type CheckAction = 'allow' | 'alert' | 'block'
type ValidityAction = 'alert' | 'block'

interface FilterRule {
  key: string
  name: string
  description: string
  action: CheckAction
}

interface GtpEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  v1Stateful: boolean
  v1Action: ValidityAction
  v1ReservedIe: boolean
  v1OrderIe: boolean
  v1LengthIe: boolean
  v1ReservedHdr: boolean
  v1UnknownMsg: boolean
  v2Stateful: boolean
  v2Action: ValidityAction
  v2ReservedIe: boolean
  v2LengthIe: boolean
  v2ReservedHdr: boolean
  v2UnknownMsg: boolean
  uAction: ValidityAction
  uReservedIe: boolean
  uOrderIe: boolean
  uLengthIe: boolean
  uReservedHdr: boolean
  uUnknownMsg: boolean
  gtpInGtp: CheckAction
  userIpSpoofing: CheckAction
  uContentInspection: boolean
  uLogStart: boolean
  uLogEnd: boolean
  fiveGHttp2: boolean
  pfcpStateful: boolean
  pfcpAssoc: CheckAction
  pfcpSession: CheckAction
  pfcpSeq: CheckAction
  pfcpLogAssocStart: boolean
  pfcpLogAssocEnd: boolean
  pfcpLogSessionStart: boolean
  pfcpLogSessionEnd: boolean
  imsiRules: FilterRule[]
  apnRules: FilterRule[]
  rat: Record<string, CheckAction>
  corrEnabled: boolean
  corrMode: 'loose' | 'strict'
  corrSource: 'pfcp' | 'radius'
  corrLogStart: boolean
  corrLogEnd: boolean
  upGtpu: boolean
  tunnelMax: string
  tunnelAlert: string
  tunnelLogFreq: string
  userLocation: boolean
  packetCapture: boolean
  entry: XmlElement | null
}

const RAT_OPTIONS: Array<{ key: string; label: string; labelEn: string }> = [
  { key: 'nr', label: 'NR（5G）', labelEn: 'NR (5G)' },
  { key: 'eutran', label: 'E-UTRAN（LTE）', labelEn: 'E-UTRAN (LTE)' },
  { key: 'utran', label: 'UTRAN（3G）', labelEn: 'UTRAN (3G)' },
  { key: 'geran', label: 'GERAN（2G）', labelEn: 'GERAN (2G)' },
  { key: 'wlan', label: 'WLAN', labelEn: 'WLAN' },
  { key: 'gan', label: 'GAN', labelEn: 'GAN' },
  { key: 'hspa-evolution', label: 'HSPA Evolution', labelEn: 'HSPA Evolution' },
  { key: 'virtual', label: 'Virtual', labelEn: 'Virtual' },
  { key: 'eutran-nb-iot', label: 'E-UTRAN NB-IoT', labelEn: 'E-UTRAN NB-IoT' },
  { key: 'lte-m', label: 'LTE-M', labelEn: 'LTE-M' }
]

const ACTION_LABELS: Record<CheckAction, { label: string; labelEn: string }> = {
  allow: { label: '允许', labelEn: 'Allow' },
  alert: { label: '告警', labelEn: 'Alert' },
  block: { label: '阻止', labelEn: 'Block' }
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function setBool(parent: XmlElement, tag: string, value: boolean): void {
  setText(parent, tag, value ? 'yes' : 'no')
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function readBool(parent: XmlElement | null | undefined, tag: string, defaultOn = false): boolean {
  const value = readText(parent, tag)
  if (value === 'yes') return true
  if (value === 'no') return false
  return defaultOn
}

function actionOf(value: string, fallback: CheckAction): CheckAction {
  return value === 'alert' || value === 'block' || value === 'allow' ? value : fallback
}

function validityAction(value: string): ValidityAction {
  return value === 'block' ? 'block' : 'alert'
}

function readRuleList(node: XmlElement | null, prefix: string): FilterRule[] {
  return (node?.children ?? [])
    .filter((child) => child.tag === 'entry' && child.attributes.name)
    .map((child, index) => ({
      key: `${prefix}-${child.attributes.name ?? index}-${index}`,
      name: child.attributes.name ?? '',
      description: readText(child, 'description'),
      action: actionOf(readText(child, 'action'), 'allow')
    }))
}

function readEditor(entry: XmlElement): Omit<GtpEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const inspection = childOf(entry, 'gtp-inspection')
  const gtpC = inspection ? childOf(inspection, 'gtp-c') : null
  const v1 = gtpC ? childOf(gtpC, 'gtpv1-c') : null
  const v2 = gtpC ? childOf(gtpC, 'gtpv2-c') : null
  const v1Checks = v1 ? childOf(v1, 'validity-checks') : null
  const v2Checks = v2 ? childOf(v2, 'validity-checks') : null
  const gtpU = inspection ? childOf(inspection, 'gtp-u') : null
  const uChecks = gtpU ? childOf(gtpU, 'validity-checks') : null
  const fiveG = inspection ? childOf(inspection, 'gtp-5g-c') : null
  const pfcp = inspection ? childOf(inspection, 'pfcp') : null
  const filtering = childOf(entry, 'filtering')
  const ratNode = filtering ? childOf(filtering, 'rat') : null
  const rat = Object.fromEntries(RAT_OPTIONS.map((item) => [item.key, actionOf(readText(ratNode, item.key), 'allow')])) as Record<string, CheckAction>
  const corr = childOf(entry, 'correlation')
  const tunnel = childOf(entry, 'tunnel-limit')
  const tunnelU = tunnel ? childOf(tunnel, 'gtp-u') : null
  const gtpLog = childOf(entry, 'gtp-log')
  return {
    description: readText(entry, 'description'),
    v1Stateful: readBool(v1, 'stateful-inspection'),
    v1Action: validityAction(readText(v1Checks, 'action')),
    v1ReservedIe: readBool(v1Checks, 'reserved-ie'),
    v1OrderIe: readBool(v1Checks, 'order-of-ie'),
    v1LengthIe: readBool(v1Checks, 'length-of-ie'),
    v1ReservedHdr: readBool(v1Checks, 'reserved-hdr-field'),
    v1UnknownMsg: readBool(v1Checks, 'unknown-message'),
    v2Stateful: readBool(v2, 'stateful-inspection'),
    v2Action: validityAction(readText(v2Checks, 'action')),
    v2ReservedIe: readBool(v2Checks, 'reserved-ie'),
    v2LengthIe: readBool(v2Checks, 'length-of-ie'),
    v2ReservedHdr: readBool(v2Checks, 'reserved-hdr-field'),
    v2UnknownMsg: readBool(v2Checks, 'unknown-message'),
    uAction: validityAction(readText(uChecks, 'action')),
    uReservedIe: readBool(uChecks, 'reserved-ie'),
    uOrderIe: readBool(uChecks, 'order-of-ie'),
    uLengthIe: readBool(uChecks, 'length-of-ie'),
    uReservedHdr: readBool(uChecks, 'reserved-hdr-field'),
    uUnknownMsg: readBool(uChecks, 'unknown-message'),
    gtpInGtp: actionOf(readText(gtpU, 'gtp-in-gtp'), 'block'),
    userIpSpoofing: actionOf(readText(gtpU, 'user-ip-spoofing'), 'block'),
    uContentInspection: readBool(gtpU, 'gtpu-content-inspection'),
    uLogStart: readBool(gtpU, 'log-at-session-start'),
    uLogEnd: readBool(gtpU, 'log-at-session-end'),
    fiveGHttp2: readBool(fiveG, 'gtp-5g-http2'),
    pfcpStateful: readBool(pfcp, 'stateful-inspection'),
    pfcpAssoc: actionOf(readText(pfcp, 'check-association-msg'), 'allow'),
    pfcpSession: actionOf(readText(pfcp, 'check-session-msg'), 'allow'),
    pfcpSeq: actionOf(readText(pfcp, 'check-seq-num'), 'allow'),
    pfcpLogAssocStart: readBool(pfcp, 'log-at-association-start'),
    pfcpLogAssocEnd: readBool(pfcp, 'log-at-association-end'),
    pfcpLogSessionStart: readBool(pfcp, 'log-at-session-start'),
    pfcpLogSessionEnd: readBool(pfcp, 'log-at-session-end'),
    imsiRules: readRuleList(filtering ? childOf(filtering, 'imsi-prefix') : null, 'imsi'),
    apnRules: readRuleList(filtering ? childOf(filtering, 'apn') : null, 'apn'),
    rat,
    corrEnabled: readBool(corr, 'ueip-correlation'),
    corrMode: readText(corr, 'mode') === 'strict' ? 'strict' : 'loose',
    corrSource: readText(corr, 'source') === 'radius' ? 'radius' : 'pfcp',
    corrLogStart: readBool(corr, 'log-at-ueip-start'),
    corrLogEnd: readBool(corr, 'log-at-ueip-end'),
    upGtpu: corr ? readBool(corr, 'up-gtpu', true) : true,
    tunnelMax: (tunnelU ? readText(tunnelU, 'max-tunnel-limit') : '') || '0',
    tunnelAlert: (tunnelU ? readText(tunnelU, 'alert-tunnel-limit') : '') || '0',
    tunnelLogFreq: (tunnel ? readText(tunnel, 'log-frequency') : '') || '100',
    userLocation: readBool(gtpLog, 'user-location'),
    packetCapture: readBool(gtpLog, 'packet-capture')
  }
}

function buildRule(entry: XmlElement | undefined, rule: FilterRule, prefix: 'imsi-prefix' | 'apn' | 'gtp-u'): XmlElement {
  const node = entry ? cloneElement(entry) : emptyElement('entry', { name: rule.name.trim() })
  node.attributes.name = rule.name.trim()
  setText(node, 'description', rule.description.trim())
  setText(node, 'action', rule.action)
  return node
}

function validityNode(action: ValidityAction, flags: Array<[string, boolean]>, existing: XmlElement | null): XmlElement {
  const node = existing ? cloneElement(existing) : emptyElement('validity-checks')
  setText(node, 'action', action)
  for (const [tag, value] of flags) setBool(node, tag, value)
  return node
}

function applyEditor(editor: GtpEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'description', editor.description.trim())

  const existingInspection = childOf(entry, 'gtp-inspection')
  const inspection = existingInspection ? cloneElement(existingInspection) : emptyElement('gtp-inspection')
  removeChildren(entry, 'gtp-inspection')
  entry.children.push(inspection)

  const existingC = childOf(existingInspection, 'gtp-c')
  const gtpC = existingC ? cloneElement(existingC) : emptyElement('gtp-c')
  removeChildren(inspection, 'gtp-c')
  inspectPush(inspection, gtpC, 'gtp-c')
  const existingV1 = childOf(existingC, 'gtpv1-c')
  const v1 = existingV1 ? cloneElement(existingV1) : emptyElement('gtpv1-c')
  removeChildren(gtpC, 'gtpv1-c')
  removeChildren(gtpC, 'gtpv2-c')
  setBool(v1, 'stateful-inspection', editor.v1Stateful)
  removeChildren(v1, 'validity-checks')
  v1.children.push(validityNode(editor.v1Action, [
    ['reserved-ie', editor.v1ReservedIe],
    ['order-of-ie', editor.v1OrderIe],
    ['length-of-ie', editor.v1LengthIe],
    ['reserved-hdr-field', editor.v1ReservedHdr],
    ['unknown-message', editor.v1UnknownMsg]
  ], existingV1 ? childOf(existingV1, 'validity-checks') : null))
  gtpC.children.push(v1)
  const existingV2 = childOf(existingC, 'gtpv2-c')
  const v2 = existingV2 ? cloneElement(existingV2) : emptyElement('gtpv2-c')
  setBool(v2, 'stateful-inspection', editor.v2Stateful)
  removeChildren(v2, 'validity-checks')
  v2.children.push(validityNode(editor.v2Action, [
    ['reserved-ie', editor.v2ReservedIe],
    ['length-of-ie', editor.v2LengthIe],
    ['reserved-hdr-field', editor.v2ReservedHdr],
    ['unknown-message', editor.v2UnknownMsg]
  ], existingV2 ? childOf(existingV2, 'validity-checks') : null))
  gtpC.children.push(v2)

  const existingU = childOf(existingInspection, 'gtp-u')
  const gtpU = existingU ? cloneElement(existingU) : emptyElement('gtp-u')
  removeChildren(inspection, 'gtp-u')
  inspectPush(inspection, gtpU, 'gtp-u')
  removeChildren(gtpU, 'validity-checks')
  gtpU.children.push(validityNode(editor.uAction, [
    ['reserved-ie', editor.uReservedIe],
    ['order-of-ie', editor.uOrderIe],
    ['length-of-ie', editor.uLengthIe],
    ['reserved-hdr-field', editor.uReservedHdr],
    ['unknown-message', editor.uUnknownMsg]
  ], existingU ? childOf(existingU, 'validity-checks') : null))
  setText(gtpU, 'gtp-in-gtp', editor.gtpInGtp)
  setText(gtpU, 'user-ip-spoofing', editor.userIpSpoofing)
  setBool(gtpU, 'gtpu-content-inspection', editor.uContentInspection)
  setBool(gtpU, 'log-at-session-start', editor.uLogStart)
  setBool(gtpU, 'log-at-session-end', editor.uLogEnd)

  const existing5g = childOf(existingInspection, 'gtp-5g-c')
  const fiveG = existing5g ? cloneElement(existing5g) : emptyElement('gtp-5g-c')
  removeChildren(inspection, 'gtp-5g-c')
  setBool(fiveG, 'gtp-5g-http2', editor.fiveGHttp2)
  inspectPush(inspection, fiveG, 'gtp-5g-c')

  const existingPfcp = childOf(existingInspection, 'pfcp')
  const pfcp = existingPfcp ? cloneElement(existingPfcp) : emptyElement('pfcp')
  removeChildren(inspection, 'pfcp')
  setBool(pfcp, 'stateful-inspection', editor.pfcpStateful)
  setText(pfcp, 'check-association-msg', editor.pfcpAssoc)
  setText(pfcp, 'check-session-msg', editor.pfcpSession)
  setText(pfcp, 'check-seq-num', editor.pfcpSeq)
  setBool(pfcp, 'log-at-association-start', editor.pfcpLogAssocStart)
  setBool(pfcp, 'log-at-association-end', editor.pfcpLogAssocEnd)
  setBool(pfcp, 'log-at-session-start', editor.pfcpLogSessionStart)
  setBool(pfcp, 'log-at-session-end', editor.pfcpLogSessionEnd)
  inspectPush(inspection, pfcp, 'pfcp')

  const existingFiltering = childOf(entry, 'filtering')
  const filtering = existingFiltering ? cloneElement(existingFiltering) : emptyElement('filtering')
  removeChildren(entry, 'filtering')
  const existingImsi = existingFiltering ? childOf(existingFiltering, 'imsi-prefix') : null
  const existingApn = existingFiltering ? childOf(existingFiltering, 'apn') : null
  const existingRat = existingFiltering ? childOf(existingFiltering, 'rat') : null
  removeChildren(filtering, 'imsi-prefix')
  removeChildren(filtering, 'apn')
  removeChildren(filtering, 'rat')
  if (editor.imsiRules.length > 0) {
    const node = emptyElement('imsi-prefix')
    node.children = editor.imsiRules.map((rule) => buildRule(childOf(existingImsi, 'entry') ? (existingImsi?.children.find((c) => c.tag === 'entry' && c.attributes.name === rule.name.trim())) : undefined, rule, 'imsi-prefix'))
    filtering.children.push(node)
  }
  if (editor.apnRules.length > 0) {
    const node = emptyElement('apn')
    node.children = editor.apnRules.map((rule) => buildRule(childOf(existingApn, 'entry') ? (existingApn?.children.find((c) => c.tag === 'entry' && c.attributes.name === rule.name.trim())) : undefined, rule, 'apn'))
    filtering.children.push(node)
  }
  const ratChanges = RAT_OPTIONS.some((item) => editor.rat[item.key] !== 'allow')
  if (existingRat || ratChanges) {
    const node = existingRat ? cloneElement(existingRat) : emptyElement('rat')
    removeChildren(node, tagIdentity)
    for (const item of RAT_OPTIONS) node.children.push(Object.assign(emptyElement(item.key), { text: editor.rat[item.key] ?? 'allow' }))
    filtering.children.push(node)
  }
  if (filtering.children.length > 0) entry.children.push(filtering)

  const existingCorr = childOf(entry, 'correlation')
  removeChildren(entry, 'correlation')
  if (editor.corrEnabled) {
    const corr = existingCorr ? cloneElement(existingCorr) : emptyElement('correlation')
    setBool(corr, 'ueip-correlation', true)
    setText(corr, 'mode', editor.corrMode)
    setText(corr, 'source', editor.corrSource)
    setBool(corr, 'log-at-ueip-start', editor.corrLogStart)
    setBool(corr, 'log-at-ueip-end', editor.corrLogEnd)
    setBool(corr, 'up-gtpu', editor.upGtpu)
    entry.children.push(corr)
  }

  const existingTunnel = childOf(entry, 'tunnel-limit')
  const tunnelTouched = Boolean(existingTunnel) || editor.tunnelMax.trim() !== '0' || editor.tunnelAlert.trim() !== '0' || editor.tunnelLogFreq.trim() !== '100'
  removeChildren(entry, 'tunnel-limit')
  if (tunnelTouched) {
    const tunnel = existingTunnel ? cloneElement(existingTunnel) : emptyElement('tunnel-limit')
    const tunnelU = existingTunnel ? childOf(existingTunnel, 'gtp-u') : null
    const newU = tunnelU ? cloneElement(tunnelU) : emptyElement('gtp-u')
    removeChildren(tunnel, 'gtp-u')
    setText(newU, 'max-tunnel-limit', editor.tunnelMax.trim())
    setText(newU, 'alert-tunnel-limit', editor.tunnelAlert.trim())
    tunnel.children.push(newU)
    setText(tunnel, 'log-frequency', editor.tunnelLogFreq.trim())
    entry.children.push(tunnel)
  }

  const existingLog = childOf(entry, 'gtp-log')
  removeChildren(entry, 'gtp-log')
  if (existingLog || editor.userLocation || editor.packetCapture) {
    const log = existingLog ? cloneElement(existingLog) : emptyElement('gtp-log')
    setBool(log, 'user-location', editor.userLocation)
    setBool(log, 'packet-capture', editor.packetCapture)
    entry.children.push(log)
  }
  return entry
}

const tagIdentity = '__never__'

function inspectPush(parent: XmlElement, child: XmlElement, tag: string): void {
  if (!child) return
  if (child.tag !== tag) child.tag = tag
  parent.children.push(child)
}

function toValidity(value: string): ValidityAction {
  return value === 'block' ? 'block' : 'alert'
}

function defaultEditor(): Omit<GtpEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    description: '',
    v1Stateful: false,
    v1Action: 'alert',
    v1ReservedIe: false,
    v1OrderIe: false,
    v1LengthIe: false,
    v1ReservedHdr: false,
    v1UnknownMsg: false,
    v2Stateful: false,
    v2Action: 'alert',
    v2ReservedIe: false,
    v2LengthIe: false,
    v2ReservedHdr: false,
    v2UnknownMsg: false,
    uAction: 'alert',
    uReservedIe: false,
    uOrderIe: false,
    uLengthIe: false,
    uReservedHdr: false,
    uUnknownMsg: false,
    gtpInGtp: 'block',
    userIpSpoofing: 'block',
    uContentInspection: false,
    uLogStart: false,
    uLogEnd: false,
    fiveGHttp2: false,
    pfcpStateful: false,
    pfcpAssoc: 'allow',
    pfcpSession: 'allow',
    pfcpSeq: 'allow',
    pfcpLogAssocStart: false,
    pfcpLogAssocEnd: false,
    pfcpLogSessionStart: false,
    pfcpLogSessionEnd: false,
    imsiRules: [],
    apnRules: [],
    rat: Object.fromEntries(RAT_OPTIONS.map((item) => [item.key, 'allow'])) as Record<string, CheckAction>,
    corrEnabled: false,
    corrMode: 'loose',
    corrSource: 'pfcp',
    corrLogStart: false,
    corrLogEnd: false,
    upGtpu: true,
    tunnelMax: '0',
    tunnelAlert: '0',
    tunnelLogFreq: '100',
    userLocation: false,
    packetCapture: false
  }
}


type GtpDialogTab = 'general' | 'gtpu' | 'pfcp' | 'subscriber' | 'rat' | 'correlation'

export function ClassicGtpProtectionProfilePage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsys }, { key: 'profiles' }, { key: 'gtp' }], [vsys])
  const baseXPath = useMemo(() => `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/gtp`, [vsys])
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<GtpEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<GtpDialogTab>('general')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [baseXPath, reloadKey, steps])
  const records = useMemo(() => [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })).map((entry) => ({ entry, name: entry.attributes.name ?? '', ...readEditor(entry) })), [entries])
  const filtered = useMemo(() => { const needle = query.trim().toLowerCase(); if (!needle) return records; return records.filter((record) => [record.name, record.description, ...record.imsiRules.map((rule) => rule.name), ...record.apnRules.map((rule) => rule.name)].join(' ').toLowerCase().includes(needle)) }, [records, query])
  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null }); setDialogTab('general'); setFormError('') }
  const openEdit = (entry: XmlElement): void => { const name = entry.attributes.name ?? ''; setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) }); setDialogTab('general'); setFormError('') }
  const cloneSelected = (): void => { if (selectedKeys.length !== 1) return; const entry = entries.find((item) => (item.attributes.name ?? '') === selectedKeys[0]); if (!entry) return; const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? ''), 63); setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), imsiRules: readEditor(entry).imsiRules.map((rule, index) => ({ ...rule, key: `imsi-copy-${index}` })), apnRules: readEditor(entry).apnRules.map((rule, index) => ({ ...rule, key: `apn-copy-${index}` })), entry: null }); setDialogTab('general'); setFormError('') }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedKeys.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete GTP Protection Profile' : '删除 GTP 保护配置文件', message: isEnglish ? `Delete ${selectedKeys.length} selected profiles?` : `确定删除选中的 ${selectedKeys.length} 个配置文件吗？`, confirmLabel: isEnglish ? 'Delete' : '删除', danger: true })
    if (!ok) return
    try { for (const name of selectedKeys) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` })); setSelectedKeys([]); notify(isEnglish ? 'GTP protection profile deleted (not yet committed).' : 'GTP 保护配置文件已删除（尚未提交）。', 'success'); reload() } catch (deleteError) { notify(messageOf(deleteError), 'error') }
  }
  const updateEditor = (patch: Partial<GtpEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setFormError('') }
  const setBool = (key: keyof GtpEditor, checked: boolean): void => { updateEditor({ [key]: checked } as Partial<GtpEditor>) }
  const setAction = (key: keyof GtpEditor, value: string): void => { updateEditor({ [key]: value } as Partial<GtpEditor>) }
  const addRule = (kind: 'imsi' | 'apn'): void => { if (!editor) return; const list = kind === 'imsi' ? editor.imsiRules : editor.apnRules; const names = new Set(list.map((rule) => rule.name)); let index = 1; while (names.has(`${kind}-${index}`)) index += 1; const name = `${kind}-${index}`; const rule: FilterRule = { key: `${kind}-${Date.now()}`, name, description: '', action: 'allow' }; updateEditor(kind === 'imsi' ? { imsiRules: [...editor.imsiRules, rule] } : { apnRules: [...editor.apnRules, rule] }) }
  const updateRule = (kind: 'imsi' | 'apn', index: number, patch: Partial<FilterRule>): void => { if (!editor) return; const list = kind === 'imsi' ? editor.imsiRules : editor.apnRules; updateEditor(kind === 'imsi' ? { imsiRules: list.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, ...patch } : rule) } : { apnRules: list.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, ...patch } : rule) }) }
  const removeRule = (kind: 'imsi' | 'apn', index: number): void => { if (!editor) return; updateEditor(kind === 'imsi' ? { imsiRules: editor.imsiRules.filter((_, ruleIndex) => ruleIndex !== index) } : { apnRules: editor.apnRules.filter((_, ruleIndex) => ruleIndex !== index) }) }
  const save = async (): Promise<void> => {
    if (!editor || offline || saving) return
    const name = editor.name.trim()
    if (!/^[a-zA-Z0-9._-]{1,63}$/.test(name)) { setFormError(isEnglish ? 'Profile name must be 1–63 letters, digits, dots, underscores or hyphens.' : '配置文件名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((item) => (item.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。'); return }
    if (editor.description.trim().length > 255) { setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。'); return }
    for (const rule of [...editor.imsiRules, ...editor.apnRules]) { if (!rule.name.trim()) { setFormError(isEnglish ? 'IMSI/APN rule names must not be empty.' : 'IMSI/APN 规则名称不能为空。'); return } }
    for (const value of [editor.tunnelMax, editor.tunnelAlert, editor.tunnelLogFreq]) { if (value && !/^\d+$/.test(value)) { setFormError(isEnglish ? 'Tunnel limits must be numbers.' : '隧道限制必须为数字。'); return } }
    setSaving(true)
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) } : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(isEnglish ? `GTP protection profile “${name}” saved (not yet committed).` : `GTP 保护配置文件“${name}”已保存（尚未提交）。`, 'success'); setEditor(null); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const exportCsv = (): void => { const header = ['Name', 'Description', 'GTPv1-C', 'GTPv2-C', 'GTP-U', '5G', 'PFCP', 'Tunnel Max', 'Tunnel Alert']; const lines = filtered.map((record) => [record.name, record.description, record.v1Stateful ? 'enabled' : '', record.v2Stateful ? 'enabled' : '', record.uAction, record.fiveGHttp2 ? 'enabled' : '', record.pfcpStateful ? 'enabled' : '', record.tunnelMax, record.tunnelAlert].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')); const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'gtp-protection-profiles.csv'; anchor.click(); URL.revokeObjectURL(url) }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 200, render: (row: typeof filtered[number]) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.entry) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 100, render: () => vsys },
    { key: 'description', label: isEnglish ? 'DESCRIPTION' : '描述', width: 240, render: (row: typeof filtered[number]) => row.description || '—' },
    { key: 'summary', label: isEnglish ? 'CONFIGURATION SUMMARY' : '配置摘要', width: 480, render: (row: typeof filtered[number]) => [row.v1Stateful ? 'GTPv1-C' : '', row.v2Stateful ? 'GTPv2-C' : '', row.uAction, row.fiveGHttp2 ? '5G' : '', row.pfcpStateful ? 'PFCP' : '', row.tunnelMax ? `Tunnel Max ${row.tunnelMax}` : ''].filter(Boolean).join(' · ') }
  ]
  const tabs: Array<{ key: GtpDialogTab; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'gtpu', label: 'GTP-U' },
    { key: 'pfcp', label: '5G / PFCP' },
    { key: 'subscriber', label: isEnglish ? 'Subscriber / Equipment' : '用户 / 设备' },
    { key: 'rat', label: 'RAT' },
    { key: 'correlation', label: isEnglish ? 'Correlation and Logging' : '关联与日志' }
  ]
  const boolRow = (key: keyof GtpEditor, label: string) => <CwFormRow key={key} label={label}><label className="cwui-check"><input type="checkbox" checked={Boolean(editor?.[key])} onChange={(event) => setBool(key, event.target.checked)} /><span>{label}</span></label></CwFormRow>
  const actionRow = (key: keyof GtpEditor, label: string, options: Array<{ value: string; label: string; labelEn?: string }>) => <CwFormRow key={key} label={label}><select className="cwui-select" value={String(editor?.[key] ?? '')} onChange={(event) => setAction(key, event.target.value)}>{options.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn || option.label : option.label}</option>)}</select></CwFormRow>
  const ruleTable = (kind: 'imsi' | 'apn') => { if (!editor) return null; const list = kind === 'imsi' ? editor.imsiRules : editor.apnRules; const title = kind === 'imsi' ? 'IMSI' : 'APN'; return <div className="cwui-form"><div className="cwui-auth-grid-wrap"><table className="cwui-auth-grid"><thead><tr><th>{isEnglish ? `${title} NAME / PREFIX` : `${title} 名称 / 前缀`}</th><th>{isEnglish ? 'DESCRIPTION' : '描述'}</th><th>{isEnglish ? 'ACTION' : '动作'}</th><th /></tr></thead><tbody>{list.map((rule, index) => <tr key={rule.key}><td><input className="cwui-input" value={rule.name} aria-label={`${title} name`} onChange={(event) => updateRule(kind, index, { name: event.target.value })} /></td><td><input className="cwui-input" value={rule.description} aria-label={`${title} description`} onChange={(event) => updateRule(kind, index, { description: event.target.value })} /></td><td><select className="cwui-select" value={rule.action} onChange={(event) => updateRule(kind, index, { action: event.target.value as CheckAction })}>{Object.entries(ACTION_LABELS).map(([value, label]) => <option key={value} value={value}>{isEnglish ? label.labelEn : label.label}</option>)}</select></td><td><button type="button" className="cwui-btn" onClick={() => removeRule(kind, index)}>{isEnglish ? 'Delete' : '删除'}</button></td></tr>)}</tbody></table></div><div><button type="button" className="cwui-btn" onClick={() => addRule(kind)}><CirclePlus size={12} />{isEnglish ? `Add ${title} Rule` : `添加 ${title} 规则`}</button></div></div> }
  const dialog = editor ? (
    <CwDialog title={isEnglish ? 'GTP Protection Profile' : 'GTP 保护配置文件'} isEnglish={isEnglish} onCancel={() => setEditor(null)} onConfirm={() => void save()} confirmDisabled={saving || offline} width={850} className="cwui-gtp-profile-dialog">
      <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-sp2-gtp-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={63} onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
      <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-sp2-gtp-description" className="cwui-input" value={editor.description} maxLength={255} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
      <div className="cwui-dialog-tabs" role="tablist">{tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}</div>
      {dialogTab === 'general' ? <div className="cwui-form">
        <fieldset className="cwui-fieldset"><legend>GTPv1-C</legend>{boolRow('v1Stateful', isEnglish ? 'Stateful Inspection' : '状态检测')}{actionRow('v1Action', isEnglish ? 'Invalid Packet Action' : '无效报文动作', [{ value: 'alert', label: '告警', labelEn: 'Alert' }, { value: 'block', label: '阻止', labelEn: 'Block' }])}{boolRow('v1ReservedIe', isEnglish ? 'Check Reserved IE' : '检查保留 IE')}{boolRow('v1OrderIe', isEnglish ? 'Check Out-of-Order IE' : '检查乱序 IE')}{boolRow('v1LengthIe', isEnglish ? 'Check Length IE' : '检查长度 IE')}{boolRow('v1ReservedHdr', isEnglish ? 'Check Reserved Header' : '检查保留头')}{boolRow('v1UnknownMsg', isEnglish ? 'Unknown Message' : '未知消息')}</fieldset>
        <fieldset className="cwui-fieldset"><legend>GTPv2-C</legend>{boolRow('v2Stateful', isEnglish ? 'Stateful Inspection' : '状态检测')}{actionRow('v2Action', isEnglish ? 'Invalid Packet Action' : '无效报文动作', [{ value: 'alert', label: '告警', labelEn: 'Alert' }, { value: 'block', label: '阻止', labelEn: 'Block' }])}{boolRow('v2ReservedIe', isEnglish ? 'Check Reserved IE' : '检查保留 IE')}{boolRow('v2LengthIe', isEnglish ? 'Check Length IE' : '检查长度 IE')}{boolRow('v2ReservedHdr', isEnglish ? 'Check Reserved Header' : '检查保留头')}{boolRow('v2UnknownMsg', isEnglish ? 'Unknown Message' : '未知消息')}{boolRow('fiveGHttp2', isEnglish ? '5G HTTP/2' : '5G HTTP/2')}</fieldset>
      </div> : null}
      {dialogTab === 'gtpu' ? <div className="cwui-form">{actionRow('uAction', isEnglish ? 'Invalid Packet Action' : '无效报文动作', [{ value: 'alert', label: '告警', labelEn: 'Alert' }, { value: 'block', label: '阻止', labelEn: 'Block' }])}{boolRow('uReservedIe', isEnglish ? 'Check Reserved IE' : '检查保留 IE')}{boolRow('uOrderIe', isEnglish ? 'Check Out-of-Order IE' : '检查乱序 IE')}{boolRow('uLengthIe', isEnglish ? 'Check Length IE' : '检查长度 IE')}{boolRow('uReservedHdr', isEnglish ? 'Check Reserved Header' : '检查保留头')}{boolRow('uUnknownMsg', isEnglish ? 'Unknown Message' : '未知消息')}{actionRow('gtpInGtp', 'GTP-in-GTP', [{ value: 'allow', label: '允许', labelEn: 'Allow' }, { value: 'alert', label: '告警', labelEn: 'Alert' }, { value: 'block', label: '阻止', labelEn: 'Block' }])}{actionRow('userIpSpoofing', 'User IP Spoofing', [{ value: 'allow', label: '允许', labelEn: 'Allow' }, { value: 'alert', label: '告警', labelEn: 'Alert' }, { value: 'block', label: '阻止', labelEn: 'Block' }])}{boolRow('uContentInspection', isEnglish ? 'Content Inspection' : '内容检查')}{boolRow('uLogStart', isEnglish ? 'Log Session Start' : '记录会话开始')}{boolRow('uLogEnd', isEnglish ? 'Log Session End' : '记录会话结束')}{boolRow('upGtpu', 'UP-GTPU')}{boolRow('userLocation', isEnglish ? 'User Location' : '用户位置')}{boolRow('packetCapture', isEnglish ? 'Packet Capture' : '数据包捕获')}</div> : null}
      {dialogTab === 'pfcp' ? <div className="cwui-form">{boolRow('pfcpStateful', isEnglish ? 'PFCP Stateful Inspection' : 'PFCP 状态检测')}{actionRow('pfcpAssoc', isEnglish ? 'Association' : '关联', [{ value: 'allow', label: '允许', labelEn: 'Allow' }, { value: 'alert', label: '告警', labelEn: 'Alert' }, { value: 'block', label: '阻止', labelEn: 'Block' }])}{actionRow('pfcpSession', isEnglish ? 'Session' : '会话', [{ value: 'allow', label: '允许', labelEn: 'Allow' }, { value: 'alert', label: '告警', labelEn: 'Alert' }, { value: 'block', label: '阻止', labelEn: 'Block' }])}{actionRow('pfcpSeq', isEnglish ? 'Sequence' : '序列', [{ value: 'allow', label: '允许', labelEn: 'Allow' }, { value: 'alert', label: '告警', labelEn: 'Alert' }, { value: 'block', label: '阻止', labelEn: 'Block' }])}{boolRow('pfcpLogAssocStart', isEnglish ? 'Log Association Start' : '记录关联开始')}{boolRow('pfcpLogAssocEnd', isEnglish ? 'Log Association End' : '记录关联结束')}{boolRow('pfcpLogSessionStart', isEnglish ? 'Log Session Start' : '记录会话开始')}{boolRow('pfcpLogSessionEnd', isEnglish ? 'Log Session End' : '记录会话结束')}</div> : null}
      {dialogTab === 'subscriber' ? <div className="cwui-form"><div className="cwui-section-title">IMSI</div>{ruleTable('imsi')}<div className="cwui-section-title">APN</div>{ruleTable('apn')}</div> : null}
      {dialogTab === 'rat' ? <div className="cwui-form">{RAT_OPTIONS.map((item) => <CwFormRow key={item.key} label={isEnglish ? item.labelEn : item.label}><select className="cwui-select" value={editor.rat[item.key] ?? 'allow'} onChange={(event) => updateEditor({ rat: { ...editor.rat, [item.key]: event.target.value as CheckAction } })}><option value="allow">{isEnglish ? 'Allow' : '允许'}</option><option value="alert">{isEnglish ? 'Alert' : '告警'}</option><option value="block">{isEnglish ? 'Block' : '阻止'}</option></select></CwFormRow>)}</div> : null}
      {dialogTab === 'correlation' ? <div className="cwui-form">{boolRow('corrEnabled', isEnglish ? 'Enable Correlation' : '启用关联')}{actionRow('corrMode', isEnglish ? 'Correlation Mode' : '关联模式', [{ value: 'loose', label: '宽松', labelEn: 'Loose' }, { value: 'strict', label: '严格', labelEn: 'Strict' }])}{actionRow('corrSource', isEnglish ? 'Correlation Source' : '关联来源', [{ value: 'pfcp', label: 'PFCP', labelEn: 'PFCP' }, { value: 'radius', label: 'RADIUS', labelEn: 'RADIUS' }])}{boolRow('corrLogStart', isEnglish ? 'Log Correlation Start' : '记录关联开始')}{boolRow('corrLogEnd', isEnglish ? 'Log Correlation End' : '记录关联结束')}<CwFormRow label={isEnglish ? 'Tunnel Max' : '最大隧道数'}><input className="cwui-input" value={editor.tunnelMax} inputMode="numeric" onChange={(event) => updateEditor({ tunnelMax: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow><CwFormRow label={isEnglish ? 'Tunnel Alert' : '隧道告警阈值'}><input className="cwui-input" value={editor.tunnelAlert} inputMode="numeric" onChange={(event) => updateEditor({ tunnelAlert: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow><CwFormRow label={isEnglish ? 'Tunnel Log Frequency' : '隧道日志频率'}><input className="cwui-input" value={editor.tunnelLogFreq} inputMode="numeric" onChange={(event) => updateEditor({ tunnelLogFreq: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow></div> : null}
      {formError ? <div className="cwui-form-error">{formError}</div> : null}
    </CwDialog>
  ) : null
  return (
    <div className="cwui-page cwui-gtp-profile-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load Mobile Network Protection profiles: ' : '移动网络保护配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={filtered.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={filtered} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedKeys.length === 0 },
        { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedKeys.length !== 1 },
        { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
      ]} />
      {dialog}
    </div>
  )
}
