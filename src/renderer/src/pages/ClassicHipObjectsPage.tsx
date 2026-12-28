import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { CwDialog, CwFormRow } from './classic/CwKit'
import {
  OBJECT_MISC_DEVICE_NAME,
  entryChild,
  entryText,
  type ObjectMiscColumn,
  type ObjectMiscColumnGroup
} from './ClassicDevicesPage'
import {
  ObjectMiscDetailPage,
  ensureChildNode,
  removeChildNode,
  setChildText,
  type ObjectMiscDetailEditorContext
} from './ClassicSpywarePage'
import { ConfigSchemaPage } from './ConfigSchemaPage'
import './ClassicObjectsMisc.css'

const SECTION_LABELS: Array<[string, string, string]> = [
  ['host-info', 'Host Info', '主机信息'],
  ['mobile-device', 'Mobile Device', '移动设备'],
  ['patch-management', 'Patch Management', '补丁管理'],
  ['firewall', 'Firewall', '防火墙'],
  ['anti-malware', 'Anti-Malware', '反恶意软件'],
  ['disk-backup', 'Disk Backup', '磁盘备份'],
  ['disk-encryption', 'Disk Encryption', '磁盘加密'],
  ['data-loss-prevention', 'Data Loss Prevention', '数据丢失防护'],
  ['certificate', 'Certificate', '证书'],
  ['custom-checks', 'Custom Checks', '自定义检查']
]

type HipTabKey =
  | 'general'
  | 'mobile-device'
  | 'patch-management'
  | 'firewall'
  | 'anti-malware'
  | 'disk-backup'
  | 'disk-encryption'
  | 'data-loss-prevention'
  | 'certificate'
  | 'custom-checks'

const HIP_TABS: Array<{ key: HipTabKey; en: string; zh: string; sections: string[] }> = [
  { key: 'general', en: 'General', zh: '常规', sections: [] },
  { key: 'mobile-device', en: 'Mobile Device', zh: '移动设备', sections: ['network-info', 'mobile-device'] },
  { key: 'patch-management', en: 'Patch Management', zh: '补丁管理', sections: ['patch-management'] },
  { key: 'firewall', en: 'Firewall', zh: '防火墙', sections: ['firewall'] },
  { key: 'anti-malware', en: 'Anti-Malware', zh: '反恶意软件', sections: ['anti-malware'] },
  { key: 'disk-backup', en: 'Disk Backup', zh: '磁盘备份', sections: ['disk-backup'] },
  { key: 'disk-encryption', en: 'Disk Encryption', zh: '磁盘加密', sections: ['disk-encryption'] },
  { key: 'data-loss-prevention', en: 'Data Loss Prevention', zh: '数据丢失防护', sections: ['data-loss-prevention'] },
  { key: 'certificate', en: 'Certificate', zh: '证书', sections: ['certificate'] },
  { key: 'custom-checks', en: 'Custom Checks', zh: '自定义检查', sections: ['custom-checks'] }
]

function configuredCategories(entry: XmlElement, isEnglish: boolean): string {
  const labels = SECTION_LABELS.filter(([tag]) => Boolean(entryChild(entry, tag))).map(([, en, zh]) => isEnglish ? en : zh)
  return labels.length > 0 ? labels.join(', ') : '—'
}

function collectVendors(entry: XmlElement): string[] {
  const found = new Set<string>()
  const walk = (node: XmlElement): void => {
    if (node.tag === 'vendor') {
      for (const member of node.children.filter((child) => child.tag === 'member')) {
        const value = member.text?.trim()
        if (value) found.add(value)
      }
    }
    for (const child of node.children) walk(child)
  }
  walk(entry)
  return [...found]
}

const COLUMNS: ObjectMiscColumn[] = [
  { key: 'name', label: 'NAME', labelZh: '名称', width: 170, value: (row) => row.name },
  { key: 'location', label: 'LOCATION', labelZh: '位置', width: 110, value: (row) => row.location },
  { key: 'category', label: 'CATEGORY', labelZh: '类别', width: 280, value: (row, en) => configuredCategories(row.entry, en) },
  { key: 'criteria', label: 'CRITERIA', labelZh: '条件', width: 120, value: (row) => String(['host-info', 'network-info', 'mobile-device', 'patch-management', 'firewall', 'anti-malware', 'disk-backup', 'disk-encryption', 'data-loss-prevention', 'certificate', 'custom-checks'].filter((tag) => Boolean(entryChild(row.entry, tag))).length) },
  { key: 'vendor', label: 'VENDOR', labelZh: '供应商', width: 160, value: (row) => collectVendors(row.entry).join(', ') || '—' },
  { key: 'description', label: 'DESCRIPTION', labelZh: '描述', width: 260, value: (row) => entryText(row.entry, 'description') || '—' }
]

type ChoiceMode = '' | 'contains' | 'is' | 'is-not'
type ChoiceValue = { mode: ChoiceMode; value: string }

function readChoice(entry: XmlElement, criterion: string): ChoiceValue {
  const choice = entryChild(entry, 'host-info', 'criteria', criterion, 'choice')
  if (!choice) return { mode: '', value: '' }
  const modeNode = choice.children.find((child) => child.tag === 'contains' || child.tag === 'is' || child.tag === 'is-not')
  if (!modeNode) return { mode: '', value: '' }
  return { mode: modeNode.tag as ChoiceMode, value: modeNode.text?.trim() ?? '' }
}

function readOs(entry: XmlElement): { vendor: string; value: string } {
  const choice = entryChild(entry, 'host-info', 'criteria', 'os', 'choice', 'contains', 'choice')
  const vendor = choice?.children[0]
  return { vendor: vendor?.tag ?? '', value: vendor?.text?.trim() ?? '' }
}

function writeChoice(criteria: XmlElement, criterion: string, choice: ChoiceValue): void {
  removeChildNode(criteria, criterion)
  if (!choice.mode || !choice.value.trim()) return
  const node = emptyElement(criterion)
  const choiceNode = emptyElement('choice')
  const valueNode = emptyElement(choice.mode)
  valueNode.text = choice.value.trim()
  choiceNode.children.push(valueNode)
  node.children.push(choiceNode)
  criteria.children.push(node)
}

function writeOs(criteria: XmlElement, os: { vendor: string; value: string }): void {
  removeChildNode(criteria, 'os')
  if (!os.vendor) return
  const node = emptyElement('os')
  const choice = emptyElement('choice')
  const contains = emptyElement('contains')
  const vendorChoice = emptyElement('choice')
  const vendor = emptyElement(os.vendor)
  vendor.text = os.value.trim()
  vendorChoice.children.push(vendor)
  contains.children.push(vendorChoice)
  choice.children.push(contains)
  node.children.push(choice)
  criteria.children.push(node)
}

function HipObjectDialog({ mode, row, rows, isEnglish, baseXPath, steps, onClose, onSaved }: ObjectMiscDetailEditorContext): JSX.Element {
  const { notify } = useApp()
  const original = useMemo(() => row?.entry ?? emptyElement('entry', { name: '' }), [row])
  const initialHostInfo = Boolean(entryChild(original, 'host-info'))
  const [tab, setTab] = useState<HipTabKey>('general')
  const [name, setName] = useState(row?.name ?? '')
  const [description, setDescription] = useState(entryText(original, 'description'))
  const [hostInfo, setHostInfo] = useState(initialHostInfo)
  const [managed, setManaged] = useState(entryText(original, 'host-info', 'criteria', 'managed'))
  const [domain, setDomain] = useState<ChoiceValue>(() => readChoice(original, 'domain'))
  const [clientVersion, setClientVersion] = useState<ChoiceValue>(() => readChoice(original, 'client-version'))
  const [hostName, setHostName] = useState<ChoiceValue>(() => readChoice(original, 'host-name'))
  const [hostId, setHostId] = useState<ChoiceValue>(() => readChoice(original, 'host-id'))
  const [serialNumber, setSerialNumber] = useState<ChoiceValue>(() => readChoice(original, 'serial-number'))
  const [os, setOs] = useState(() => readOs(original))
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')

  const save = async (): Promise<void> => {
    if (saving) return
    const cleanName = name.trim()
    setError('')
    if (!cleanName) {
      setError(isEnglish ? 'Name is required.' : '请输入名称。')
      return
    }
    if (mode === 'add' && rows.some((item) => item.name === cleanName)) {
      setError(isEnglish ? 'A HIP object with this name already exists.' : '已存在同名 HIP 对象。')
      return
    }
    setSaving(true)
    try {
      const updated = row ? cloneElement(row.entry) : emptyElement('entry')
      updated.attributes.name = cleanName
      setChildText(updated, 'description', description)
      if (!hostInfo) {
        removeChildNode(updated, 'host-info')
      } else {
        const hostInfoNode = ensureChildNode(updated, 'host-info')
        const criteria = ensureChildNode(hostInfoNode, 'criteria')
        setChildText(criteria, 'managed', managed)
        writeChoice(criteria, 'domain', domain)
        writeChoice(criteria, 'client-version', clientVersion)
        writeChoice(criteria, 'host-name', hostName)
        writeChoice(criteria, 'host-id', hostId)
        writeChoice(criteria, 'serial-number', serialNumber)
        writeOs(criteria, os)
      }
      if (mode === 'add') {
        await unwrap(window.pa.executeRawApi({ action: 'set', xpath: baseXPath, element: serializeElement(updated) }))
      } else {
        await unwrap(window.pa.executeRawApi({
          action: 'edit',
          xpath: `${baseXPath}/entry[@name='${cleanName.replace(/'/g, '&apos;')}']`,
          element: serializeElement(updated)
        }))
      }
      notify(isEnglish ? 'HIP object saved.' : 'HIP 对象已保存。', 'success')
      setDirty(false)
      onSaved()
    } catch (saveError) {
      setError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const choiceRow = (label: string, value: ChoiceValue, setValue: (value: ChoiceValue) => void, idPrefix: string): JSX.Element => (
    <div className="cwui-hip-criterion-row">
      <span className="cwui-hip-criterion-label">{label}</span>
      <select
        className="cwui-select cwui-hip-criterion-mode"
        value={value.mode}
        disabled={!hostInfo}
        onChange={(event) => { setValue({ mode: event.target.value as ChoiceMode, value: value.value }); setDirty(true) }}
      >
        <option value="">{isEnglish ? 'None' : '无'}</option>
        <option value="contains">{isEnglish ? 'Contains' : '包含'}</option>
        <option value="is">{isEnglish ? 'Is' : '等于'}</option>
        <option value="is-not">{isEnglish ? 'Is Not' : '不等于'}</option>
      </select>
      <input
        id={`cw-hip-${idPrefix}-value`}
        className="cwui-input cwui-hip-criterion-value"
        value={value.value}
        maxLength={255}
        spellCheck={false}
        disabled={!hostInfo || !value.mode}
        onChange={(event) => { setValue({ mode: value.mode, value: event.target.value }); setDirty(true) }}
      />
    </div>
  )

  const sectionContent = row && HIP_TABS.find((item) => item.key === tab)?.sections.map((section) => (
    <ConfigSchemaPage
      key={`${tab}:${section}`}
      initialSteps={[...steps, { key: 'entry', name: row.name }, { key: section }]}
      rootLabel={section}
      embedded
      hideRootTitle
      onSaved={() => { setDirty(false); onSaved() }}
      onDirtyChange={setDirty}
    />
  ))

  return (
    <CwDialog
      title={isEnglish ? 'HIP Object' : 'HIP 对象'}
      isEnglish={isEnglish}
      width={860}
      onCancel={onClose}
      onConfirm={() => undefined}
      className="cwui-hip-dialog"
      footer={(
        <>
          {tab === 'general' ? (
            <button type="button" className="cwui-btn cwui-btn-primary" disabled={saving} onClick={() => void save()}>{isEnglish ? 'OK' : '确定'}</button>
          ) : null}
          <button type="button" className="cwui-btn" onClick={onClose}>{isEnglish ? 'Close' : '关闭'}</button>
        </>
      )}
    >
      <div className="cwui-vtabs cwui-hip-tabs">
        <div className="cwui-vtab-list" role="tablist" aria-label={isEnglish ? 'HIP object sections' : 'HIP 对象分区'}>
          {HIP_TABS.map((item) => {
            const blocked = tab !== 'general' && mode === 'add' || (dirty && item.key !== tab)
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                className={`cwui-vtab ${tab === item.key ? 'is-active' : ''}`}
                disabled={blocked}
                title={blocked ? (mode === 'add' && item.key !== 'general' ? (isEnglish ? 'Save the object first to edit additional criteria.' : '请先保存对象，再编辑其他匹配条件。') : (isEnglish ? 'Save or discard unsaved changes first.' : '请先保存或丢弃当前未保存的更改。')) : undefined}
                onClick={() => { if (!blocked) { setTab(item.key); setDirty(false) } }}
              >
                {isEnglish ? item.en : item.zh}
              </button>
            )
          })}
        </div>
        <div className="cwui-vtab-content">
          {tab === 'general' ? (
            <div className="cwui-hip-general">
              <fieldset className="cwui-fieldset">
                <legend>{isEnglish ? 'Configuration' : '配置'}</legend>
                <CwFormRow label={isEnglish ? 'Name' : '名称'}>
                  <input id="cw-hip-name" className={`cwui-input ${!name.trim() ? 'is-invalid' : ''}`} value={name} disabled={mode === 'edit'} maxLength={31} spellCheck={false} onChange={(event) => { setName(event.target.value); setDirty(true) }} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Description' : '描述'}>
                  <input id="cw-hip-description" className="cwui-input" value={description} maxLength={255} spellCheck={false} onChange={(event) => { setDescription(event.target.value); setDirty(true) }} />
                </CwFormRow>
              </fieldset>
              <fieldset className="cwui-fieldset">
                <legend>
                  <label className="cwui-check cwui-hip-host-toggle">
                    <input type="checkbox" checked={hostInfo} onChange={(event) => { setHostInfo(event.target.checked); setDirty(true) }} />
                    <span>{isEnglish ? 'Host Info' : '主机信息'}</span>
                  </label>
                </legend>
                {hostInfo ? (
                  <div className="cwui-hip-criteria">
                    <div className="cwui-hip-criterion-row">
                      <span className="cwui-hip-criterion-label">{isEnglish ? 'Managed' : '受管设备'}</span>
                      <select className="cwui-select cwui-hip-criterion-mode" value={managed} onChange={(event) => { setManaged(event.target.value); setDirty(true) }}>
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
                        <option value="no">{isEnglish ? 'No' : '否'}</option>
                      </select>
                    </div>
                    {choiceRow(isEnglish ? 'Domain' : '域', domain, setDomain, 'domain')}
                    <div className="cwui-hip-criterion-row">
                      <span className="cwui-hip-criterion-label">OS</span>
                      <select
                        className="cwui-select cwui-hip-criterion-mode"
                        value={os.vendor}
                        onChange={(event) => { setOs({ vendor: event.target.value, value: event.target.value ? (os.value || 'All') : '' }); setDirty(true) }}
                      >
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {['Microsoft', 'Apple', 'Google', 'Linux', 'Other'].map((vendor) => <option key={vendor} value={vendor}>{vendor}</option>)}
                      </select>
                      <input
                        id="cw-hip-os-value"
                        className="cwui-input cwui-hip-criterion-value"
                        value={os.value}
                        maxLength={255}
                        spellCheck={false}
                        disabled={!os.vendor}
                        placeholder="All"
                        onChange={(event) => { setOs({ ...os, value: event.target.value }); setDirty(true) }}
                      />
                    </div>
                    {choiceRow(isEnglish ? 'Client Version' : '客户端版本', clientVersion, setClientVersion, 'client-version')}
                    {choiceRow(isEnglish ? 'Host Name' : '主机名', hostName, setHostName, 'host-name')}
                    {choiceRow('Host ID', hostId, setHostId, 'host-id')}
                    {choiceRow(isEnglish ? 'Serial Number' : '序列号', serialNumber, setSerialNumber, 'serial-number')}
                  </div>
                ) : null}
              </fieldset>
              <div className="cwui-object-misc-note">
                {isEnglish
                  ? 'Other match criteria are available in the remaining tabs when editing an existing HIP object. Network/Mobile settings are in the Mobile Device tab.'
                  : '其余匹配条件可在编辑已有 HIP 对象时通过其他页签编辑；网络/移动设备相关条件位于“移动设备”页签。'}
              </div>
              {error ? <div className="cwui-form-error">{error}</div> : null}
            </div>
          ) : mode === 'add' || !row ? (
            <div className="cwui-object-misc-note">
              {isEnglish ? 'Save the HIP object first, then reopen it to edit this section.' : '请先保存 HIP 对象，再重新打开以编辑此分区。'}
            </div>
          ) : (
            <div className="cwui-hip-schema-sections">
              {sectionContent}
            </div>
          )}
        </div>
      </div>
    </CwDialog>
  )
}

export function ClassicHipObjectsPage(): JSX.Element {
  const { session } = useApp()
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: OBJECT_MISC_DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'profiles' },
    { key: 'hip-objects' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${OBJECT_MISC_DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/hip-objects`
  const groups = useMemo<ObjectMiscColumnGroup[]>(() => [{ columns: COLUMNS }], [])
  const predefined = useMemo(() => [{ xpath: '/config/predefined/profiles/hip-objects', steps: [{ key: 'hip-objects' }] }], [])
  return (
    <ObjectMiscDetailPage
      pageId="objects/global-protect/hip-objects"
      title="HIP Object"
      titleZh="HIP 对象"
      baseXPath={baseXPath}
      steps={steps}
      predefined={predefined}
      groups={groups}
      actions={['add', 'delete', 'clone', 'export']}
      exportName="hip-objects"
      renderEditor={(context) => <HipObjectDialog {...context} />}
    />
  )
}
