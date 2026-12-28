import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import { useApp } from '../lib/app-context'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import { CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceMisc.css'

const PAGE_ID = 'device/data-redistribution'
type TabKey = 'agents' | 'clients' | 'collector' | 'include'

export function ClassicDataRedistributionPage(): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const [tab, setTab] = useState<TabKey>('agents')
  const [includeTab, setIncludeTab] = useState<'iptag' | 'ipuser'>('iptag')
  const page = useMemo(() => findWebUiPage(PAGE_ID), [])
  const scopes = useMemo(() => {
    const build = (schema: string) => {
      const scope = page?.scopes?.find((item) => item.schema === schema)
      const steps = scope ? schemaPathToSteps(scope.schema, vsys) : null
      return steps ? { schema, steps } : null
    }
    return {
      agents: build('devices.entry.vsys.entry.redistribution-agent'),
      collector: build('devices.entry.vsys.entry.redistribution-collector'),
      iptag: build('devices.entry.vsys.entry.iptag-include-exclude-list'),
      ipuser: build('devices.entry.vsys.entry.ipuser-include-exclude-list')
    }
  }, [page, vsys])
  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'agents', label: isEnglish ? 'Agents' : '代理' },
    { key: 'clients', label: 'Clients' },
    { key: 'collector', label: isEnglish ? 'Collector Settings' : '收集器设置' },
    { key: 'include', label: isEnglish ? 'Include/Exclude Networks' : '包括/排除网络' }
  ]

  return (
    <div className="cwui-page cwui-device-misc-page">
      <CwPageTabs items={tabs} active={tab} onChange={(key) => setTab(key as TabKey)} />
      {tab === 'clients' ? (
        <div className="cwui-device-misc-placeholder">{isEnglish ? 'Connected data redistribution clients are device runtime state and are not read by this classic page.' : '已连接的数据再分发客户端属于设备运行状态，当前经典页面不读取该状态。'}</div>
      ) : tab === 'include' ? (
        <>
          <CwPageTabs
            items={[
              { key: 'iptag', label: isEnglish ? 'Include/Exclude Networks (IP-Tag)' : '包括/排除网络（IP 标记）' },
              { key: 'ipuser', label: isEnglish ? 'Include/Exclude Networks (IP-User)' : '包括/排除网络（IP 用户）' }
            ]}
            active={includeTab}
            onChange={(key) => setIncludeTab(key as 'iptag' | 'ipuser')}
          />
          {scopes[includeTab] ? (
            <WebUiScopeEditor
              key={`${PAGE_ID}:${includeTab}`}
              pageId={`${PAGE_ID}:${includeTab}`}
              scopeLabel={includeTab === 'iptag' ? 'Include/Exclude Networks (IP-Tag)' : 'Include/Exclude Networks (IP-User)'}
              steps={scopes[includeTab]!.steps}
              classic
            />
          ) : null}
        </>
      ) : tab === 'agents' && scopes.agents ? (
        <WebUiScopeEditor key={`${PAGE_ID}:agents`} pageId={`${PAGE_ID}:agents`} scopeLabel={isEnglish ? 'Agents' : '代理'} steps={scopes.agents.steps} classic />
      ) : tab === 'collector' && scopes.collector ? (
        <WebUiScopeEditor key={`${PAGE_ID}:collector`} pageId={`${PAGE_ID}:collector`} scopeLabel={isEnglish ? 'Collector Settings' : '收集器设置'} steps={scopes.collector.steps} classic />
      ) : null}
    </div>
  )
}
