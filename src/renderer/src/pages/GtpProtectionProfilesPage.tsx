import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Pencil,
  Plus,
  RadioTower,
  RefreshCw,
  Trash2
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './GtpProtectionProfilesPage.css'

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

export function GtpProtectionProfilesPage(): JSX.Element {
  const { session, offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'profiles' },
      { key: 'gtp' }
    ],
    [vsys]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/gtp`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [gtpEnabled, setGtpEnabled] = useState<boolean | null>(null)
  const [enabling, setEnabling] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<GtpEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const settingSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'deviceconfig' },
          { key: 'setting' },
          { key: 'gtp' }
        ]
        const [result, settingResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(
            window.pa.executeRawApi({
              action: 'get',
              xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/setting/gtp`
            })
          ).catch((settingError) => {
            if (isMissingNodeError(settingError)) return { raw: '' } as { raw: string }
            throw settingError
          })
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        setGtpEnabled(parseConfigResponse(settingResult.raw, settingSteps)?.text?.trim() === 'yes')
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
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const data = readEditor(entry)
      return [
        entry.attributes.name ?? '',
        data.description,
        ...data.imsiRules.map((rule) => rule.name),
        ...data.apnRules.map((rule) => rule.name)
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }

  const copyProfile = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), entry: null })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<GtpEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const enableGtp = async (): Promise<void> => {
    if (enabling || offline) return
    setEnabling(true)
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/setting`,
          element: '<gtp>yes</gtp>'
        })
      )
      notify(isEnglish ? 'GTP security enabled (not yet committed).' : '已启用 GTP 安全检查（尚未提交）。', 'success')
      reload()
    } catch (enableError) {
      notify(`${isEnglish ? 'Failed to enable GTP security: ' : '启用 GTP 安全检查失败：'}${messageOf(enableError)}`, 'error')
    } finally {
      setEnabling(false)
    }
  }

  const addFilterRule = (kind: 'imsi' | 'apn'): void => {
    if (!editor) return
    const key = `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const rule: FilterRule = { key, name: '', description: '', action: 'allow' }
    if (kind === 'imsi') updateEditor({ imsiRules: [...editor.imsiRules, rule] })
    else updateEditor({ apnRules: [...editor.apnRules, rule] })
  }

  const updateFilterRule = (kind: 'imsi' | 'apn', key: string, patch: Partial<FilterRule>): void => {
    if (!editor) return
    updateEditor(kind === 'imsi'
      ? { imsiRules: editor.imsiRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) }
      : { apnRules: editor.apnRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeFilterRule = (kind: 'imsi' | 'apn', key: string): void => {
    if (!editor) return
    updateEditor(kind === 'imsi'
      ? { imsiRules: editor.imsiRules.filter((rule) => rule.key !== key) }
      : { apnRules: editor.apnRules.filter((rule) => rule.key !== key) })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this mobile network protection profile will be lost on close.' : '当前移动网络保护配置文件的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a profile name.' : '请输入配置文件名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'Profile name must be 1–63 letters, numbers, dots, underscores or hyphens.' : '配置文件名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。')
      return
    }
    if (editor.description.trim().length > 255) {
      setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。')
      return
    }
    if ((editor.v1Stateful || editor.v2Stateful || editor.pfcpStateful || editor.fiveGHttp2) && editor.corrEnabled) {
      setFormError(isEnglish ? 'UEIP correlation cannot be enabled together with GTPv1-C, GTPv2-C, 5G-C or PFCP inspection on the same profile.' : '同一配置文件中 UEIP 关联与 GTPv1-C/GTPv2-C/5G-C/PFCP 检查不能同时启用，请先关闭其中之一。')
      return
    }
    const imsiNames = new Set<string>()
    for (const rule of editor.imsiRules) {
      const value = rule.name.trim()
      if (!/^(\*|\d{2,15}\*?)$/.test(value)) {
        setFormError(isEnglish ? `IMSI prefix “${value || '(empty)'}” is invalid; use digits (optionally ending with *), 2–15 characters, or a standalone *.` : `IMSI 前缀“${value || '（空）'}”无效，请填写 2–15 位数字（可带末尾 *）或单个 *。`)
        return
      }
      if (imsiNames.has(value)) {
        setFormError(isEnglish ? `Duplicate IMSI prefix “${value}”.` : `IMSI 前缀“${value}”重复。`)
        return
      }
      imsiNames.add(value)
      if (rule.description.trim().length > 36) {
        setFormError(isEnglish ? 'IMSI description cannot exceed 36 characters.' : 'IMSI 描述不能超过 36 个字符。')
        return
      }
    }
    const apnNames = new Set<string>()
    for (const rule of editor.apnRules) {
      const value = rule.name.trim()
      if (!value || value.length > 100 || /\s/.test(value)) {
        setFormError(isEnglish ? `APN name “${value || '(empty)'}” is invalid; use 1–100 characters without spaces.` : `APN 名称“${value || '（空）'}”无效，请填写 1–100 个不含空格的字符。`)
        return
      }
      if (apnNames.has(value)) {
        setFormError(isEnglish ? `Duplicate APN name “${value}”.` : `APN 名称“${value}”重复。`)
        return
      }
      apnNames.add(value)
      if (rule.description.trim().length > 255) {
        setFormError(isEnglish ? 'APN description cannot exceed 255 characters.' : 'APN 描述不能超过 255 个字符。')
        return
      }
    }
    if (!/^\d+$/.test(editor.tunnelMax) || Number(editor.tunnelMax) > 100000000) {
      setFormError(isEnglish ? 'Maximum tunnel limit must be an integer between 0 and 100000000.' : '最大隧道数必须是 0–100000000 的整数。')
      return
    }
    if (!/^\d+$/.test(editor.tunnelAlert) || Number(editor.tunnelAlert) > 100000000) {
      setFormError(isEnglish ? 'Alert tunnel limit must be an integer between 0 and 100000000.' : '告警隧道数必须是 0–100000000 的整数。')
      return
    }
    if (!/^\d+$/.test(editor.tunnelLogFreq) || Number(editor.tunnelLogFreq) < 1 || Number(editor.tunnelLogFreq) > 10000000) {
      setFormError(isEnglish ? 'Tunnel log frequency must be an integer between 1 and 10000000.' : '隧道日志频率必须是 1–10000000 的整数。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Mobile network protection profile “${name}” created (not yet committed).` : `已创建移动网络保护配置文件“${name}”（尚未提交）。`
          : isEnglish ? `Mobile network protection profile “${name}” saved (not yet committed).` : `已保存移动网络保护配置文件“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeProfile = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete Mobile Network Protection Profile' : '删除移动网络保护配置文件',
      message: isEnglish ? `Delete mobile network protection profile “${name}”?` : `确定删除移动网络保护配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security policies or profile groups referencing this profile may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此配置文件的安全策略或配置文件组可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置文件',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `Mobile network protection profile “${name}” deleted (not yet committed).` : `已删除移动网络保护配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const actionLabel = (value: CheckAction): string => (isEnglish ? ACTION_LABELS[value].labelEn : ACTION_LABELS[value].label)

  const summary = (entry: XmlElement): string => {
    const data = readEditor(entry)
    const parts: string[] = []
    if (data.v1Stateful || data.v2Stateful) parts.push(isEnglish ? 'GTP-C stateful' : 'GTP-C 状态化')
    if (data.fiveGHttp2) parts.push(isEnglish ? '5G HTTP2' : '5G HTTP2')
    if (data.pfcpStateful) parts.push('PFCP')
    if (data.corrEnabled) parts.push(isEnglish ? 'UEIP correlation' : 'UEIP 关联')
    if (data.imsiRules.length > 0) parts.push(isEnglish ? `IMSI ${data.imsiRules.length}` : `IMSI ${data.imsiRules.length}`)
    if (data.apnRules.length > 0) parts.push(isEnglish ? `APN ${data.apnRules.length}` : `APN ${data.apnRules.length}`)
    return parts.join(' · ')
  }

  return (
    <div className="page gtp-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Security Profiles > Mobile Network Protection' : '对象 > 安全配置文件 > 移动网络保护'}
        title={isEnglish ? 'Mobile Network Protection' : '移动网络保护'}
        description={isEnglish ? 'Configure GTPv1/v2 GTP-U inspection, PFCP checks, IMSI/APN/RAT filtering, UEIP correlation and tunnel limits.' : '配置 GTPv1/v2、GTP-U、5G 与 PFCP 检查，IMSI/APN/RAT 过滤，UEIP 关联与隧道限制。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：移动网络保护编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load mobile network protection profiles: ' : '移动网络保护配置文件读取失败：'}
          {error}
          <button type="button" className="text-link gtp-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}
      {!loading && gtpEnabled === false ? (
        <Notice tone="warning">
          <div className="gtp-enable-banner">
            <span>{isEnglish ? 'GTP security is not enabled on this device; saving mobile network protection profiles will be rejected by PAN-OS.' : '设备的 GTP 安全检查尚未启用，保存移动网络保护配置文件会被 PAN-OS 拒绝。'}</span>
            <Button variant="secondary" size="sm" loading={enabling} disabled={enabling || offline} onClick={() => void enableGtp()}>
              {isEnglish ? 'Enable GTP Security' : '启用 GTP 安全检查'}
            </Button>
          </div>
        </Notice>
      ) : null}

      <section className="panel gtp-panel">
        <div className="panel-toolbar gtp-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search profiles, IMSI prefixes or APNs...' : '搜索配置文件、IMSI 前缀或 APN...'}
          />
          <div className="toolbar-meta gtp-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Mobile Network Profile' : '新建移动网络保护配置文件'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<RadioTower size={26} />}
            title={query ? (isEnglish ? 'No matching profiles' : '没有匹配的配置文件') : (isEnglish ? 'No mobile network protection profiles yet' : '还没有移动网络保护配置文件')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile with structured switches for GTP inspection, filtering, correlation and tunnel limits.'
                  : '新建配置文件即可用开关与下拉框配置 GTP 检查、过滤、关联和隧道限制，无需编写字段格式。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Mobile Network Profile' : '新建移动网络保护配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table gtp-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                  <th>{isEnglish ? 'Description' : '描述'}</th>
                  <th>{isEnglish ? 'Configuration Summary' : '配置摘要'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="gtp-name">
                          <span className="gtp-icon"><RadioTower size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td className="gtp-desc">{data.description || <span className="muted">—</span>}</td>
                      <td>
                        <div className="gtp-summary">
                          {summary(entry) ? <span>{summary(entry)}</span> : <span className="muted">{isEnglish ? 'Defaults' : '默认配置'}</span>}
                          <div className="gtp-summary-badges">
                            <Badge tone={data.v1Action === 'block' || data.v2Action === 'block' || data.uAction === 'block' ? 'amber' : 'blue'}>
                              {isEnglish ? 'Validity checks' : '校验检查'}
                            </Badge>
                            {data.corrEnabled ? <Badge tone="violet">UEIP</Badge> : null}
                            {data.pfcpStateful ? <Badge tone="cyan">PFCP</Badge> : null}
                          </div>
                        </div>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyProfile(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeProfile(entry)} disabled={offline || loading}>
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish ? 'Add Mobile Network Protection Profile' : '新建移动网络保护配置文件'
              : isEnglish ? `Edit “${editor.name}”` : `编辑移动网络保护配置文件“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={1060}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="gtp-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Mobile Network Profile' : '保存移动网络保护配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="gtp-editor">
            <section className="gtp-section">
              <div className="gtp-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="gtp-basic-grid">
                <Field
                  label={isEnglish ? 'Profile Name' : '配置文件名称'}
                  required
                  hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 63 characters, for example GTP-EDGE.' : '支持字母、数字、点、下划线和短横线，最多 63 个字符，例如 GTP-EDGE。'}
                >
                  <TextInput
                    value={editor.name}
                    autoFocus={editor.isNew}
                    disabled={!editor.isNew}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={63}
                    placeholder={isEnglish ? 'for example GTP-EDGE' : '例如 GTP-EDGE'}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Description (optional)' : '描述（可选）'} hint={isEnglish ? 'Maximum 255 characters.' : '最多 255 个字符，用于说明该配置文件的用途。'}>
                  <TextInput
                    value={editor.description}
                    maxLength={255}
                    placeholder={isEnglish ? 'Optional description' : '可选说明'}
                    onChange={(event) => updateEditor({ description: event.target.value })}
                  />
                </Field>
              </div>
            </section>

            <section className="gtp-section">
              <div className="gtp-section-head">
                <div>
                  <h3>{isEnglish ? 'GTP Inspection' : 'GTP 检查'}</h3>
                  <p>{isEnglish ? 'Configure stateful inspection and validity-check handling per protocol; illegal-message actions apply to the selected checks.' : '按协议设置状态化检查与合法性校验动作；勾选的校验项会按所选动作处理。'}</p>
                </div>
              </div>
              <div className="gtp-inspect-grid">
                <div className="gtp-inspect-card">
                  <h4>GTPv1-C</h4>
                  <div className="gtp-toggle-line">
                    <Checkbox checked={editor.v1Stateful} label={isEnglish ? 'Stateful Inspection' : '状态化检查'} onChange={(event) => updateEditor({ v1Stateful: event.target.checked })} />
                    <SelectInput value={editor.v1Action} aria-label="GTPv1-C 校验动作" onChange={(event) => updateEditor({ v1Action: toValidity(event.target.value) })}>
                      <option value="alert">{isEnglish ? 'Alert' : '告警'}</option>
                      <option value="block">{isEnglish ? 'Block' : '阻止'}</option>
                    </SelectInput>
                  </div>
                  <div className="gtp-flag-grid">
                    <Checkbox checked={editor.v1ReservedIe} label={isEnglish ? 'Reserved IE' : '保留 IE'} onChange={(event) => updateEditor({ v1ReservedIe: event.target.checked })} />
                    <Checkbox checked={editor.v1OrderIe} label={isEnglish ? 'IE Order' : 'IE 顺序'} onChange={(event) => updateEditor({ v1OrderIe: event.target.checked })} />
                    <Checkbox checked={editor.v1LengthIe} label={isEnglish ? 'IE Length' : 'IE 长度'} onChange={(event) => updateEditor({ v1LengthIe: event.target.checked })} />
                    <Checkbox checked={editor.v1ReservedHdr} label={isEnglish ? 'Reserved Header' : '保留头字段'} onChange={(event) => updateEditor({ v1ReservedHdr: event.target.checked })} />
                    <Checkbox checked={editor.v1UnknownMsg} label={isEnglish ? 'Unknown Message' : '未知消息'} onChange={(event) => updateEditor({ v1UnknownMsg: event.target.checked })} />
                  </div>
                </div>
                <div className="gtp-inspect-card">
                  <h4>GTPv2-C</h4>
                  <div className="gtp-toggle-line">
                    <Checkbox checked={editor.v2Stateful} label={isEnglish ? 'Stateful Inspection' : '状态化检查'} onChange={(event) => updateEditor({ v2Stateful: event.target.checked })} />
                    <SelectInput value={editor.v2Action} aria-label="GTPv2-C 校验动作" onChange={(event) => updateEditor({ v2Action: toValidity(event.target.value) })}>
                      <option value="alert">{isEnglish ? 'Alert' : '告警'}</option>
                      <option value="block">{isEnglish ? 'Block' : '阻止'}</option>
                    </SelectInput>
                  </div>
                  <div className="gtp-flag-grid">
                    <Checkbox checked={editor.v2ReservedIe} label={isEnglish ? 'Reserved IE' : '保留 IE'} onChange={(event) => updateEditor({ v2ReservedIe: event.target.checked })} />
                    <Checkbox checked={editor.v2LengthIe} label={isEnglish ? 'IE Length' : 'IE 长度'} onChange={(event) => updateEditor({ v2LengthIe: event.target.checked })} />
                    <Checkbox checked={editor.v2ReservedHdr} label={isEnglish ? 'Reserved Header' : '保留头字段'} onChange={(event) => updateEditor({ v2ReservedHdr: event.target.checked })} />
                    <Checkbox checked={editor.v2UnknownMsg} label={isEnglish ? 'Unknown Message' : '未知消息'} onChange={(event) => updateEditor({ v2UnknownMsg: event.target.checked })} />
                  </div>
                </div>
                <div className="gtp-inspect-card is-wide">
                  <h4>GTP-U</h4>
                  <div className="gtp-toggle-line">
                    <SelectInput value={editor.uAction} aria-label="GTP-U 校验动作" onChange={(event) => updateEditor({ uAction: toValidity(event.target.value) })}>
                      <option value="alert">{isEnglish ? 'Validity Alert' : '校验告警'}</option>
                      <option value="block">{isEnglish ? 'Validity Block' : '校验阻止'}</option>
                    </SelectInput>
                    <SelectInput value={editor.gtpInGtp} aria-label="GTP-in-GTP 动作" onChange={(event) => updateEditor({ gtpInGtp: event.target.value as CheckAction })}>
                      <option value="allow">{isEnglish ? 'GTP-in-GTP Allow' : 'GTP-in-GTP 允许'}</option>
                      <option value="alert">{isEnglish ? 'GTP-in-GTP Alert' : 'GTP-in-GTP 告警'}</option>
                      <option value="block">{isEnglish ? 'GTP-in-GTP Block' : 'GTP-in-GTP 阻止'}</option>
                    </SelectInput>
                    <SelectInput value={editor.userIpSpoofing} aria-label="用户 IP 欺骗动作" onChange={(event) => updateEditor({ userIpSpoofing: event.target.value as CheckAction })}>
                      <option value="allow">{isEnglish ? 'User IP Spoofing Allow' : '用户 IP 欺骗允许'}</option>
                      <option value="alert">{isEnglish ? 'User IP Spoofing Alert' : '用户 IP 欺骗告警'}</option>
                      <option value="block">{isEnglish ? 'User IP Spoofing Block' : '用户 IP 欺骗阻止'}</option>
                    </SelectInput>
                  </div>
                  <div className="gtp-flag-grid">
                    <Checkbox checked={editor.uReservedIe} label={isEnglish ? 'Reserved IE' : '保留 IE'} onChange={(event) => updateEditor({ uReservedIe: event.target.checked })} />
                    <Checkbox checked={editor.uOrderIe} label={isEnglish ? 'IE Order' : 'IE 顺序'} onChange={(event) => updateEditor({ uOrderIe: event.target.checked })} />
                    <Checkbox checked={editor.uLengthIe} label={isEnglish ? 'IE Length' : 'IE 长度'} onChange={(event) => updateEditor({ uLengthIe: event.target.checked })} />
                    <Checkbox checked={editor.uReservedHdr} label={isEnglish ? 'Reserved Header' : '保留头字段'} onChange={(event) => updateEditor({ uReservedHdr: event.target.checked })} />
                    <Checkbox checked={editor.uUnknownMsg} label={isEnglish ? 'Unknown Message' : '未知消息'} onChange={(event) => updateEditor({ uUnknownMsg: event.target.checked })} />
                    <Checkbox checked={editor.uContentInspection} label={isEnglish ? 'GTP-U Content Inspection' : 'GTP-U 内容检查'} onChange={(event) => updateEditor({ uContentInspection: event.target.checked })} />
                    <Checkbox checked={editor.uLogStart} label={isEnglish ? 'Log at Session Start' : '会话开始时记录'} onChange={(event) => updateEditor({ uLogStart: event.target.checked })} />
                    <Checkbox checked={editor.uLogEnd} label={isEnglish ? 'Log at Session End' : '会话结束时记录'} onChange={(event) => updateEditor({ uLogEnd: event.target.checked })} />
                  </div>
                </div>
                <div className="gtp-inspect-card">
                  <h4>5G-C</h4>
                  <Checkbox checked={editor.fiveGHttp2} label={isEnglish ? 'HTTP/2 Inspection' : 'HTTP/2 检查'} onChange={(event) => updateEditor({ fiveGHttp2: event.target.checked })} />
                </div>
                <div className="gtp-inspect-card">
                  <h4>PFCP</h4>
                  <div className="gtp-toggle-line">
                    <Checkbox checked={editor.pfcpStateful} label={isEnglish ? 'Stateful Inspection' : '状态化检查'} onChange={(event) => updateEditor({ pfcpStateful: event.target.checked })} />
                  </div>
                  <div className="gtp-pfcp-checks">
                    <SelectInput value={editor.pfcpAssoc} aria-label="PFCP 关联消息检查" onChange={(event) => updateEditor({ pfcpAssoc: event.target.value as CheckAction })}>
                      <option value="allow">{isEnglish ? 'Association: Allow' : '关联消息：允许'}</option>
                      <option value="alert">{isEnglish ? 'Association: Alert' : '关联消息：告警'}</option>
                      <option value="block">{isEnglish ? 'Association: Block' : '关联消息：阻止'}</option>
                    </SelectInput>
                    <SelectInput value={editor.pfcpSession} aria-label="PFCP 会话消息检查" onChange={(event) => updateEditor({ pfcpSession: event.target.value as CheckAction })}>
                      <option value="allow">{isEnglish ? 'Session: Allow' : '会话消息：允许'}</option>
                      <option value="alert">{isEnglish ? 'Session: Alert' : '会话消息：告警'}</option>
                      <option value="block">{isEnglish ? 'Session: Block' : '会话消息：阻止'}</option>
                    </SelectInput>
                    <SelectInput value={editor.pfcpSeq} aria-label="PFCP 序列号检查" onChange={(event) => updateEditor({ pfcpSeq: event.target.value as CheckAction })}>
                      <option value="allow">{isEnglish ? 'Sequence: Allow' : '序列号：允许'}</option>
                      <option value="alert">{isEnglish ? 'Sequence: Alert' : '序列号：告警'}</option>
                      <option value="block">{isEnglish ? 'Sequence: Block' : '序列号：阻止'}</option>
                    </SelectInput>
                  </div>
                  <div className="gtp-flag-grid">
                    <Checkbox checked={editor.pfcpLogAssocStart} label={isEnglish ? 'Log Association Start' : '关联开始日志'} onChange={(event) => updateEditor({ pfcpLogAssocStart: event.target.checked })} />
                    <Checkbox checked={editor.pfcpLogAssocEnd} label={isEnglish ? 'Log Association End' : '关联结束日志'} onChange={(event) => updateEditor({ pfcpLogAssocEnd: event.target.checked })} />
                    <Checkbox checked={editor.pfcpLogSessionStart} label={isEnglish ? 'Log Session Start' : '会话开始日志'} onChange={(event) => updateEditor({ pfcpLogSessionStart: event.target.checked })} />
                    <Checkbox checked={editor.pfcpLogSessionEnd} label={isEnglish ? 'Log Session End' : '会话结束日志'} onChange={(event) => updateEditor({ pfcpLogSessionEnd: event.target.checked })} />
                  </div>
                </div>
              </div>
            </section>

            <section className="gtp-section">
              <div className="gtp-section-head">
                <div>
                  <h3>{isEnglish ? 'Subscriber Filtering' : '用户过滤'}</h3>
                  <p>{isEnglish ? 'Filter IMSI prefixes and APN names, and choose per-RAT actions (allow, alert or block).' : '按 IMSI 前缀与 APN 名称过滤，并为各接入技术 RAT 选择允许/告警/阻止。'}</p>
                </div>
              </div>
              <div className="gtp-filter-head">
                <h4>{isEnglish ? 'IMSI Prefix Rules' : 'IMSI 前缀规则'}</h4>
                <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={() => addFilterRule('imsi')}>{isEnglish ? 'Add IMSI Rule' : '添加 IMSI 规则'}</Button>
              </div>
              {editor.imsiRules.length === 0 ? <div className="gtp-empty-note">{isEnglish ? 'No IMSI prefix rules.' : '尚未添加 IMSI 前缀规则。'}</div> : (
                <div className="gtp-rule-wrap">
                  <table className="gtp-rule-table is-imsi">
                    <thead><tr><th>{isEnglish ? 'IMSI Prefix' : 'IMSI 前缀'}</th><th>{isEnglish ? 'Description' : '描述'}</th><th>{isEnglish ? 'Action' : '动作'}</th><th /></tr></thead>
                    <tbody>
                      {editor.imsiRules.map((rule, index) => (
                        <tr key={rule.key}>
                          <td><TextInput value={rule.name} placeholder="46000*" aria-label={isEnglish ? `IMSI prefix ${index + 1}` : `IMSI 前缀 ${index + 1}`} onChange={(event) => updateFilterRule('imsi', rule.key, { name: event.target.value })} /></td>
                          <td><TextInput value={rule.description} maxLength={36} aria-label={isEnglish ? `IMSI description ${index + 1}` : `IMSI 描述 ${index + 1}`} onChange={(event) => updateFilterRule('imsi', rule.key, { description: event.target.value })} /></td>
                          <td>
                            <SelectInput value={rule.action} aria-label={isEnglish ? `IMSI action ${index + 1}` : `IMSI 动作 ${index + 1}`} onChange={(event) => updateFilterRule('imsi', rule.key, { action: event.target.value as CheckAction })}>
                              {(['allow', 'alert', 'block'] as CheckAction[]).map((value) => <option key={value} value={value}>{actionLabel(value)}</option>)}
                            </SelectInput>
                          </td>
                          <td><IconButton label={isEnglish ? 'Remove IMSI rule' : '移除 IMSI 规则'} tone="danger" onClick={() => removeFilterRule('imsi', rule.key)}><Trash2 size={14} /></IconButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="gtp-filter-head">
                <h4>{isEnglish ? 'APN Rules' : 'APN 规则'}</h4>
                <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={() => addFilterRule('apn')}>{isEnglish ? 'Add APN Rule' : '添加 APN 规则'}</Button>
              </div>
              {editor.apnRules.length === 0 ? <div className="gtp-empty-note">{isEnglish ? 'No APN rules.' : '尚未添加 APN 规则。'}</div> : (
                <div className="gtp-rule-wrap">
                  <table className="gtp-rule-table">
                    <thead><tr><th>{isEnglish ? 'APN Name' : 'APN 名称'}</th><th>{isEnglish ? 'Description' : '描述'}</th><th>{isEnglish ? 'Action' : '动作'}</th><th /></tr></thead>
                    <tbody>
                      {editor.apnRules.map((rule, index) => (
                        <tr key={rule.key}>
                          <td><TextInput value={rule.name} placeholder="internet" aria-label={isEnglish ? `APN name ${index + 1}` : `APN 名称 ${index + 1}`} onChange={(event) => updateFilterRule('apn', rule.key, { name: event.target.value })} /></td>
                          <td><TextInput value={rule.description} aria-label={isEnglish ? `APN description ${index + 1}` : `APN 描述 ${index + 1}`} onChange={(event) => updateFilterRule('apn', rule.key, { description: event.target.value })} /></td>
                          <td>
                            <SelectInput value={rule.action} aria-label={isEnglish ? `APN action ${index + 1}` : `APN 动作 ${index + 1}`} onChange={(event) => updateFilterRule('apn', rule.key, { action: event.target.value as CheckAction })}>
                              {(['allow', 'alert', 'block'] as CheckAction[]).map((value) => <option key={value} value={value}>{actionLabel(value)}</option>)}
                            </SelectInput>
                          </td>
                          <td><IconButton label={isEnglish ? 'Remove APN rule' : '移除 APN 规则'} tone="danger" onClick={() => removeFilterRule('apn', rule.key)}><Trash2 size={14} /></IconButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="gtp-rat-title">{isEnglish ? 'RAT Type Actions' : 'RAT 接入类型动作'}</div>
              <div className="gtp-rat-grid">
                {RAT_OPTIONS.map((item) => (
                  <Field key={item.key} label={isEnglish ? item.labelEn : item.label}>
                    <SelectInput value={editor.rat[item.key] ?? 'allow'} aria-label={`RAT ${item.key}`} onChange={(event) => updateEditor({ rat: { ...editor.rat, [item.key]: event.target.value as CheckAction } })}>
                      {(['allow', 'alert', 'block'] as CheckAction[]).map((value) => <option key={value} value={value}>{actionLabel(value)}</option>)}
                    </SelectInput>
                  </Field>
                ))}
              </div>
            </section>

            <section className="gtp-section">
              <div className="gtp-section-head">
                <div>
                  <h3>{isEnglish ? 'UEIP Correlation & Tunnel Limits' : 'UEIP 关联与隧道限制'}</h3>
                  <p>{isEnglish ? 'UEIP correlation is mutually exclusive with PFCP stateful inspection; set tunnel thresholds and log frequency separately.' : 'UEIP 关联与 GTPv1-C/GTPv2-C/5G-C/PFCP 检查互斥；隧道上限与日志频率分别设置。'}</p>
                </div>
              </div>
              <div className="gtp-corr-row">
                <Checkbox checked={editor.corrEnabled} label={isEnglish ? 'Enable UEIP Correlation' : '启用 UEIP 关联'} onChange={(event) => updateEditor({ corrEnabled: event.target.checked })} />
                <SelectInput value={editor.corrMode} disabled={!editor.corrEnabled} aria-label={isEnglish ? 'UEIP correlation mode' : 'UEIP 关联模式'} onChange={(event) => updateEditor({ corrMode: event.target.value as 'loose' | 'strict' })}>
                  <option value="loose">{isEnglish ? 'Loose' : '宽松'}</option>
                  <option value="strict">{isEnglish ? 'Strict' : '严格'}</option>
                </SelectInput>
                <SelectInput value={editor.corrSource} disabled={!editor.corrEnabled} aria-label={isEnglish ? 'UEIP correlation source' : 'UEIP 关联来源'} onChange={(event) => updateEditor({ corrSource: event.target.value as 'pfcp' | 'radius' })}>
                  <option value="pfcp">PFCP</option>
                  <option value="radius">RADIUS</option>
                </SelectInput>
                <Checkbox checked={editor.corrLogStart} disabled={!editor.corrEnabled} label={isEnglish ? 'Log UEIP Start' : 'UEIP 开始日志'} onChange={(event) => updateEditor({ corrLogStart: event.target.checked })} />
                <Checkbox checked={editor.corrLogEnd} disabled={!editor.corrEnabled} label={isEnglish ? 'Log UEIP End' : 'UEIP 结束日志'} onChange={(event) => updateEditor({ corrLogEnd: event.target.checked })} />
                <Checkbox checked={editor.upGtpu} disabled={!editor.corrEnabled} label={isEnglish ? 'UP-GTPU Correlation' : 'UP-GTPU 关联'} onChange={(event) => updateEditor({ upGtpu: event.target.checked })} />
              </div>
              {(editor.v1Stateful || editor.v2Stateful || editor.pfcpStateful || editor.fiveGHttp2) && editor.corrEnabled ? <Notice tone="warning">{isEnglish ? 'GTPv1-C/GTPv2-C/5G-C/PFCP inspection and UEIP correlation cannot be enabled together; saving will be blocked.' : 'GTPv1-C/GTPv2-C/5G-C/PFCP 检查与 UEIP 关联不能同时启用，保存时会被拦截。'}</Notice> : null}
              <div className="gtp-tunnel-grid">
                <Field label={isEnglish ? 'Max Tunnel Limit' : '最大隧道数'} hint={isEnglish ? '0–100000000; 0 means no limit.' : '0–100000000；0 表示不限制。'}>
                  <TextInput value={editor.tunnelMax} inputMode="numeric" aria-label={isEnglish ? 'Max tunnel limit' : '最大隧道数'} onChange={(event) => updateEditor({ tunnelMax: event.target.value.replace(/[^\d]/g, '') })} />
                </Field>
                <Field label={isEnglish ? 'Alert Tunnel Limit' : '告警隧道数'} hint={isEnglish ? '0–100000000.' : '0–100000000。'}>
                  <TextInput value={editor.tunnelAlert} inputMode="numeric" aria-label={isEnglish ? 'Alert tunnel limit' : '告警隧道数'} onChange={(event) => updateEditor({ tunnelAlert: event.target.value.replace(/[^\d]/g, '') })} />
                </Field>
                <Field label={isEnglish ? 'Log Frequency' : '日志频率'} hint={isEnglish ? '1–10000000; default 100.' : '1–10000000，默认 100。'}>
                  <TextInput value={editor.tunnelLogFreq} inputMode="numeric" aria-label={isEnglish ? 'Tunnel log frequency' : '日志频率'} onChange={(event) => updateEditor({ tunnelLogFreq: event.target.value.replace(/[^\d]/g, '') })} />
                </Field>
              </div>
              <div className="gtp-log-toggles">
                <Checkbox checked={editor.userLocation} label={isEnglish ? 'Log User Location' : '记录用户位置'} onChange={(event) => updateEditor({ userLocation: event.target.checked })} />
                <Checkbox checked={editor.packetCapture} label={isEnglish ? 'Packet Capture' : '数据包捕获'} onChange={(event) => updateEditor({ packetCapture: event.target.checked })} />
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="gtp-editor-note">
              {isEnglish ? 'Allowed-message logging lists, overbilling and other advanced fields on existing profiles are preserved when editing.' : '编辑已有配置文件时，允许消息日志列表、计费（overbilling）等未展示高级字段会原样保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
