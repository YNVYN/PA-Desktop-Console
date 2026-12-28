import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import { useApp } from '../lib/app-context'
import { schemaPathToSteps } from '../lib/webuiConfig'
import { CwPageTabs } from './classic/CwKit'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import './classic/cwui.css'
import './ClassicDeviceAdmin.css'

type UserIdTabKey = 'mapping' | 'connection' | 'ts' | 'group' | 'trusted' | 'portal' | 'cloud'
const TABS: Array<{ key: UserIdTabKey; en: string; zh: string; schema: string }> = [
  { key: 'mapping', en: 'User Mapping', zh: '用户映射', schema: 'devices.entry.vsys.entry.user-id-collector' },
  { key: 'connection', en: 'Connection Security', zh: '连接安全', schema: 'devices.entry.vsys.entry.user-id-ssl-auth' },
  { key: 'ts', en: 'Terminal Server Agents', zh: '终端服务器代理', schema: 'devices.entry.vsys.entry.ts-agent' },
  { key: 'group', en: 'Group Mapping Settings', zh: '组映射设置', schema: 'devices.entry.vsys.entry.group-mapping' },
  { key: 'trusted', en: 'Trusted Source Address', zh: '受信任源地址', schema: 'devices.entry.vsys.entry.x-authenticated-user' },
  { key: 'portal', en: 'Authentication Portal Settings', zh: '认证门户设置', schema: 'devices.entry.vsys.entry.captive-portal' },
  { key: 'cloud', en: 'Cloud Identity Engine', zh: '云身份引擎', schema: 'devices.entry.vsys.entry.cloud-identity-engine' }
]

export function ClassicUserIdentificationPage(): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const [active, setActive] = useState<UserIdTabKey>('mapping')
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const activeTab = TABS.find((tab) => tab.key === active) ?? TABS[0]
  const steps = useMemo(() => schemaPathToSteps(activeTab.schema, vsys), [activeTab.schema, vsys])
  return (
    <div className="cwui-page cwui-device-admin-page cwui-userid-page">
      <CwPageTabs
        items={TABS.map((tab) => ({ key: tab.key, label: isEnglish ? tab.en : tab.zh }))}
        active={active}
        onChange={(key) => setActive(key as UserIdTabKey)}
      />
      {steps ? (
        <WebUiScopeEditor
          key={`${active}:${vsys}`}
          pageId={`device/user-identification:${active}`}
          scopeLabel={isEnglish ? activeTab.en : activeTab.zh}
          steps={steps}
          classic
        />
      ) : (
        <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Unable to map this User Identification scope.' : '无法映射该用户标识配置作用域。'}</div>
      )}
    </div>
  )
}
