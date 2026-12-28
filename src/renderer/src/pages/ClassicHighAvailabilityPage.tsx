import type { JSX, ReactNode } from 'react'
import { useMemo, useState } from 'react'
import type { PathStep } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { schemaPathToSteps } from '../lib/webuiConfig'
import { CwPageTabs } from './classic/CwKit'
import { ConfigSchemaPage } from './ConfigSchemaPage'
import './classic/cwui.css'
import './ClassicDeviceAdmin.css'

type HaTabKey = 'general' | 'communications' | 'monitoring' | 'cluster'
const TABS: Array<{ key: HaTabKey; en: string; zh: string }> = [
  { key: 'general', en: 'General', zh: '常规' },
  { key: 'communications', en: 'HA Communications', zh: 'HA 通信' },
  { key: 'monitoring', en: 'Link and Path Monitoring', zh: '链路和路径监控' },
  { key: 'cluster', en: 'Cluster Config', zh: '集群配置' }
]

const HA_INTERFACE_CARDS: Array<{ key: string; en: string; zh: string }> = [
  { key: 'ha1', en: 'HA1', zh: 'HA1' },
  { key: 'ha1-backup', en: 'HA1 Backup', zh: 'HA1 备份' },
  { key: 'ha2', en: 'HA2', zh: 'HA2' },
  { key: 'ha2-backup', en: 'HA2 Backup', zh: 'HA2 备份' },
  { key: 'ha3', en: 'Packet Forwarding', zh: '数据包转发' },
  { key: 'ha4', en: 'HA4', zh: 'HA4' },
  { key: 'ha4-backup', en: 'HA4 Backup', zh: 'HA4 备份' }
]

function extend(base: PathStep[] | null, ...keys: string[]): PathStep[] | null {
  return base ? [...base, ...keys.map((key) => ({ key }))] : null
}

function AdminCard({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className="cwui-admin-card">
      <header className="cwui-admin-card-title">{title}</header>
      <div className="cwui-admin-card-body">{children}</div>
    </section>
  )
}

function HaSchema({ steps, title, isEnglish, includeRootChildren }: { steps: PathStep[] | null; title: string; isEnglish: boolean; includeRootChildren?: string[] }): JSX.Element | null {
  if (!steps) return null
  return (
    <div className="cwui-admin-schema">
      <ConfigSchemaPage
        key={`${title}:${steps.map((step) => `${step.key}:${step.name ?? ''}`).join('/')}:${(includeRootChildren ?? []).join(',')}`}
        initialSteps={steps}
        rootLabel={title}
        embedded
        hideRootTitle
        includeRootChildren={includeRootChildren}
        checkboxBooleans
      />
    </div>
  )
}

export function ClassicHighAvailabilityPage(): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const [active, setActive] = useState<HaTabKey>('general')
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const base = useMemo<PathStep[] | null>(() => schemaPathToSteps('devices.entry.deviceconfig.high-availability', vsys), [vsys])
  const path = (...keys: string[]): PathStep[] | null => extend(base, ...keys)
  const sshHaSteps = useMemo<PathStep[] | null>(() => schemaPathToSteps('devices.entry.deviceconfig.system.ssh.ha', vsys), [vsys])

  if (!base) {
    return (
      <div className="cwui-page cwui-device-admin-page">
        <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Unable to map the High Availability scope.' : '无法映射高可用性配置作用域。'}</div>
      </div>
    )
  }

  const label = (en: string, zh: string): string => (isEnglish ? en : zh)

  const generalContent = (
    <div className="cwui-admin-cards">
      <AdminCard title={label('HA Pair Settings', 'HA 对设置')}>
        <div className="cwui-admin-subcard-title">{label('Setup', '设置')}</div>
        <HaSchema steps={base} title={label('Setup', '设置')} isEnglish={isEnglish} includeRootChildren={['enabled']} />
        <HaSchema steps={path('group')} title={label('Setup', '设置')} isEnglish={isEnglish} includeRootChildren={['group-id', 'description', 'mode', 'configuration-synchronization', 'peer-ip', 'peer-ip-backup']} />
        <div className="cwui-admin-subcard-title">{label('Active/Passive Settings', '主备设置')}</div>
        <HaSchema steps={path('group', 'mode', 'choice', 'active-passive')} title={label('Active/Passive Settings', '主备设置')} isEnglish={isEnglish} />
        <div className="cwui-admin-subcard-title">{label('Election Settings', '选举设置')}</div>
        <HaSchema steps={path('group', 'election-option')} title={label('Election Settings', '选举设置')} isEnglish={isEnglish} />
        <div className="cwui-admin-subcard-title">{label('SSH HA Profile Setting', 'SSH HA 配置文件设置')}</div>
        <HaSchema steps={sshHaSteps} title={label('SSH HA Profile Setting', 'SSH HA 配置文件设置')} isEnglish={isEnglish} />
      </AdminCard>
      <AdminCard title={label('Clustering Settings', '集群设置')}>
        <HaSchema steps={path('cluster')} title={label('Clustering Settings', '集群设置')} isEnglish={isEnglish} includeRootChildren={['enabled', 'cluster-id', 'description', 'cluster-synchronization-timeout', 'monitor-fail-hold-down-time']} />
      </AdminCard>
    </div>
  )

  const communicationsContent = (
    <div className="cwui-admin-cards cwui-ha-interface-cards">
      {HA_INTERFACE_CARDS.map((card) => (
        <AdminCard key={card.key} title={isEnglish ? card.en : card.zh}>
          <HaSchema steps={path('interface', card.key)} title={isEnglish ? card.en : card.zh} isEnglish={isEnglish} />
        </AdminCard>
      ))}
    </div>
  )

  const monitoringContent = (
    <div className="cwui-admin-cards">
      <AdminCard title={label('Link Monitoring', '链路监控')}>
        <HaSchema steps={path('group', 'monitoring', 'link-monitoring')} title={label('Link Monitoring', '链路监控')} isEnglish={isEnglish} includeRootChildren={['enabled', 'failure-condition']} />
      </AdminCard>
      <AdminCard title={label('Link Group', '链路组')}>
        <HaSchema steps={path('group', 'monitoring', 'link-monitoring', 'link-group')} title={label('Link Group', '链路组')} isEnglish={isEnglish} />
      </AdminCard>
      <AdminCard title={label('Path Monitoring', '路径监控')}>
        <HaSchema steps={path('group', 'monitoring', 'path-monitoring')} title={label('Path Monitoring', '路径监控')} isEnglish={isEnglish} includeRootChildren={['enabled', 'failure-condition']} />
      </AdminCard>
      <AdminCard title={label('Path Group', '路径组')}>
        <HaSchema steps={path('group', 'monitoring', 'path-monitoring', 'path-group')} title={label('Path Group', '路径组')} isEnglish={isEnglish} />
      </AdminCard>
    </div>
  )

  const clusterContent = (
    <div className="cwui-admin-cards">
      <AdminCard title={label('Cluster Config', '集群配置')}>
        <HaSchema steps={path('cluster')} title={label('Cluster Config', '集群配置')} isEnglish={isEnglish} />
      </AdminCard>
    </div>
  )

  const activeContent = active === 'general' ? generalContent : active === 'communications' ? communicationsContent : active === 'monitoring' ? monitoringContent : clusterContent

  return (
    <div className="cwui-page cwui-device-admin-page cwui-ha-page">
      <CwPageTabs
        items={TABS.map((tab) => ({ key: tab.key, label: isEnglish ? tab.en : tab.zh }))}
        active={active}
        onChange={(key) => setActive(key as HaTabKey)}
      />
      <div className="cwui-ha-content">{activeContent}</div>
    </div>
  )
}
