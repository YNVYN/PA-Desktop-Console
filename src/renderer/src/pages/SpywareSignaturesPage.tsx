import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Bug,
  FileDown,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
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
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './SpywareSignaturesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const SEVERITY_OPTIONS = ['info', 'low', 'medium', 'high', 'critical']
const DIRECTION_OPTIONS = ['client-to-server', 'server-to-client', 'both']
const ACTION_OPTIONS = [
  'alert',
  'allow',
  'block',
  'drop',
  'reset-both',
  'reset-client',
  'reset-server',
  'block-ip'
]

export type ThreatKind = 'spyware' | 'vulnerability'

interface ThreatRow {
  key: string
  entry: XmlElement
  id: string
  name: string
  location: string
  severity: string
  direction: string
  action: string
  affected: string
  comment: string
}

/* -------------------------------------------------------------------------- */
/* XML helpers                                                                */
/* -------------------------------------------------------------------------- */

function childOf(entry: XmlElement, ...path: string[]): XmlElement | null {
  let current: XmlElement | null = entry
  for (const tag of path) {
    current = current?.children.find((child) => child.tag === tag) ?? null
    if (!current) return null
  }
  return current
}

function entryText(entry: XmlElement, ...path: string[]): string {
  return childOf(entry, ...path)?.text?.trim() ?? ''
}

function entryAction(entry: XmlElement, tag: string): string {
  const node = childOf(entry, tag)
  if (!node) return ''
  const direct = node.text?.trim()
  if (direct) return direct
  return node.children[0]?.tag ?? ''
}

function entryMembers(entry: XmlElement, tag: string): string[] {
  return (childOf(entry, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readAffected(entry: XmlElement): string {
  const client = entryText(entry, 'affected-host', 'client') === 'yes'
  const server = entryText(entry, 'affected-host', 'server') === 'yes'
  if (client && server) return 'both'
  if (server) return 'server'
  if (client) return 'client'
  return ''
}

function countSignatures(entry: XmlElement): number {
  const signature = childOf(entry, 'signature')
  if (!signature) return 0
  let count = 0
  for (const branch of ['standard', 'combination']) {
    const node = signature.children.find((child) => child.tag === branch)
    if (node) count += node.children.filter((child) => child.tag === 'entry').length
  }
  return count
}

function validThreatId(kind: ThreatKind, id: string): boolean {
  if (!/^\d+$/.test(id)) return false
  const value = Number(id)
  if (kind === 'spyware') {
    return (value >= 15000 && value <= 18000) || (value >= 6900001 && value <= 7000000)
  }
  return (value >= 41000 && value <= 45000) || (value >= 6800001 && value <= 6900000)
}

function entryXPath(base: string, name: string): string {
  return `${base}/entry[@name='${name.replace(/'/g, '&apos;')}']`
}

/**
 * Update a known leaf tag while keeping attributes and any unknown children.
 * An empty value removes the node only when nothing else is attached to it.
 */
function setLeafText(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  const existing = parent.children.find((child) => child.tag === tag)
  if (!trimmed) {
    if (!existing) return
    if (existing.children.length === 0 && Object.keys(existing.attributes).length === 0) {
      parent.children = parent.children.filter((child) => child !== existing)
    } else {
      existing.text = ''
    }
    return
  }
  if (existing) {
    existing.text = trimmed
    return
  }
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

function ensureChildNode(parent: XmlElement, tag: string): XmlElement {
  const existing = parent.children.find((child) => child.tag === tag)
  if (existing) return existing
  const node = emptyElement(tag)
  parent.children.push(node)
  return node
}

function setMemberList(parent: XmlElement, tag: string, values: string[]): void {
  const clean = values.map((value) => value.trim()).filter(Boolean)
  const existing = parent.children.find((child) => child.tag === tag)
  if (existing) {
    existing.children = existing.children.filter((child) => child.tag !== 'member')
    for (const value of clean) {
      const member = emptyElement('member')
      member.text = value
      existing.children.push(member)
    }
    if (
      existing.children.length === 0 &&
      !existing.text.trim() &&
      Object.keys(existing.attributes).length === 0
    ) {
      parent.children = parent.children.filter((child) => child !== existing)
    }
    return
  }
  if (clean.length === 0) return
  const node = emptyElement(tag)
  node.children = clean.map((value) => {
    const member = emptyElement('member')
    member.text = value
    return member
  })
  parent.children.push(node)
}

function setThreatAction(entry: XmlElement, value: string): void {
  const node = ensureChildNode(entry, 'default-action')
  if (value === 'block-ip') {
    node.text = ''
    if (!node.children.some((child) => child.tag === 'block-ip')) {
      node.children.push(emptyElement('block-ip'))
    }
    return
  }
  node.children = node.children.filter((child) => child.tag !== 'block-ip')
  node.text = value
}

function setAffectedHost(entry: XmlElement, affected: string): void {
  const host = ensureChildNode(entry, 'affected-host')
  setLeafText(host, 'client', affected === 'client' || affected === 'both' ? 'yes' : 'no')
  setLeafText(host, 'server', affected === 'server' || affected === 'both' ? 'yes' : 'no')
}

function splitReferences(value: string, separator: RegExp): string[] {
  return value
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean)
}

/* -------------------------------------------------------------------------- */
/* Display helpers                                                            */
/* -------------------------------------------------------------------------- */

function affectedLabel(value: string, isEnglish: boolean): string {
  if (value === 'both') return isEnglish ? 'Client and Server' : '客户端和服务器'
  if (value === 'client') return isEnglish ? 'Client' : '客户端'
  if (value === 'server') return isEnglish ? 'Server' : '服务器'
  return '—'
}

function withCurrent(current: string, options: readonly string[]): string[] {
  return [...new Set([...(current ? [current] : []), ...options])]
}

function toThreatRow(entry: XmlElement, location: string): ThreatRow {
  const id = entry.attributes.name ?? ''
  return {
    key: id,
    entry,
    id,
    name: entryText(entry, 'threatname') || id,
    location,
    severity: entryText(entry, 'severity'),
    direction: entryText(entry, 'direction'),
    action: entryAction(entry, 'default-action'),
    affected: readAffected(entry),
    comment: entryText(entry, 'comment')
  }
}

function defaultActionOf(row: ThreatRow, kind: ThreatKind): string {
  if (row.action) return row.action
  return kind === 'vulnerability' ? 'alert' : '—'
}

function threatCsvColumns(
  kind: ThreatKind,
  isEnglish: boolean
): Array<{ header: string; value: (row: ThreatRow) => string }> {
  const columns: Array<{ header: string; value: (row: ThreatRow) => string }> = [
    { header: isEnglish ? 'Name' : '名称', value: (row) => row.name },
    { header: isEnglish ? 'Threat ID' : '威胁 ID', value: (row) => row.id },
    { header: isEnglish ? 'Location' : '位置', value: (row) => row.location },
    { header: isEnglish ? 'Severity' : '严重性', value: (row) => row.severity || '—' },
    { header: isEnglish ? 'Direction' : '方向', value: (row) => row.direction || '—' },
    { header: isEnglish ? 'Default Action' : '默认操作', value: (row) => defaultActionOf(row, kind) }
  ]
  if (kind === 'vulnerability') {
    columns.push({
      header: isEnglish ? 'Affected System' : '受影响系统',
      value: (row) => affectedLabel(row.affected, isEnglish)
    })
  }
  columns.push({ header: isEnglish ? 'Comment' : '备注', value: (row) => row.comment || '—' })
  return columns
}

function downloadCsv(filename: string, header: string[], rows: string[][]): void {
  const quote = (value: string): string => `"${value.replace(/"/g, '""')}"`
  const lines = rows.map((row) => row.map((cell) => quote(String(cell))).join(','))
  const blob = new Blob([[header.map(quote).join(','), ...lines].join('\r\n')], {
    type: 'text/csv;charset=utf-8'
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

/* -------------------------------------------------------------------------- */
/* Signature editor                                                           */
/* -------------------------------------------------------------------------- */

interface ThreatSignatureDialogProps {
  kind: ThreatKind
  mode: 'add' | 'edit'
  row: ThreatRow | null
  allRows: ThreatRow[]
  baseXPath: string
  onClose: () => void
  onSaved: () => void
}

function ThreatSignatureDialog({
  kind,
  mode,
  row,
  allRows,
  baseXPath,
  onClose,
  onSaved
}: ThreatSignatureDialogProps): JSX.Element {
  const { language, offline, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const original = useMemo(() => row?.entry ?? emptyElement('entry'), [row])
  const [threatId, setThreatId] = useState(row?.id ?? '')
  const [name, setName] = useState(() => entryText(original, 'threatname'))
  const [comment, setComment] = useState(() => entryText(original, 'comment'))
  const [severity, setSeverity] = useState(() => entryText(original, 'severity'))
  const [direction, setDirection] = useState(() => entryText(original, 'direction'))
  const [defaultAction, setDefaultAction] = useState(
    () => entryAction(original, 'default-action') || 'alert'
  )
  const [affected, setAffected] = useState(() => {
    if (kind !== 'vulnerability') return 'client'
    return readAffected(original) || (mode === 'add' ? 'client' : '')
  })
  const [cve, setCve] = useState(() => entryMembers(original, 'cve').join('\n'))
  const [bugtraq, setBugtraq] = useState(() => entryMembers(original, 'bugtraq').join('\n'))
  const [vendor, setVendor] = useState(() => entryMembers(original, 'vendor').join('\n'))
  const [reference, setReference] = useState(() => entryMembers(original, 'reference').join('\n'))
  const [tab, setTab] = useState<'config' | 'signatures'>('config')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)

  const threatLabel =
    kind === 'spyware'
      ? isEnglish
        ? 'Custom Spyware Signature'
        : '自定义间谍软件签名'
      : isEnglish
        ? 'Custom Vulnerability Signature'
        : '自定义漏洞签名'
  const idHint =
    kind === 'spyware' ? '15000 - 18000 & 6900001 - 7000000' : '41000 - 45000 & 6800001 - 6900000'
  const signatureCount = countSignatures(original)
  const title =
    mode === 'add'
      ? isEnglish
        ? `Add ${threatLabel}`
        : `新建${threatLabel}`
      : isEnglish
        ? `Edit ${threatLabel}`
        : `编辑${threatLabel}`

  const markDirty = (): void => {
    setDirty(true)
    if (error) setError('')
  }

  const fail = (message: string): void => {
    setError(message)
    setTab('config')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this signature will be lost on close.'
          : '当前签名的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    onClose()
  }

  const save = async (): Promise<void> => {
    if (saving || offline) return
    const id = threatId.trim()
    const label = name.trim()
    setError('')
    if (!id) {
      fail(isEnglish ? 'Threat ID is required.' : '请输入威胁 ID。')
      return
    }
    if (mode === 'add' || id !== row?.id) {
      if (!validThreatId(kind, id)) {
        fail(isEnglish ? `Threat ID must be in ${idHint}.` : `威胁 ID 必须在 ${idHint} 范围内。`)
        return
      }
      if (allRows.some((item) => item.id === id)) {
        fail(
          isEnglish
            ? 'A signature with this Threat ID already exists.'
            : '已存在相同威胁 ID 的签名。'
        )
        return
      }
    }
    if (!label) {
      fail(isEnglish ? 'Name is required.' : '请输入名称。')
      return
    }
    if (label.length > 255) {
      fail(isEnglish ? 'Name must be 255 characters or fewer.' : '名称不能超过 255 个字符。')
      return
    }
    if (!severity) {
      fail(isEnglish ? 'Severity is required.' : '请选择严重性。')
      return
    }
    if (!direction) {
      fail(isEnglish ? 'Direction is required.' : '请选择方向。')
      return
    }
    if (kind === 'vulnerability' && !affected) {
      fail(isEnglish ? 'Affected System is required.' : '请选择受影响系统。')
      return
    }
    setSaving(true)
    try {
      const updated = row ? cloneElement(row.entry) : emptyElement('entry')
      updated.attributes.name = id
      setLeafText(updated, 'threatname', label)
      setLeafText(updated, 'comment', comment)
      setLeafText(updated, 'severity', severity)
      setLeafText(updated, 'direction', direction)
      if (kind === 'vulnerability') setAffectedHost(updated, affected)
      if (defaultAction !== (entryAction(original, 'default-action') || 'alert')) {
        setThreatAction(updated, defaultAction)
      }
      setMemberList(
        updated,
        'cve',
        splitReferences(cve, /[\n,]/)
      )
      setMemberList(
        updated,
        'bugtraq',
        splitReferences(bugtraq, /[\n,]/)
      )
      setMemberList(
        updated,
        'vendor',
        splitReferences(vendor, /[\n,]/)
      )
      setMemberList(
        updated,
        'reference',
        splitReferences(reference, /\n/)
      )
      if (mode === 'add') {
        await unwrap(
          window.pa.executeRawApi({
            action: 'set',
            xpath: baseXPath,
            element: serializeElement(updated)
          })
        )
      } else if (row) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'edit',
            xpath: entryXPath(baseXPath, row.id),
            element: serializeElement(updated)
          })
        )
      }
      notify(
        isEnglish
          ? `${threatLabel} saved (not yet committed).`
          : `${threatLabel}已保存（尚未提交）。`,
        'success'
      )
      onSaved()
    } catch (saveError) {
      fail(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const signatureNote =
    signatureCount > 0
      ? isEnglish
        ? `${signatureCount} signature ${signatureCount === 1 ? 'entry is' : 'entries are'} configured. Existing signature XML is preserved when saving; raw signature editing is not exposed here.`
        : `已配置 ${signatureCount} 条签名条目。保存时会保留现有签名 XML；此处暂不提供原始签名编辑。`
      : isEnglish
        ? 'No signatures are configured. Existing signature data is preserved when saving.'
        : '尚未配置签名。保存时会保留现有签名数据。'

  return (
    <Drawer
      open
      title={title}
      description={
        isEnglish
          ? 'Changes are written to the candidate configuration and take effect after commit.'
          : '保存后写入候选配置，提交后生效。'
      }
      width={860}
      onClose={() => void requestClose()}
      footer={
        <>
          <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
            {isEnglish ? 'Cancel' : '取消'}
          </Button>
          <Button
            variant="primary"
            loading={saving}
            disabled={saving || offline}
            onClick={() => void save()}
          >
            {isEnglish ? 'Save' : '保存'}
          </Button>
        </>
      }
    >
      <div className="threat-body">
        <div
          className="segmented"
          role="tablist"
          aria-label={isEnglish ? 'Signature editor sections' : '签名编辑分区'}
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'config'}
            className={tab === 'config' ? 'is-active' : ''}
            onClick={() => setTab('config')}
          >
            {isEnglish ? 'Configuration' : '配置'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'signatures'}
            className={tab === 'signatures' ? 'is-active' : ''}
            onClick={() => setTab('signatures')}
          >
            {isEnglish ? 'Signatures' : '签名'}
          </button>
        </div>

        {tab === 'config' ? (
          <>
            <section className="threat-section">
              <h3>{isEnglish ? 'General' : '常规'}</h3>
              <div className="threat-grid">
                <Field label={isEnglish ? 'Threat ID' : '威胁 ID'} required hint={idHint}>
                  <TextInput
                    id="threat-id"
                    value={threatId}
                    disabled={mode === 'edit'}
                    maxLength={20}
                    spellCheck={false}
                    autoComplete="off"
                    autoFocus={mode === 'add'}
                    onChange={(event) => {
                      setThreatId(event.target.value.replace(/\s/g, ''))
                      markDirty()
                    }}
                  />
                </Field>
                <Field label={isEnglish ? 'Name' : '名称'} required>
                  <TextInput
                    id="threat-name"
                    value={name}
                    maxLength={255}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => {
                      setName(event.target.value)
                      markDirty()
                    }}
                  />
                </Field>
                <Field label={isEnglish ? 'Comment' : '备注'} className="threat-span">
                  <TextInput
                    id="threat-comment"
                    value={comment}
                    maxLength={1023}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => {
                      setComment(event.target.value)
                      markDirty()
                    }}
                  />
                </Field>
              </div>
            </section>

            <section className="threat-section">
              <h3>{isEnglish ? 'Properties' : '属性'}</h3>
              <div className="threat-grid">
                <Field label={isEnglish ? 'Severity' : '严重性'} required>
                  <SelectInput
                    id="threat-severity"
                    value={severity}
                    onChange={(event) => {
                      setSeverity(event.target.value)
                      markDirty()
                    }}
                  >
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {withCurrent(severity, SEVERITY_OPTIONS).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Direction' : '方向'} required>
                  <SelectInput
                    id="threat-direction"
                    value={direction}
                    onChange={(event) => {
                      setDirection(event.target.value)
                      markDirty()
                    }}
                  >
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {withCurrent(direction, DIRECTION_OPTIONS).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Default Action' : '默认操作'}>
                  <SelectInput
                    id="threat-action"
                    value={defaultAction}
                    onChange={(event) => {
                      setDefaultAction(event.target.value)
                      markDirty()
                    }}
                  >
                    {withCurrent(defaultAction, ACTION_OPTIONS).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                {kind === 'vulnerability' ? (
                  <Field label={isEnglish ? 'Affected System' : '受影响系统'} required>
                    <SelectInput
                      id="threat-affected"
                      value={affected}
                      onChange={(event) => {
                        setAffected(event.target.value)
                        markDirty()
                      }}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      <option value="client">client</option>
                      <option value="server">server</option>
                      <option value="both">both</option>
                    </SelectInput>
                  </Field>
                ) : null}
              </div>
            </section>

            <section className="threat-section">
              <h3>{isEnglish ? 'References (one reference per line)' : '参考（每行一条）'}</h3>
              <div className="threat-grid">
                <Field label="CVE">
                  <Textarea
                    id="threat-cve"
                    rows={2}
                    value={cve}
                    spellCheck={false}
                    placeholder="CVE-1999-0001"
                    onChange={(event) => {
                      setCve(event.target.value)
                      markDirty()
                    }}
                  />
                </Field>
                <Field label="Bugtraq">
                  <Textarea
                    id="threat-bugtraq"
                    rows={2}
                    value={bugtraq}
                    spellCheck={false}
                    placeholder="bugtraq id"
                    onChange={(event) => {
                      setBugtraq(event.target.value)
                      markDirty()
                    }}
                  />
                </Field>
                <Field label={isEnglish ? 'Vendor' : '供应商'}>
                  <Textarea
                    id="threat-vendor"
                    rows={2}
                    value={vendor}
                    spellCheck={false}
                    placeholder="MS03-026"
                    onChange={(event) => {
                      setVendor(event.target.value)
                      markDirty()
                    }}
                  />
                </Field>
                <Field label={isEnglish ? 'Reference' : '参考'}>
                  <Textarea
                    id="threat-reference"
                    rows={2}
                    value={reference}
                    spellCheck={false}
                    placeholder="en.wikipedia.org/wiki/Virus"
                    onChange={(event) => {
                      setReference(event.target.value)
                      markDirty()
                    }}
                  />
                </Field>
              </div>
            </section>
          </>
        ) : (
          <section className="threat-section">
            <h3>{isEnglish ? 'Signatures' : '签名'}</h3>
            <p className="threat-note">{signatureNote}</p>
          </section>
        )}

        {error ? <Notice tone="danger">{error}</Notice> : null}
      </div>
    </Drawer>
  )
}

/* -------------------------------------------------------------------------- */
/* Shared list page for spyware and vulnerability signatures                  */
/* -------------------------------------------------------------------------- */

export function ThreatSignaturesPage({ kind }: { kind: ThreatKind }): JSX.Element {
  const { language, offline, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'threats' },
      { key: kind }
    ],
    [kind, vsysName]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/threats/${kind}`

  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<{ mode: 'add' | 'edit'; row: ThreatRow | null } | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback((): void => {
    setReloadKey((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement =>
              child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) {
          setEntries([])
        } else {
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

  const allRows = useMemo(
    () => entries.map((entry) => toThreatRow(entry, vsysName)),
    [entries, vsysName]
  )

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = allRows
      .slice()
      .sort((left, right) => left.id.localeCompare(right.id, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) =>
      [
        row.name,
        row.id,
        row.location,
        row.severity,
        row.direction,
        row.action,
        defaultActionOf(row, kind),
        affectedLabel(row.affected, true),
        affectedLabel(row.affected, false),
        row.comment
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [allRows, kind, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const openCreate = (): void => {
    if (offline) return
    setEditor({ mode: 'add', row: null })
  }

  const openEdit = (row: ThreatRow): void => {
    if (offline) return
    setEditor({ mode: 'edit', row })
  }

  const removeThreat = async (row: ThreatRow): Promise<void> => {
    if (offline || busy) return
    const ok = await confirm({
      title:
        kind === 'spyware'
          ? isEnglish
            ? 'Delete Spyware Signature'
            : '删除间谍软件签名'
          : isEnglish
            ? 'Delete Vulnerability Signature'
            : '删除漏洞签名',
      message: isEnglish
        ? `Delete signature “${row.name}” (${row.id})?`
        : `确定删除签名“${row.name}”（${row.id}）吗？`,
      details: [
        isEnglish
          ? 'Deletion is written to the candidate configuration and takes effect after commit.'
          : '删除会写入候选配置，提交后生效。',
        isEnglish
          ? 'Security profiles or policies referencing this signature may be affected.'
          : '引用此签名的安全配置文件或策略可能受到影响。'
      ],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    setBusy(true)
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: entryXPath(baseXPath, row.id)
        })
      )
      notify(
        isEnglish
          ? `Signature “${row.name}” deleted (not yet committed).`
          : `已删除签名“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(
        `${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`,
        'error'
      )
    } finally {
      setBusy(false)
    }
  }

  const exportCsv = (): void => {
    const columns = threatCsvColumns(kind, isEnglish)
    downloadCsv(
      kind === 'spyware' ? 'custom-spyware.csv' : 'custom-vulnerability.csv',
      columns.map((column) => column.header),
      rows.map((row) => columns.map((column) => column.value(row)))
    )
  }

  const title =
    kind === 'spyware'
      ? isEnglish
        ? 'Spyware Signatures'
        : '间谍软件签名'
      : isEnglish
        ? 'Vulnerability Signatures'
        : '漏洞签名'
  const newLabel =
    kind === 'spyware'
      ? isEnglish
        ? 'New Spyware Signature'
        : '新建间谍软件签名'
      : isEnglish
        ? 'New Vulnerability Signature'
        : '新建漏洞签名'

  return (
    <div className="page threat-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Custom Objects' : '对象 > 自定义对象'}
        title={title}
        description={
          isEnglish
            ? 'Create and manage custom threat signatures; existing signature XML is preserved on save.'
            : '创建和管理自定义威胁签名；保存时会保留现有签名 XML 数据。'
        }
        actions={
          <>
            <Button
              variant="secondary"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={reload}
              disabled={loading}
            >
              {isEnglish ? 'Refresh' : '刷新'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {newLabel}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? `Failed to load ${title}: ` : `${title}读取失败：`}
            {error}
          </span>
          <button type="button" className="text-link threat-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar threat-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish ? 'Search signatures...' : '搜索签名名称、ID、严重性、方向...'
            }
          />
          <div className="toolbar-meta threat-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${total} total` : `共 ${total} 条`}</span>
            )}
            <Button
              variant="secondary"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={
              query ? (
                <Search size={24} />
              ) : kind === 'spyware' ? (
                <ShieldAlert size={24} />
              ) : (
                <Bug size={24} />
              )
            }
            title={
              query
                ? isEnglish
                  ? 'No matching signatures'
                  : '没有匹配的签名'
                : isEnglish
                  ? 'No custom signatures yet'
                  : '还没有自定义签名'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a signature to classify and act on custom threat traffic.'
                  : '创建签名以识别自定义威胁流量并执行相应操作。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={offline || loading}
                >
                  {newLabel}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table
                className={`data-table threat-table${
                  kind === 'vulnerability' ? ' threat-table-vulnerability' : ''
                }`}
              >
                <colgroup>
                  <col style={{ width: 210 }} />
                  <col style={{ width: 110 }} />
                  <col style={{ width: 100 }} />
                  <col style={{ width: 100 }} />
                  <col style={{ width: 120 }} />
                  <col style={{ width: 120 }} />
                  {kind === 'vulnerability' ? <col style={{ width: 150 }} /> : null}
                  <col />
                  <col style={{ width: 132 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Threat ID' : '威胁 ID'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Severity' : '严重性'}</th>
                    <th>{isEnglish ? 'Direction' : '方向'}</th>
                    <th>{isEnglish ? 'Default Action' : '默认操作'}</th>
                    {kind === 'vulnerability' ? (
                      <th>{isEnglish ? 'Affected System' : '受影响系统'}</th>
                    ) : null}
                    <th>{isEnglish ? 'Comment' : '备注'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key}>
                      <td>
                        {offline ? (
                          <strong>{row.name}</strong>
                        ) : (
                          <button
                            type="button"
                            className="link-cell"
                            title={row.name}
                            onClick={() => openEdit(row)}
                          >
                            {row.name}
                          </button>
                        )}
                      </td>
                      <td>
                        <span className="threat-id">{row.id}</span>
                      </td>
                      <td>{row.location}</td>
                      <td>{row.severity || '—'}</td>
                      <td>{row.direction || '—'}</td>
                      <td>{defaultActionOf(row, kind)}</td>
                      {kind === 'vulnerability' ? (
                        <td>{affectedLabel(row.affected, isEnglish)}</td>
                      ) : null}
                      <td className="muted">{row.comment || '—'}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                            onClick={() => openEdit(row)}
                            disabled={offline || loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                            tone="danger"
                            onClick={() => void removeThreat(row)}
                            disabled={offline || loading || busy}
                          >
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      {editor ? (
        <ThreatSignatureDialog
          key={`${kind}:${editor.mode}:${editor.row?.id ?? 'new'}`}
          kind={kind}
          mode={editor.mode}
          row={editor.row}
          allRows={allRows}
          baseXPath={baseXPath}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null)
            reload()
          }}
        />
      ) : null}
    </div>
  )
}

export function SpywareSignaturesPage(): JSX.Element {
  return <ThreatSignaturesPage kind="spyware" />
}
