import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import type { PathStep } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { schemaPathToSteps } from '../lib/webuiConfig'
import { CwPageTabs } from './classic/CwKit'
import { ConfigSchemaPage } from './ConfigSchemaPage'
import './classic/cwui.css'
import './ClassicDeviceAdmin.css'

type HaTabKey = 'general' | 'communications' | 'monitoring' | 'cluster'
const TABS: Array<{ key: HaTabKey; en: string; zh: string; include?: string[] }> = [
  { key: 'general', en: 'General', zh: '常规', include: ['enabled', 'group'] },
  { key: 'communications', en: 'HA Communications', zh: 'HA 通信', include: ['interface'] },
  { key: 'monitoring', en: 'Link and Path Monitoring', zh: '链路和路径监控', include: ['group'] },
  { key: 'cluster', en: 'Cluster Config', zh: '集群配置', include: ['cluster'] }
]

export function ClassicHighAvailabilityPage(): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const [active, setActive] = useState<HaTabKey>('general')
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[] | null>(() => schemaPathToSteps('devices.entry.deviceconfig.high-availability', vsys), [vsys])
  const activeTab = TABS.find((tab) => tab.key === active) ?? TABS[0]
  if (!steps) {
    return (
      <div className="cwui-page cwui-device-admin-page">
        <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Unable to map the High Availability scope.' : '无法映射高可用性配置作用域。'}</div>
      </div>
    )
  }
  return (
    <div className="cwui-page cwui-device-admin-page cwui-ha-page">
      <CwPageTabs
        items={TABS.map((tab) => ({ key: tab.key, label: isEnglish ? tab.en : tab.zh }))}
        active={active}
        onChange={(key) => setActive(key as HaTabKey)}
      />
      <div className="cwui-device-admin-embed cwui-ha-embed">
        <ConfigSchemaPage
          key={`${active}:${vsys}`}
          initialSteps={steps}
          rootLabel={isEnglish ? activeTab.en : activeTab.zh}
          embedded
          hideRootTitle
          includeRootChildren={activeTab.include}
          checkboxBooleans
        />
      </div>
    </div>
  )
}
