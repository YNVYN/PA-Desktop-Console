import type { JSX } from 'react'
import { useMemo } from 'react'
import {
  Activity,
  ArrowRight,
  Boxes,
  CloudUpload,
  Cpu,
  Gauge,
  HardDrive,
  Layers3,
  Map,
  Network,
  Plus,
  Server,
  ShieldCheck,
  Tags
} from 'lucide-react'
import { useApp } from '../lib/app-context'
import { PENDING_ACTION_LABELS } from '../lib/constants'
import { formatDateTime, formatMemory, timeAgo } from '../lib/format'
import { Badge, Button } from '../components/ui'
import mark from '../assets/images/panw-mark.png'
import type { DashboardCardId } from '../lib/dashboardPreferences'
import { getHomeShortcutCatalog } from '../lib/homeShortcuts'
import { getNativeWebUiPageIcon } from '../lib/webuiPageIcons'

interface StatCardProps {
  label: string
  value: number
  icon: JSX.Element
  tone: string
  onClick: () => void
}

function StatCard({ label, value, icon, tone, onClick }: StatCardProps): JSX.Element {
  return (
    <button type="button" className={`stat-card stat-${tone}`} onClick={onClick}>
      <span className="stat-icon">{icon}</span>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      <span className="stat-link">
        查看 <ArrowRight size={14} />
      </span>
    </button>
  )
}

export function DashboardPage(): JSX.Element {
  const { snapshot, pendingEdits, navigate, offline, lastSync, session, refreshing, dashboardPrefs, language } = useApp()
  const info = snapshot.info

  const allStats: Array<StatCardProps & { id: DashboardCardId }> = [
    {
      id: 'securityRules',
      label: '安全策略',
      value: snapshot.securityRules.length,
      icon: <ShieldCheck size={20} />,
      tone: 'blue',
      onClick: () => navigate('policies')
    },
    {
      id: 'natRules',
      label: 'NAT 策略',
      value: snapshot.natRules.length,
      icon: <Network size={20} />,
      tone: 'violet',
      onClick: () => navigate('nat')
    },
    {
      id: 'addresses',
      label: '地址对象',
      value: snapshot.addresses.length,
      icon: <Map size={20} />,
      tone: 'green',
      onClick: () => navigate('addresses')
    },
    {
      id: 'addressGroups',
      label: '地址组',
      value: snapshot.addressGroups.length,
      icon: <Layers3 size={20} />,
      tone: 'amber',
      onClick: () => navigate('addressGroups')
    },
    {
      id: 'services',
      label: '服务对象',
      value: snapshot.services.length,
      icon: <Server size={20} />,
      tone: 'cyan',
      onClick: () => navigate('services')
    },
    {
      id: 'serviceGroups',
      label: '服务组',
      value: snapshot.serviceGroups.length,
      icon: <Boxes size={20} />,
      tone: 'pink',
      onClick: () => navigate('serviceGroups')
    },
    {
      id: 'tags',
      label: '标签',
      value: snapshot.tags.length,
      icon: <Tags size={20} />,
      tone: 'neutral',
      onClick: () => navigate('tags')
    }
  ]
  const stats = allStats.filter((stat) => dashboardPrefs.cards.includes(stat.id))

  const shortcutCatalog = useMemo(() => getHomeShortcutCatalog(), [])
  const shortcuts = useMemo(() => {
    const byId = new globalThis.Map(shortcutCatalog.map((item) => [item.id, item]))
    return dashboardPrefs.shortcuts
      .map((id) => byId.get(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
  }, [dashboardPrefs.shortcuts, shortcutCatalog])
  const shortcutTone: Record<string, string> = {
    policies: 'blue',
    objects: 'green',
    network: 'violet',
    device: 'amber'
  }

  return (
    <div className="page dashboard-page">
      <div className="dashboard-heading">
        <div>
          <div className="eyebrow">工作台</div>
          <h1>设备概览</h1>
          <p>设备状态与配置对象概览。</p>
        </div>
        <Button
          variant="secondary"
          icon={<CloudUpload size={16} />}
          onClick={() => navigate('commit')}
        >
          前往提交
        </Button>
      </div>

      <section className="hero-card">
        <div className="hero-grid-pattern" aria-hidden="true" />
        <div className="hero-main">
          <div className="hero-mark">
            <img src={mark} alt="" />
          </div>
          <div className="hero-copy">
            <div className="hero-badges">
              <Badge tone={offline ? 'amber' : 'green'}>{offline ? '离线 · 本地缓存' : '运行中'}</Badge>
              {info?.multiVsys ? <Badge tone="violet">多 vsys</Badge> : <Badge tone="dark">单 vsys</Badge>}
            </div>
            <h2>{info?.hostname || session.label || '防火墙'}</h2>
            <p>
              {info
                ? `${info.model || 'PAN-OS'} · PAN-OS ${info.swVersion || '—'} · ${info.ipAddress || session.host}`
                : refreshing
                  ? '正在读取设备信息...'
                  : '尚未获取设备信息'}
            </p>
            <div className="hero-meta">
              <span>
                <Activity size={14} /> 运行时间 {info?.uptime || '—'}
              </span>
              <span>
                <Gauge size={14} /> 型号 {info?.model || '—'}
              </span>
              <span>
                <ShieldCheck size={14} /> 管理地址 {info?.ipAddress || session.host}
              </span>
            </div>
          </div>
        </div>
        <div className="hero-side">
          <div className="hero-side-label">最近同步</div>
          <div className="hero-side-value">{timeAgo(lastSync)}</div>
          <div className="hero-side-sub">{formatDateTime(lastSync)}</div>
          <div className="hero-side-divider" />
          <div className="hero-side-label">待提交变更</div>
          <div className="hero-side-value">{pendingEdits.length}</div>
          <div className="hero-side-sub">本客户端记录的修改</div>
        </div>
      </section>

      {stats.length > 0 ? (
        <section className="stat-grid">
          {stats.map((stat) => (
            <StatCard key={stat.id} {...stat} />
          ))}
        </section>
      ) : (
        <section className="dashboard-pref-empty">
          <span>首页未显示概览卡片。</span>
          <button type="button" className="text-link" onClick={() => navigate('settings')}>
            设置首页展示
          </button>
        </section>
      )}

      <div className="dashboard-columns">
        <section className="card quick-actions-card">
          <div className="card-heading">
            <div>
              <h3>快捷入口</h3>
              <p>从首页直达选定配置页面，可在设置中自由增减</p>
            </div>
          </div>
          {shortcuts.length > 0 ? (
            <div className={`quick-action-grid ${shortcuts.length > 4 ? 'is-many' : ''}`}>
              {shortcuts.map((item) => {
                const Icon = getNativeWebUiPageIcon(item.id)
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="quick-action"
                    onClick={() => navigate(item.route)}
                    disabled={offline}
                    title={language === 'en' ? item.path : item.pathZh}
                  >
                    <span className={`quick-action-icon ${shortcutTone[item.groupId] ?? 'blue'}`}>
                      <Icon size={19} />
                    </span>
                    <span>
                      <strong>{language === 'en' ? item.title : item.titleZh}</strong>
                      <small>{language === 'en' ? item.path : item.pathZh}</small>
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="quick-actions-empty">
              <span>未选择快捷入口。</span>
              <button type="button" className="text-link" onClick={() => navigate('settings')}>
                选择快捷入口
              </button>
            </div>
          )}
        </section>

        <section className="card pending-card">
          <div className="card-heading">
            <div>
              <h3>待提交变更</h3>
              <p>本客户端在当前会话中记录的修改</p>
            </div>
            <Badge tone={pendingEdits.length > 0 ? 'amber' : 'green'}>
              {pendingEdits.length > 0 ? `${pendingEdits.length} 项` : '已同步'}
            </Badge>
          </div>
          {pendingEdits.length === 0 ? (
            <div className="pending-empty">
              <div className="pending-empty-icon">
                <CloudUpload size={22} />
              </div>
              <div>
                <strong>没有待提交的本地记录</strong>
                <p>变更后在此显示；提交时一并应用。</p>
              </div>
            </div>
          ) : (
            <>
              <ul className="pending-list">
                {pendingEdits
                  .slice(-5)
                  .reverse()
                  .map((edit) => (
                    <li key={edit.id}>
                      <span className={`pending-dot pending-${edit.action}`} />
                      <span className="pending-name">{edit.name}</span>
                      <span className="pending-action">
                        {PENDING_ACTION_LABELS[edit.action] ?? edit.action}
                      </span>
                      <span className="pending-time">{timeAgo(edit.time)}</span>
                    </li>
                  ))}
              </ul>
              <div className="pending-footer">
                <span>提交会应用防火墙上的全部候选配置。</span>
                <button type="button" className="text-link" onClick={() => navigate('commit')}>
                  前往提交 <ArrowRight size={14} />
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      <section className="card device-card">
        <div className="card-heading">
          <div>
            <h3>设备信息</h3>
            <p>{offline ? '来自上次缓存的系统信息' : '来自 show system info 的实时结果'}</p>
          </div>
          <Badge tone={offline ? 'amber' : 'blue'}>{offline ? '缓存数据' : '实时读取'}</Badge>
        </div>
        <div className="device-info-grid">
          <div>
            <span>设备名称</span>
            <strong>{info?.hostname || '—'}</strong>
          </div>
          <div>
            <span>管理 IP</span>
            <strong>{info?.ipAddress || '—'}</strong>
          </div>
          <div>
            <span>默认网关</span>
            <strong>{info?.defaultGateway || '—'}</strong>
          </div>
          <div>
            <span>软件版本</span>
            <strong>{info?.swVersion || '—'}</strong>
          </div>
          <div>
            <span>型号</span>
            <strong>{info?.model || '—'}</strong>
          </div>
          <div>
            <span>序列号</span>
            <strong>{info?.serial || '—'}</strong>
          </div>
          <div>
            <span>运行时间</span>
            <strong>{info?.uptime || '—'}</strong>
          </div>
          <div>
            <span>CPU / 内存</span>
            <strong>
              {info?.vmCores || '—'} 核 / {formatMemory(info?.vmMemory ?? '')}
            </strong>
          </div>
          <div>
            <span>应用版本</span>
            <strong>{info?.appVersion || '—'}</strong>
          </div>
          <div>
            <span>威胁库版本</span>
            <strong>{info?.threatVersion || '—'}</strong>
          </div>
          <div>
            <span>日志库版本</span>
            <strong>{info?.logdbVersion || '—'}</strong>
          </div>
          <div>
            <span>vsys</span>
            <strong>{session.vsys}</strong>
          </div>
        </div>
        <div className="device-card-foot">
          <span>
            <Cpu size={14} /> {info?.family === 'vm' ? 'VM-Series 虚拟防火墙' : info?.model || '硬件设备'}
          </span>
          <span>
            <HardDrive size={14} /> {info?.operationalMode || '—'} 模式
          </span>
          <button type="button" className="text-link" onClick={() => navigate('settings')}>
            设备与缓存设置 <ArrowRight size={14} />
          </button>
        </div>
      </section>
    </div>
  )
}
