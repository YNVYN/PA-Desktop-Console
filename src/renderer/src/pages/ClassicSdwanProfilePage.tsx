import type { JSX } from 'react'
import { useMemo } from 'react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import {
  ClassicObjectsMiscPage,
  OBJECT_MISC_DEVICE_NAME,
  SdwanPathQualityDetail,
  entryText,
  type ObjectMiscColumn,
  type ObjectMiscColumnGroup
} from './ClassicDevicesPage'
import { CwBulkImportFallbackLayout } from './classic/CwBulkImportProvider'
import './ClassicObjectsMisc.css'

function metric(entry: XmlElement, name: 'jitter' | 'latency' | 'pkt-loss', unit: string): string {
  const threshold = entryText(entry, 'metric', name, 'threshold')
  const sensitivity = entryText(entry, 'metric', name, 'sensitivity')
  if (!threshold && !sensitivity) return '—'
  const parts: string[] = []
  if (sensitivity) parts.push(`Sensitivity: ${sensitivity}`)
  if (threshold) parts.push(`Threshold: ${threshold}${unit}`)
  return parts.join(', ') || '—'
}

const COLUMNS: ObjectMiscColumn[] = [
  { key: 'name', label: 'NAME', labelZh: '名称', width: 190, value: (row) => row.name },
  { key: 'location', label: 'LOCATION', labelZh: '位置', width: 120, value: (row) => row.location },
  { key: 'jitter', label: 'JITTER', labelZh: '抖动', width: 210, value: (row) => metric(row.entry, 'jitter', ' ms') },
  { key: 'latency', label: 'LATENCY', labelZh: '延迟', width: 220, value: (row) => metric(row.entry, 'latency', ' ms') },
  { key: 'packetLoss', label: 'PACKET LOSS', labelZh: '丢包', width: 190, value: (row) => metric(row.entry, 'pkt-loss', '%') }
]

export function ClassicSdwanProfilePage(): JSX.Element {
  const { session } = useApp()
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: OBJECT_MISC_DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'profiles' },
    { key: 'sdwan-path-quality' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${OBJECT_MISC_DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/sdwan-path-quality`
  const groups = useMemo<ObjectMiscColumnGroup[]>(() => [{ columns: COLUMNS }], [])
  const predefined = useMemo(() => [{ xpath: '/config/predefined/profiles/sdwan-path-quality', steps: [{ key: 'sdwan-path-quality' }] }], [])
  return (
    <CwBulkImportFallbackLayout>
      <ClassicObjectsMiscPage
        pageId="objects/sdwan/sdwan-profile"
        title="Path Quality Profile"
        titleZh="路径质量配置文件"
        baseXPath={baseXPath}
        steps={steps}
        predefined={predefined}
        groups={groups}
        actions={[]}
        exportName="sdwan-path-quality-profiles"
        detail={SdwanPathQualityDetail}
      />
    </CwBulkImportFallbackLayout>
  )
}
