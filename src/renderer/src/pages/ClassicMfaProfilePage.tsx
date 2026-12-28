import type { JSX } from 'react'
import type { PathStep } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { DeviceMiscArrayPage, type DeviceMiscArrayConfig } from './ClassicIotDhcpLogPage'
import './ClassicDeviceMisc.css'

const BASE = '/config/shared/server-profile/mfa-server-profile'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'server-profile' }, { key: 'mfa-server-profile' }]

function buildConfig(isEnglish: boolean): DeviceMiscArrayConfig {
  return {
    pageId: 'device/server-profile/mfa',
    baseXPath: BASE,
    steps: STEPS,
    titleEn: 'Multi Factor Authentication Server Profile',
    titleZh: '多重身份验证服务器配置文件',
    csvBase: 'mfa-server-profile',
    allowClone: true,
    noticeEn: 'The MFA Server Settings name/value table is preserved but is not editable in this classic page yet.',
    noticeZh: 'MFA 服务器设置的名称/值表格会原样保留，但当前经典页面暂不支持逐项编辑。',
    fields: [
      { key: 'mfa-cert-profile', label: 'Certificate Profile', labelZh: '证书配置文件', maxLength: 63 },
      { key: 'mfa-vendor-type', label: 'MFA Vendor', labelZh: 'MFA 供应商', maxLength: 63 }
    ],
    columns: [
      { key: 'location', label: 'LOCATION', labelZh: '位置', width: 110, render: (row) => row.values.location || '—' },
      { key: 'certificateProfile', label: 'CERTIFICATE PROFILE', labelZh: '证书配置文件', width: 300, render: (row) => row.values['mfa-cert-profile'] || '—' },
      { key: 'mfaVendor', label: 'MFA VENDOR', labelZh: 'MFA 供应商', width: 320, render: (row) => row.values['mfa-vendor-type'] || '—' }
    ],
    rowExtras: () => ({ location: isEnglish ? 'Shared' : '共享' })
  }
}

export function ClassicMfaProfilePage(): JSX.Element {
  const { language } = useApp()
  return <DeviceMiscArrayPage config={buildConfig(language === 'en')} />
}
