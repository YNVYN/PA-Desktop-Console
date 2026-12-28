import type { JSX } from 'react'
import { useMemo } from 'react'
import type { PathStep } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import {
  ClassicObjectsMiscPage,
  OBJECT_MISC_DEVICE_NAME,
  entryAction,
  entryText,
  type ObjectMiscColumn,
  type ObjectMiscColumnGroup
} from './ClassicDevicesPage'
import './ClassicObjectsMisc.css'

const COLUMNS: ObjectMiscColumn[] = [
  { key: 'name', label: 'NAME', labelZh: '名称', width: 220, value: (row) => entryText(row.entry, 'threatname') || row.name },
  { key: 'threatId', label: 'THREAT ID', labelZh: '威胁 ID', width: 120, value: (row) => row.name },
  { key: 'location', label: 'LOCATION', labelZh: '位置', width: 110, value: (row) => row.location },
  { key: 'severity', label: 'SEVERITY', labelZh: '严重性', width: 100, value: (row) => entryText(row.entry, 'severity') || '—' },
  { key: 'direction', label: 'DIRECTION', labelZh: '方向', width: 110, value: (row) => entryText(row.entry, 'direction') || '—' },
  { key: 'defaultAction', label: 'DEFAULT ACTION', labelZh: '默认操作', width: 140, value: (row) => entryAction(row.entry, 'default-action') || 'alert' },
  { key: 'comment', label: 'COMMENT', labelZh: '备注', width: 260, value: (row) => entryText(row.entry, 'comment') || '—' }
]

export function ClassicSpywarePage(): JSX.Element {
  const { session } = useApp()
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: OBJECT_MISC_DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'threats' },
    { key: 'spyware' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${OBJECT_MISC_DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/threats/spyware`
  const groups = useMemo<ObjectMiscColumnGroup[]>(() => [{ columns: COLUMNS }], [])
  return (
    <ClassicObjectsMiscPage
      pageId="objects/custom-objects/spyware"
      title="Spyware"
      titleZh="间谍软件"
      baseXPath={baseXPath}
      steps={steps}
      groups={groups}
      actions={['add', 'delete', 'export']}
      exportName="custom-spyware"
    />
  )
}
