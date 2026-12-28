import type { JSX, ReactNode } from 'react'
import { useMemo, useState } from 'react'
import type { PathStep } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { schemaPathToSteps } from '../lib/webuiConfig'
import { CwPageTabs } from './classic/CwKit'
import { ConfigSchemaPage } from './ConfigSchemaPage'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import './classic/cwui.css'
import './ClassicDeviceAdmin.css'

type UserIdTabKey = 'mapping' | 'connection' | 'ts' | 'group' | 'trusted' | 'portal' | 'cloud'
const TABS: Array<{ key: UserIdTabKey; en: string; zh: string; schema: string; card?: string }> = [
  { key: 'mapping', en: 'User Mapping', zh: '用户映射', schema: 'devices.entry.vsys.entry.user-id-collector' },
  { key: 'connection', en: 'Connection Security', zh: '连接安全', schema: 'devices.entry.vsys.entry.user-id-ssl-auth', card: 'User-ID Connection Security' },
  { key: 'ts', en: 'Terminal Server Agents', zh: '终端服务器代理', schema: 'devices.entry.vsys.entry.ts-agent' },
  { key: 'group', en: 'Group Mapping Settings', zh: '组映射设置', schema: 'devices.entry.vsys.entry.group-mapping' },
  { key: 'trusted', en: 'Trusted Source Address', zh: '受信任源地址', schema: 'devices.entry.vsys.entry.x-authenticated-user', card: 'Trusted Source Address' },
  { key: 'portal', en: 'Authentication Portal Settings', zh: '认证门户设置', schema: 'devices.entry.vsys.entry.captive-portal', card: 'Authentication Portal' },
  { key: 'cloud', en: 'Cloud Identity Engine', zh: '云身份引擎', schema: 'devices.entry.vsys.entry.cloud-identity-engine' }
]

function extend(base: PathStep[] | null, ...keys: string[]): PathStep[] | null {
  return base ? [...base, ...keys.map((key) => ({ key }))] : null
}

function UserIdCard({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className="cwui-admin-card">
      <header className="cwui-admin-card-title">{title}</header>
      <div className="cwui-admin-card-body">{children}</div>
    </section>
  )
}

function UserIdSchema({ steps, title, isEnglish, includeRootChildren }: { steps: PathStep[] | null; title: string; isEnglish: boolean; includeRootChildren?: string[] }): JSX.Element | null {
  if (!steps) return null
  return (
    <div className="cwui-admin-schema">
      <ConfigSchemaPage
        key={`${title}:${steps.map((step) => `${step.key}:${step.name ?? ''}`).join('/')}`}
        initialSteps={steps}
        rootLabel={isEnglish ? title : title}
        embedded
        hideRootTitle
        includeRootChildren={includeRootChildren}
        checkboxBooleans
      />
    </div>
  )
}

export function ClassicUserIdentificationPage(): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const [active, setActive] = useState<UserIdTabKey>('mapping')
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const activeTab = TABS.find((tab) => tab.key === active) ?? TABS[0]
  const base = useMemo<PathStep[] | null>(() => schemaPathToSteps('devices.entry.vsys.entry.user-id-collector', vsys), [vsys])
  const activeSteps = useMemo(() => schemaPathToSteps(activeTab.schema, vsys), [activeTab.schema, vsys])
  const label = (en: string, zh: string): string => (isEnglish ? en : zh)

  const mappingContent = base ? (
    <div className="cwui-admin-cards cwui-userid-cards">
      <UserIdCard title={label('Palo Alto Networks User-ID Agent Setup', 'Palo Alto Networks User-ID 代理设置')}>
        <UserIdSchema steps={extend(base, 'setting')} title={label('Palo Alto Networks User-ID Agent Setup', 'Palo Alto Networks User-ID 代理设置')} isEnglish={isEnglish} />
      </UserIdCard>
      <UserIdCard title={label('Server Monitoring', '服务器监控')}>
        <UserIdSchema steps={extend(base, 'server-monitor')} title={label('Server Monitoring', '服务器监控')} isEnglish={isEnglish} />
      </UserIdCard>
      <UserIdCard title={label('Include/Exclude Networks', '包含/排除网络')}>
        <UserIdSchema steps={extend(base, 'include-exclude-network')} title={label('Include/Exclude Networks', '包含/排除网络')} isEnglish={isEnglish} />
        <UserIdSchema steps={extend(base, 'include-exclude-network-sequence')} title={label('Include/Exclude Network Sequence', '包含/排除网络顺序')} isEnglish={isEnglish} />
      </UserIdCard>
    </div>
  ) : (
    <div className="cwui-banner cwui-banner-error">{label('Unable to map this User Identification scope.', '无法映射该用户标识配置作用域。')}</div>
  )

  const cardContent = activeTab.card && activeSteps ? (
    <div className="cwui-admin-cards cwui-userid-cards">
      <UserIdCard title={label(activeTab.en, activeTab.zh)}>
        <UserIdSchema steps={activeSteps} title={label(activeTab.en, activeTab.zh)} isEnglish={isEnglish} />
      </UserIdCard>
    </div>
  ) : null

  return (
    <div className="cwui-page cwui-device-admin-page cwui-userid-page">
      <CwPageTabs
        items={TABS.map((tab) => ({ key: tab.key, label: isEnglish ? tab.en : tab.zh }))}
        active={active}
        onChange={(key) => setActive(key as UserIdTabKey)}
      />
      {active === 'mapping' ? mappingContent : cardContent ? cardContent : activeSteps ? (
        <WebUiScopeEditor
          key={`${active}:${vsys}`}
          pageId={`device/user-identification:${active}`}
          scopeLabel={isEnglish ? activeTab.en : activeTab.zh}
          steps={activeSteps}
          classic
        />
      ) : (
        <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Unable to map this User Identification scope.' : '无法映射该用户标识配置作用域。'}</div>
      )}
    </div>
  )
}
