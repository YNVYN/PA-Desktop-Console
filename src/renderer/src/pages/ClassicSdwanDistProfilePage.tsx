import type { JSX } from 'react'
import { useMemo } from 'react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import {
  ClassicObjectsMiscPage,
  OBJECT_MISC_DEVICE_NAME,
  SdwanTrafficDistributionDetail,
  entryText,
  type ObjectMiscColumn,
  type ObjectMiscColumnGroup
} from './ClassicDevicesPage'
import { CwBulkImportFallbackLayout } from './classic/CwBulkImportProvider'
import './ClassicObjectsMisc.css'

function links(entry: XmlElement): string {
  const container = entry.children.find((child) => child.tag === 'link-tags')
  const entries = (container?.children ?? []).filter((child) => child.tag === 'entry')
  return entries.length > 0
    ? entries.map((item) => `${item.attributes.name ?? ''} (${entryText(item, 'weight') || '0'})`).join(', ')
    : '—'
}

const COLUMNS: ObjectMiscColumn[] = [
  { key: 'name', label: 'NAME', labelZh: '名称', width: 220, value: (row) => row.name },
  { key: 'location', label: 'LOCATION', labelZh: '位置', width: 140, value: (row) => row.location },
  { key: 'distribution', label: 'TRAFFIC DISTRIBUTION', labelZh: '流量分发', width: 260, value: (row) => entryText(row.entry, 'traffic-distribution') || 'Best Available Path' },
  { key: 'linkTags', label: 'LINK TAGS', labelZh: '链路标签', width: 300, value: (row) => links(row.entry) }
]

export function ClassicSdwanDistProfilePage(): JSX.Element {
  const { session } = useApp()
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: OBJECT_MISC_DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'profiles' },
    { key: 'sdwan-traffic-distribution' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${OBJECT_MISC_DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/sdwan-traffic-distribution`
  const groups = useMemo<ObjectMiscColumnGroup[]>(() => [{ columns: COLUMNS }], [])
  return (
    <CwBulkImportFallbackLayout>
      <ClassicObjectsMiscPage
        pageId="objects/sdwan/sdwan-dist-profile"
        title="Traffic Distribution Profile"
        titleZh="流量分发配置文件"
        baseXPath={baseXPath}
        steps={steps}
        groups={groups}
        actions={[]}
        exportName="sdwan-traffic-distribution-profiles"
        detail={SdwanTrafficDistributionDetail}
      />
    </CwBulkImportFallbackLayout>
  )
}
