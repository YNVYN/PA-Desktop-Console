import type { JSX } from 'react'
import { useMemo } from 'react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import {
  ClassicObjectsMiscPage,
  OBJECT_MISC_DEVICE_NAME,
  SdwanSaasQualityDetail,
  entryChild,
  entryText,
  type ObjectMiscColumn,
  type ObjectMiscColumnGroup
} from './ClassicDevicesPage'
import { CwBulkImportFallbackLayout } from './classic/CwBulkImportProvider'
import './ClassicObjectsMisc.css'

function mode(entry: XmlElement, isEnglish: boolean): string {
  const choice = entryChild(entry, 'monitor-mode')
  if (!choice) return '—'
  if (entryChild(choice, 'adaptive')) return isEnglish ? 'Adaptive' : '自适应'
  if (entryChild(choice, 'static-ip')) return isEnglish ? 'Static IP' : '静态 IP'
  if (entryChild(choice, 'http-https')) return isEnglish ? 'HTTP/HTTPS' : 'HTTP/HTTPS'
  return '—'
}

function staticAddress(entry: XmlElement): string {
  const branch = entryChild(entry, 'monitor-mode', 'static-ip')
  if (!branch) return '—'
  const direct = entryText(branch, 'probe-interval')
  const firstEntry = entryChild(branch, 'choice', 'ip-address')?.children.find((child) => child.tag === 'entry')
  const fqdn = entryText(branch, 'choice', 'fqdn', 'fqdn-name')
  return firstEntry?.attributes.name || fqdn || (direct ? '—' : '—')
}

function probeInterval(entry: XmlElement): string {
  return entryText(entry, 'monitor-mode', 'http-https', 'probe-interval')
    || entryText(entry, 'monitor-mode', 'static-ip', 'probe-interval')
    || entryText(entry, 'monitor-mode', 'static-ip', 'choice', 'ip-address', 'entry', 'probe-interval')
    || '—'
}

const COLUMNS: ObjectMiscColumn[] = [
  { key: 'name', label: 'NAME', labelZh: '名称', width: 180, value: (row) => row.name },
  { key: 'location', label: 'LOCATION', labelZh: '位置', width: 120, value: (row) => row.location },
  { key: 'mode', label: 'SAAS MONITORING MODE', labelZh: 'SaaS 监控模式', width: 160, value: (row, en) => mode(row.entry, en) },
  { key: 'monitoredUrl', label: 'MONITORED URL', labelZh: '监控 URL', width: 240, value: (row) => entryText(row.entry, 'monitor-mode', 'http-https', 'monitored-url') || '—' },
  { key: 'staticAddress', label: 'STATIC IP ADDRESS', labelZh: '静态 IP 地址', width: 180, value: (row) => staticAddress(row.entry) },
  { key: 'probeInterval', label: 'PROBE INTERVAL (SEC)', labelZh: '探测间隔（秒）', width: 150, value: (row) => probeInterval(row.entry) }
]

export function ClassicSdwanSaasQualityProfilePage(): JSX.Element {
  const { session } = useApp()
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: OBJECT_MISC_DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'profiles' },
    { key: 'sdwan-saas-quality' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${OBJECT_MISC_DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/sdwan-saas-quality`
  const groups = useMemo<ObjectMiscColumnGroup[]>(() => [{ columns: COLUMNS }], [])
  return (
    <CwBulkImportFallbackLayout>
      <ClassicObjectsMiscPage
        pageId="objects/sdwan/sdwan-saas-quality-profile"
        title="SaaS Quality Profile"
        titleZh="SaaS 质量配置文件"
        baseXPath={baseXPath}
        steps={steps}
        groups={groups}
        actions={[]}
        exportName="sdwan-saas-quality-profiles"
        detail={SdwanSaasQualityDetail}
      />
    </CwBulkImportFallbackLayout>
  )
}
