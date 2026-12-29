import type { JSX } from 'react'
import { useMemo } from 'react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import {
  ClassicObjectsMiscPage,
  OBJECT_MISC_DEVICE_NAME,
  SdwanErrorCorrectionDetail,
  entryBool,
  entryChild,
  entryText,
  type ObjectMiscColumn,
  type ObjectMiscColumnGroup
} from './ClassicDevicesPage'
import { CwBulkImportFallbackLayout } from './classic/CwBulkImportProvider'
import './ClassicObjectsMisc.css'

function correctionMode(entry: XmlElement, isEnglish: boolean): string {
  if (entryChild(entry, 'mode', 'choice', 'forward-error-correction')) return isEnglish ? 'Forward Error Correction' : '前向纠错'
  if (entryChild(entry, 'mode', 'choice', 'packet-duplication')) return isEnglish ? 'Packet Duplication' : '数据包复制'
  return '—'
}

function fecRatio(entry: XmlElement): string {
  return entryText(entry, 'mode', 'choice', 'forward-error-correction', 'ratio') || '—'
}

function recovery(entry: XmlElement): string {
  return entryText(entry, 'mode', 'choice', 'forward-error-correction', 'recovery-duration')
    || entryText(entry, 'mode', 'choice', 'packet-duplication', 'recovery-duration-pd')
    || '—'
}

const COLUMNS: ObjectMiscColumn[] = [
  { key: 'name', label: 'NAME', labelZh: '名称', width: 190, value: (row) => row.name },
  { key: 'location', label: 'LOCATION', labelZh: '位置', width: 120, value: (row) => row.location },
  { key: 'threshold', label: 'ACTIVATE THRESHOLD', labelZh: '激活阈值', width: 150, value: (row) => entryText(row.entry, 'activation-threshold') || '—' },
  { key: 'mode', label: 'ERROR CORRECTION MODE', labelZh: '纠错模式', width: 210, value: (row, en) => correctionMode(row.entry, en) },
  { key: 'ratio', label: 'PACKET LOSS CORRECTION RATIO', labelZh: '丢包纠错比例', width: 200, value: (row) => fecRatio(row.entry) },
  { key: 'recovery', label: 'RECOVERY DURATION (MS)', labelZh: '恢复时间（毫秒）', width: 180, value: (row) => recovery(row.entry) }
]

export function ClassicSdwanErrorCorrectionProfilePage(): JSX.Element {
  const { session } = useApp()
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: OBJECT_MISC_DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'profiles' },
    { key: 'sdwan-error-correction' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${OBJECT_MISC_DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/sdwan-error-correction`
  const groups = useMemo<ObjectMiscColumnGroup[]>(() => [{ columns: COLUMNS }], [])
  return (
    <CwBulkImportFallbackLayout>
      <ClassicObjectsMiscPage
        pageId="objects/sdwan/sdwan-error-correction-profile"
        title="Error Correction Profile"
        titleZh="纠错配置文件"
        baseXPath={baseXPath}
        steps={steps}
        groups={groups}
        actions={[]}
        exportName="sdwan-error-correction-profiles"
        detail={SdwanErrorCorrectionDetail}
      />
    </CwBulkImportFallbackLayout>
  )
}
