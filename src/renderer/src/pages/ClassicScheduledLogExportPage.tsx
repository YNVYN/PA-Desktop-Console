import type { JSX } from 'react'
import type { PathStep } from '../lib/configSchema'
import { DeviceMiscArrayPage, type DeviceMiscArrayConfig } from './ClassicIotDhcpLogPage'
import './ClassicDeviceMisc.css'

const BASE = '/config/devices/entry[@name=\'localhost.localdomain\']/deviceconfig/system/log-export-schedule'
const STEPS: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: 'localhost.localdomain' }, { key: 'deviceconfig' }, { key: 'system' }, { key: 'log-export-schedule' }]
const LOG_TYPES = ['traffic', 'threat', 'gtp', 'sctp', 'tunnel', 'userid', 'iptag', 'auth', 'url', 'data', 'hipmatch', 'wildfire', 'decryption', 'globalprotect']
const CONFIG: DeviceMiscArrayConfig = {
  pageId: 'device/scheduled-log-export',
  baseXPath: BASE,
  steps: STEPS,
  titleEn: 'Scheduled Log Export Profile',
  titleZh: '已计划的日志导出配置文件',
  csvBase: 'scheduled-log-export',
  allowClone: false,
  fields: [
    { key: 'description', label: 'Description', labelZh: '描述', maxLength: 255 },
    { key: 'enable', label: 'Enable', labelZh: '启用', type: 'checkbox', defaultChecked: true },
    { key: 'log-type', label: 'Log Type', labelZh: '日志类型', type: 'select', options: LOG_TYPES, defaultValue: 'traffic' },
    { key: 'start-time', label: 'Start Time (Daily)', labelZh: '开始时间（每日）', defaultValue: '00:00', maxLength: 5, placeholder: '00:00', help: '24-hour time, 00:00 - 23:59.', helpZh: '24 小时制，00:00 - 23:59。' }
  ],
  columns: [
    { key: 'enable', label: 'ENABLE', labelZh: '启用', width: 100, render: (row) => <input type="checkbox" checked={row.values.enable === 'yes'} readOnly disabled aria-label="enabled" /> },
    { key: 'logType', label: 'LOG TYPE', labelZh: '日志类型', width: 160, render: (row) => row.values['log-type'] || '—' },
    { key: 'protocol', label: 'PROTOCOL', labelZh: '协议', width: 130, render: (row) => row.values.protocol || '—' },
    { key: 'startTime', label: 'START TIME (DAILY)', labelZh: '开始时间（每日）', width: 180, render: (row) => row.values['start-time'] || '—' }
  ],
  rowExtras: (entry) => {
    const protocol = entry.children.find((child) => child.tag === 'protocol')?.children[0]?.tag?.toUpperCase() ?? ''
    return { protocol: protocol || '—' }
  },
  noticeEn: 'SCP/FTP protocol server settings are preserved when editing, but are not editable from this classic list detail yet. Use the original Web UI to configure them.',
  noticeZh: '编辑时会保留现有的 SCP/FTP 协议服务器设置，但当前经典列表详情尚不支持编辑这些设置；如需配置，请使用原版 Web UI。'
}

export function ClassicScheduledLogExportPage(): JSX.Element {
  return <DeviceMiscArrayPage config={CONFIG} />
}
