import type { JSX, ReactNode } from 'react'
import { useEffect, useState } from 'react'
import type { Language } from '@shared/types'
import {
  AppWindow,
  Boxes,
  Cable,
  CloudUpload,
  ExternalLink,
  Globe,
  History,
  Languages,
  Layers3,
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
  Braces,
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
import { ROUTE_TITLES } from './AppShell'
import { findWebUiPageByRoute, getMappedWebUiNavigationGroups, type WebUiNavNode } from '../lib/webuiConfig'
import mark from '../assets/images/panw-mark.png'

interface SidebarItem {
  route: Route
  zh: string
  en: string
  icon: JSX.Element
}

interface ClassicSection {
  key: string
  label: string
  routes: Route[]
  defaultRoute: Route
  items?: SidebarItem[]
}

const TOOL_ROUTES: Route[] = ['api', 'apiTools', 'ssh', 'commit', 'activity', 'settings']

export function PanosShell({ children }: { children: ReactNode }): JSX.Element {
  const {
    language,
    setLanguage,
    appVersion,
    session,
    snapshot,
    route,
    navigate,
    refresh,
    refreshing,
    offline,
    connecting,
    lastSync,
    pendingEdits,
    retryConnection,
    reconnectAttempt,
    enterWebUi,
    setUiStyle,
    logout
  } = useApp()
  const [toolsOpen, setToolsOpen] = useState(false)
  const [langOpen, setLangOpen] = useState(false)
  const [langDraft, setLangDraft] = useState<Language>(language)

  const pick = (zh: string, en: string): string => (language === 'en' ? en : zh)
  const hostname = snapshot.info?.hostname || session.label || 'PA Console'

  useEffect(() => {
    const webUiPage = findWebUiPageByRoute(route)
    const title = webUiPage
      ? language === 'en'
        ? webUiPage.title
        : webUiPage.titleZh
      : translateText(ROUTE_TITLES[route] ?? '')
    document.title = `PA Console · ${title}`
  }, [route, language])

  useEffect(() => {
    setToolsOpen(false)
  }, [route])

  useEffect(() => {
    if (!toolsOpen && !langOpen) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setToolsOpen(false)
        setLangOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toolsOpen, langOpen])

  const webUiGroups = getMappedWebUiNavigationGroups()
  const webUiClassicIcon = (id: string): JSX.Element => {
    if (id.startsWith('policies')) return <ShieldCheck size={15} />
    if (id.startsWith('objects')) return <Boxes size={15} />
    if (id.startsWith('network')) return <Network size={15} />
    if (id.startsWith('device')) return <Server size={15} />
    return <Braces size={15} />
  }
  const flattenWebUiClassic = (nodes: WebUiNavNode[]): SidebarItem[] => {
    const out: SidebarItem[] = []
    for (const node of nodes) {
      if (node.route) {
        out.push({
          route: node.route,
          zh: node.titleZh,
          en: node.title,
          icon: webUiClassicIcon(node.id)
        })
      }
      if (node.children.length > 0) out.push(...flattenWebUiClassic(node.children))
    }
    return out
  }
  const webUiSections: ClassicSection[] = webUiGroups
    .map((group): ClassicSection | null => {
      const items = flattenWebUiClassic(group.nodes)
      if (items.length === 0) return null
      return {
        key: group.id,
        label: group.title.toUpperCase(),
        routes: items.map((item) => item.route),
        defaultRoute: items[0].route,
        items
      }
    })
    .filter((section): section is ClassicSection => section !== null)

  const sections: ClassicSection[] = [
    { key: 'dashboard', label: 'DASHBOARD', routes: ['dashboard'], defaultRoute: 'dashboard' },
    { key: 'acc', label: 'ACC', routes: ['acc'], defaultRoute: 'acc' },
    { key: 'monitor', label: 'MONITOR', routes: ['logs'], defaultRoute: 'logs' },
    ...webUiSections
  ]

  const toolItems: Array<{ route: Route; zh: string; en: string; icon: JSX.Element }> = [
    { route: 'api', zh: 'API 工作台', en: 'API Workbench', icon: <SquareTerminal size={15} /> },
    { route: 'apiTools', zh: 'API 工具', en: 'API Tools', icon: <Wrench size={15} /> },
    { route: 'ssh', zh: 'SSH 终端', en: 'SSH Terminal', icon: <Terminal size={15} /> },
    { route: 'commit', zh: '提交变更', en: 'Commit Changes', icon: <CloudUpload size={15} /> },
    { route: 'activity', zh: '操作记录', en: 'Operation History', icon: <History size={15} /> },
    { route: 'settings', zh: 'PA Console 设置', en: 'PA Console Settings', icon: <Settings size={15} /> }
  ]

  const activeSection = sections.find((section) => section.routes.includes(route))
  const activeItems = activeSection?.items ?? []
  const toolsActive = TOOL_ROUTES.includes(route)

  const openLanguage = (): void => {
    setLangDraft(language)
    setLangOpen(true)
  }

  const applyLanguage = (): void => {
    setLanguage(langDraft)
    setLangOpen(false)
  }

  return (
    <div className="panos-shell">
      <header className="panos-header">
        <div className="panos-brand" title={`PA Console · ${session.host}`}>
          <img src={mark} alt="" className="panos-brand-mark" />
          <div className="panos-brand-text">
            <strong>{hostname}</strong>
            <span>PA Console · Classic</span>
          </div>
        </div>

        <nav
          className="panos-nav"
          aria-label={pick('经典风格主导航', 'Classic style main navigation')}
        >
          {sections.map((section) => {
            const active = Boolean(activeSection && activeSection.key === section.key)
            return (
              <button
                key={section.key}
                type="button"
                className={`panos-nav-link ${active ? 'is-active' : ''}`}
                onClick={() => navigate(section.defaultRoute)}
                aria-current={active ? 'page' : undefined}
              >
                {section.label}
              </button>
            )
          })}
        </nav>

        <div className="panos-header-actions">
          <button
            type="button"
            className="panos-commit-button"
            onClick={() => navigate('commit')}
            title={pick('提交候选配置', 'Commit candidate configuration')}
          >
            <CloudUpload size={15} />
            <span>{pick('提交', 'Commit')}</span>
            {pendingEdits.length > 0 ? (
              <span className="panos-commit-count">{pendingEdits.length > 999 ? '999+' : pendingEdits.length}</span>
            ) : null}
          </button>
          <button
            type="button"
            className="panos-icon-button"
            title={pick('刷新全部数据', 'Refresh all data')}
            aria-label={pick('刷新全部数据', 'Refresh all data')}
            onClick={() => void refresh()}
            disabled={refreshing}
          >
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
          </button>
          <div className="panos-tools" onMouseLeave={() => setToolsOpen(false)}>
            <button
              type="button"
              className={`panos-icon-button ${toolsActive ? 'is-active' : ''}`}
              title={pick('PA Console 工具', 'PA Console Tools')}
              aria-label={pick('PA Console 工具', 'PA Console Tools')}
              aria-haspopup="menu"
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen((open) => !open)}
            >
              <Wrench size={16} />
            </button>
            {toolsOpen ? (
              <div className="panos-tools-dropdown" role="menu">
                {toolItems.map((item) => (
                  <button
                    key={item.route}
                    type="button"
                    role="menuitem"
                    className={`panos-tools-item ${route === item.route ? 'is-active' : ''}`}
                    onClick={() => {
                      setToolsOpen(false)
                      navigate(item.route)
                    }}
                  >
                    <span className="panos-tools-icon">{item.icon}</span>
                    <span>{pick(item.zh, item.en)}</span>
                    {item.route === 'commit' && pendingEdits.length > 0 ? (
                      <span className="panos-tools-count">{pendingEdits.length}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="panos-subbar">
        <div className="panos-subbar-left">
          <div
            className={`panos-conn ${offline ? 'is-offline' : connecting ? 'is-connecting' : 'is-online'}`}
            title={
              offline
                ? pick('当前显示本地缓存，设备不可达', 'Showing local cache; the device is unreachable')
                : connecting
                  ? pick('正在验证与设备的连接', 'Verifying the device connection')
                  : `${pick('上次同步：', 'Last sync: ')}${timeAgo(lastSync)}`
            }
          >
            <span className="panos-conn-dot" />
            <span>{offline ? pick('离线', 'Offline') : connecting ? pick('连接中', 'Connecting') : pick('已连接', 'Connected')}</span>
          </div>
          <span className="panos-subbar-sep" />
          <span className="panos-device-chip" title={`${session.host}:${session.port}`}>
            <Server size={13} />
            <strong>{hostname}</strong>
            <small>{session.host}</small>
          </span>
          <span className="panos-os-chip">
            {snapshot.info?.model || 'PAN-OS'}
            {snapshot.info?.swVersion ? ` · PAN-OS ${snapshot.info.swVersion}` : ''}
            {` · PA Console v${appVersion}`}
          </span>
        </div>
        <div className="panos-subbar-right">
          <button
            type="button"
            className="panos-style-switch"
            title={pick(
              "返回 PA Console 原生样式",
              'Return to PA Console native style (same API data)'
            )}
            onClick={() => setUiStyle('console')}
          >
            <PanelsTopLeft size={14} />
            <span>{pick('PA Console 风格', 'PA Console Style')}</span>
          </button>
          <button
            type="button"
            className="panos-original-webui"
            title={pick(
              "打开原版 Web UI",
              'Open the device Original Web UI (separate Web login)'
            )}
            onClick={() => void enterWebUi()}
          >
            <ExternalLink size={14} />
            <span>{pick('原版 Web UI', 'Original Web UI')}</span>
          </button>
        </div>
      </div>

      {offline ? (
        <div className="offline-banner panos-offline-banner" role="status">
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
          <button type="button" onClick={() => void retryConnection()} disabled={connecting}>
            {connecting ? '重连中...' : '立即重试'}
          </button>
        </div>
      ) : null}

      <div className="panos-workspace">
        {activeItems.length > 0 ? (
          <aside
            className="panos-sidebar"
            aria-label={pick('经典风格分区导航', 'Classic style section navigation')}
          >
            {activeItems.map((item) => (
              <button
                key={item.route}
                type="button"
                className={`panos-sidebar-item ${route === item.route ? 'is-active' : ''}`}
                onClick={() => navigate(item.route)}
                aria-current={route === item.route ? 'page' : undefined}
              >
                <span className="panos-sidebar-icon">{item.icon}</span>
                <span>{pick(item.zh, item.en)}</span>
              </button>
            ))}
          </aside>
        ) : null}
        <main className="panos-content">{children}</main>
      </div>

      <footer className="panos-footer">
        <div className="panos-footer-left">
          <span className="panos-footer-admin">{session.username || 'admin'}</span>
          <span className="panos-footer-divider">|</span>
          <button type="button" className="panos-footer-link" onClick={() => void logout()}>
            {pick('注销', 'Logout')}
          </button>
          <span className="panos-footer-divider">|</span>
          <span>
            {pick('上次同步', 'Last sync')}: {timeAgo(lastSync)}
          </span>
        </div>
        <div className="panos-footer-right">
          <button
            type="button"
            className="panos-footer-link"
            onClick={() => navigate('commit')}
            title={pick('打开提交与任务页面', 'Open commit and tasks')}
          >
            {pick('任务', 'Tasks')}
            {pendingEdits.length > 0 ? ` (${pendingEdits.length})` : ''}
          </button>
          <span className="panos-footer-divider">|</span>
          <button type="button" className="panos-footer-link" onClick={openLanguage}>
            {pick('语言', 'Language')}
          </button>
          <span className="panos-footer-divider">|</span>
          <span className="panos-footer-brand">
            <img src={mark} alt="" />
            <span>PA Console</span>
          </span>
        </div>
      </footer>

      {langOpen ? (
        <div
          className="panos-language-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setLangOpen(false)
          }}
        >
          <div
            className="panos-language-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="panos-language-title"
          >
            <div className="panos-language-head">
              <span id="panos-language-title">{pick('语言首选项', 'Language Preference')}</span>
              <span className="panos-language-help" aria-hidden="true">
                ?
              </span>
            </div>
            <div className="panos-language-body">
              <div className="panos-language-note">
                {pick(
                  '更新语言偏好后界面会立即更新。',
                  'The interface updates immediately after changing the language preference.'
                )}
              </div>
              <div className="panos-language-row">
                <span className="panos-language-label">{pick('语言', 'Language')}</span>
                <div className="panos-language-select-wrap">
                  <Languages size={15} />
                  <select
                    value={langDraft}
                    onChange={(event) => setLangDraft(event.target.value === 'en' ? 'en' : 'zh-CN')}
                    aria-label={pick('语言', 'Language')}
                  >
                    <option value="en">English</option>
                    <option value="zh-CN">简体中文</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="panos-language-footer">
              <button type="button" className="panos-language-ok" onClick={applyLanguage}>
                {pick('确定', 'OK')}
              </button>
              <button
                type="button"
                className="panos-language-cancel"
                onClick={() => setLangOpen(false)}
              >
                {pick('取消', 'Cancel')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
