import type { JSX, ReactNode } from 'react'
import { useEffect } from 'react'
import {
  Activity,
  AppWindow,
  Boxes,
  Cable,
  CloudUpload,
  ExternalLink,
  FileSearch,
  Globe,
  History,
  Layers3,
  LayoutDashboard,
  Map,
  Network,
  PanelsTopLeft,
  RefreshCw,
  Route as RouteIcon,
  Router,
  Server,
  Settings,
  Settings2,
  ShieldCheck,
  SquareTerminal,
  Tags,
  Terminal,
  Waypoints,
  WifiOff,
  Wrench
} from 'lucide-react'
import type { Route } from '../lib/app-context'
import { useApp } from '../lib/app-context'
import { timeAgo } from '../lib/format'
import { translateText } from '../lib/i18n'
import mark from '../assets/images/panw-mark.png'

interface NavItem {
  route: Route
  label: string
  icon: JSX.Element
  count?: number
  accent?: 'commit'
}

interface NavGroup {
  title: string
  items: NavItem[]
}

export const ROUTE_TITLES: Record<Route, string> = {
  dashboard: '设备概览',
  acc: 'ACC',
  policies: '安全策略',
  nat: 'NAT 策略',
  addresses: '地址对象',
  addressGroups: '地址组',
  services: '服务对象',
  serviceGroups: '服务组',
  tags: '标签',
  commit: '提交变更',
  activity: '操作记录',
  api: 'API 工作台',
  apiTools: 'API 工具',
  ssh: 'SSH 终端',
  settings: 'PA Console 设置',
  applications: '自定义应用',
  applicationGroups: '应用组',
  externalLists: '外部动态列表',
  zones: '安全区域',
  ethernetInterfaces: '以太网接口',
  loopbackInterfaces: '回环接口',
  tunnelInterfaces: '隧道接口',
  virtualRouters: '虚拟路由器',
  staticRoutes: '静态路由',
  deviceSettings: '设备设置',
  logs: '日志查询'
}

export function AppShell({ children }: { children: ReactNode }): JSX.Element {
  const {
    language,
    session,
    snapshot,
    route,
    navigate,
    refresh,
    refreshing,
    offline,
    connecting,
    pendingEdits,
    logout,
    retryConnection,
    reconnectAttempt,
    enterWebUi,
    setUiStyle,
    lastSync
  } = useApp()

  const groups: NavGroup[] = [
    {
      title: '工作台',
      items: [{ route: 'dashboard', label: '设备概览', icon: <LayoutDashboard size={18} /> }]
    },
    {
      title: '策略',
      items: [
        {
          route: 'policies',
          label: '安全策略',
          icon: <ShieldCheck size={18} />,
          count: snapshot.securityRules.length
        },
        {
          route: 'nat',
          label: 'NAT 策略',
          icon: <Network size={18} />,
          count: snapshot.natRules.length
        }
      ]
    },
    {
      title: '对象',
      items: [
        {
          route: 'addresses',
          label: '地址对象',
          icon: <Map size={18} />,
          count: snapshot.addresses.length
        },
        {
          route: 'addressGroups',
          label: '地址组',
          icon: <Layers3 size={18} />,
          count: snapshot.addressGroups.length
        },
        {
          route: 'services',
          label: '服务对象',
          icon: <Server size={18} />,
          count: snapshot.services.length
        },
        {
          route: 'serviceGroups',
          label: '服务组',
          icon: <Boxes size={18} />,
          count: snapshot.serviceGroups.length
        },
        {
          route: 'applications',
          label: '自定义应用',
          icon: <AppWindow size={18} />
        },
        {
          route: 'applicationGroups',
          label: '应用组',
          icon: <Boxes size={18} />
        },
        {
          route: 'externalLists',
          label: '外部动态列表',
          icon: <Globe size={18} />
        },
        {
          route: 'tags',
          label: '标签',
          icon: <Tags size={18} />,
          count: snapshot.tags.length
        }
      ]
    },
    {
      title: '网络',
      items: [
        {
          route: 'zones',
          label: '安全区域',
          icon: <Network size={18} />
        },
        {
          route: 'ethernetInterfaces',
          label: '以太网接口',
          icon: <Cable size={18} />
        },
        {
          route: 'loopbackInterfaces',
          label: '回环接口',
          icon: <RefreshCw size={18} />
        },
        {
          route: 'tunnelInterfaces',
          label: '隧道接口',
          icon: <Waypoints size={18} />
        },
        {
          route: 'virtualRouters',
          label: '虚拟路由器',
          icon: <Router size={18} />
        },
        {
          route: 'staticRoutes',
          label: '静态路由',
          icon: <RouteIcon size={18} />
        }
      ]
    },
    {
      title: '工具',
      items: [
        { route: 'ssh', label: 'SSH 终端', icon: <Terminal size={18} /> },
        { route: 'api', label: 'API 工作台', icon: <SquareTerminal size={18} /> },
        { route: 'apiTools', label: 'API 工具', icon: <Wrench size={18} /> }
      ]
    },
    {
      title: '监控',
      items: [{ route: 'logs', label: '日志查询', icon: <FileSearch size={18} /> }]
    },
    {
      title: '系统',
      items: [
        {
          route: 'deviceSettings',
          label: '设备设置',
          icon: <Settings2 size={18} />
        },
        {
          route: 'commit',
          label: '提交变更',
          icon: <CloudUpload size={18} />,
          count: pendingEdits.length,
          accent: 'commit'
        },
        { route: 'activity', label: '操作记录', icon: <History size={18} /> },
        { route: 'settings', label: 'PA Console 设置', icon: <Settings size={18} /> }
      ]
    }
  ]

  useEffect(() => {
    document.title = `PA Console · ${translateText(ROUTE_TITLES[route])}`
  }, [route, language])

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img src={mark} alt="" className="brand-mark" />
          <div>
            <div className="brand-name">PA Console</div>
            <div className="brand-sub">PAN-OS desktop</div>
          </div>
        </div>

        <nav className="nav" aria-label="主导航">
          {groups.map((group) => (
            <div className="nav-group" key={group.title}>
              <div className="nav-group-title">{group.title}</div>
              {group.items.map((item) => {
                const active = route === item.route
                return (
                  <button
                    type="button"
                    key={item.route}
                    className={`nav-item ${active ? 'is-active' : ''}`}
                    onClick={() => navigate(item.route)}
                    aria-current={active ? 'page' : undefined}
                  >
                    <span className="nav-icon">{item.icon}</span>
                    <span className="nav-label">{item.label}</span>
                    {typeof item.count === 'number' && item.count > 0 ? (
                      <span className={`nav-count ${item.accent === 'commit' ? 'nav-count-pending' : ''}`}>
                        {item.count > 999 ? '999+' : item.count}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="device-mini">
            <div className="device-mini-icon">
              <Activity size={16} />
            </div>
            <div className="device-mini-text">
              <strong title={session.label}>{session.label}</strong>
              <span title={`${session.host}:${session.port}`}>
                {session.host}:{session.port}
              </span>
            </div>
          </div>
          <button type="button" className="sidebar-logout" onClick={() => void logout()}>
            <span>退出登录</span>
            <span className="logout-arrow">→</span>
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-device">
            <div className="topbar-device-mark">
              <ShieldCheck size={18} />
            </div>
            <div>
              <div className="topbar-device-name">{snapshot.info?.hostname || session.label}</div>
              <div className="topbar-device-meta">
                {session.host}
                {snapshot.info?.swVersion ? ` · PAN-OS ${snapshot.info.swVersion}` : ''}
              </div>
            </div>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="topbar-style-button"
              title="切换到经典风格"
              onClick={() => setUiStyle('panos')}
            >
              <PanelsTopLeft size={17} />
              <span>经典风格</span>
            </button>
            <button
              type="button"
              className="topbar-webui-button"
              title="打开原版 Web UI"
              onClick={() => void enterWebUi()}
            >
              <ExternalLink size={17} />
              <span>原版 Web UI</span>
            </button>
            <div
              className={`connection-pill ${offline ? 'is-offline' : connecting ? 'is-connecting' : 'is-online'}`}
              title={
                offline
                  ? '当前显示本地缓存，设备不可达'
                  : connecting
                    ? '正在验证与设备的连接'
                    : `上次同步：${timeAgo(lastSync)}`
              }
            >
              <span className="connection-dot" />
              <span>{offline ? '离线' : connecting ? '连接中' : '已连接'}</span>
              <span className="connection-time">{timeAgo(lastSync)}</span>
            </div>
            <button
              type="button"
              className="topbar-icon-button"
              title="刷新全部数据"
              aria-label="刷新全部数据"
              onClick={() => void refresh()}
              disabled={refreshing}
            >
              <RefreshCw size={18} className={refreshing ? 'spin' : ''} />
            </button>
            <button
              type="button"
              className="topbar-commit-button"
              onClick={() => navigate('commit')}
            >
              <CloudUpload size={17} />
              <span>提交</span>
              {pendingEdits.length > 0 ? (
                <span className="topbar-commit-count">{pendingEdits.length}</span>
              ) : null}
            </button>
          </div>
        </header>

        {offline ? (
          <div className="offline-banner" role="status">
            <div>
              <WifiOff size={16} />
              <span>
                无法连接设备，当前显示上次同步的本地缓存。
                {connecting
                  ? '正在尝试重新连接...'
                  : reconnectAttempt > 0
                    ? `自动重试中（第 ${reconnectAttempt} 次）`
                    : '将自动重连'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void retryConnection()}
              disabled={connecting}
            >
              {connecting ? '重连中...' : '立即重试'}
            </button>
          </div>
        ) : null}

        <main className="content-scroll">{children}</main>
      </div>
    </div>
  )
}
