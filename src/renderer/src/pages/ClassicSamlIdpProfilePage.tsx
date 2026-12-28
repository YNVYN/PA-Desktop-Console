import type { JSX } from 'react'
import type { PathStep } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { DeviceMiscArrayPage, type DeviceMiscArrayConfig } from './ClassicIotDhcpLogPage'
import './ClassicDeviceMisc.css'

const BASE = '/config/shared/server-profile/saml-idp'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'server-profile' }, { key: 'saml-idp' }]

function buildConfig(isEnglish: boolean): DeviceMiscArrayConfig {
  return {
    pageId: 'device/server-profile/saml_idp',
    baseXPath: BASE,
    steps: STEPS,
    titleEn: 'SAML Identity Provider Server Profile',
    titleZh: 'SAML 身份提供商服务器配置文件',
    csvBase: 'saml-identity-provider',
    allowClone: true,
    fields: [
      { key: 'admin-use-only', label: 'Administrator Use Only', labelZh: '仅管理员使用', type: 'checkbox', defaultChecked: false },
      { key: 'entity-id', label: 'Identity Provider ID', labelZh: '身份提供商 ID', maxLength: 1024 },
      { key: 'certificate', label: 'Identity Provider Certificate', labelZh: '身份提供商证书', maxLength: 255, help: 'Select the certificate that IDP uses to sign SAML messages', helpZh: '选择 IdP 用于签名 SAML 消息的证书' },
      { key: 'sso-url', label: 'Identity Provider SSO URL', labelZh: '身份提供商 SSO URL', maxLength: 1024 },
      { key: 'slo-url', label: 'Identity Provider SLO URL', labelZh: '身份提供商 SLO URL', maxLength: 1024 },
      { key: 'sso-bindings', label: 'SAML HTTP Binding for SSO Requests to IDP', labelZh: '发往 IdP 的 SSO 请求 SAML HTTP 绑定', type: 'select', options: ['post', 'redirect'], defaultValue: 'post' },
      { key: 'slo-bindings', label: 'SAML HTTP Binding for SLO Requests to IDP', labelZh: '发往 IdP 的 SLO 请求 SAML HTTP 绑定', type: 'select', options: ['post', 'redirect'], defaultValue: 'post' },
      { key: 'validate-idp-certificate', label: 'Validate Identity Provider Certificate', labelZh: '验证身份提供商证书', type: 'checkbox', defaultChecked: true },
      { key: 'want-auth-requests-signed', label: 'Sign SAML Message to IDP', labelZh: '对发往 IdP 的 SAML 消息签名', type: 'checkbox', defaultChecked: true },
      { key: 'max-clock-skew', label: 'Maximum Clock Skew (seconds)', labelZh: '最大时钟偏移（秒）', defaultValue: '60', maxLength: 10, placeholder: '60' }
    ],
    columns: [
      { key: 'location', label: 'LOCATION', labelZh: '位置', width: 110, render: (row) => row.values.location || '—' },
      { key: 'identityProvider', label: 'IDENTITY PROVIDER', labelZh: '身份提供商', width: 410, render: (row) => row.values.identityProvider || '—' },
      { key: 'ssoServiceUrl', label: 'SSO SERVICE URL', labelZh: 'SSO 服务 URL', width: 480, render: (row) => row.values.ssoServiceUrl || '—' }
    ],
    rowExtras: (entry, values) => ({
      location: isEnglish ? 'Shared' : '共享',
      identityProvider: values['entity-id'] || '—',
      ssoServiceUrl: values['sso-url'] || '—'
    })
  }
}

export function ClassicSamlIdpProfilePage(): JSX.Element {
  const { language } = useApp()
  return <DeviceMiscArrayPage config={buildConfig(language === 'en')} />
}
