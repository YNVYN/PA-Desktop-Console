import type { JSX } from 'react'
import { useMemo } from 'react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import {
  ClassicObjectsMiscPage,
  OBJECT_MISC_DEVICE_NAME,
  entryChild,
  entryText,
  entryMembers,
  type ObjectMiscColumn,
  type ObjectMiscColumnGroup
} from './ClassicDevicesPage'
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
    <ClassicObjectsMiscPage
      pageId="objects/global-protect/hip-objects"
      title="HIP Object"
      titleZh="HIP 对象"
      baseXPath={baseXPath}
      steps={steps}
      predefined={predefined}
      groups={groups}
      actions={['add', 'delete', 'clone', 'export']}
      exportName="hip-objects"
    />
  )
}
