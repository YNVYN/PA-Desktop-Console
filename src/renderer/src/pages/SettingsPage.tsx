import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import {
  CheckCircle2,
  Database,
  ExternalLink,
  HardDrive,
  Info,
  KeyRound,
  LayoutGrid,
  LayoutTemplate,
  RotateCcw,
  PanelsTopLeft,
  Save,
  ShieldCheck,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import type { DatasetName } from '@shared/types'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { API_DOCS_URL, DATASET_LABELS } from '../lib/constants'
import { formatDateTime, timeAgo } from '../lib/format'
import { Badge, Button, Checkbox, Field, Modal, Notice, PageHeader, SearchInput, TextInput } from '../components/ui'
import { SshCommandsCard } from '../components/SshCommandsCard'
import { ProxySettingsCard } from '../components/ProxySettingsCard'
import { UpdateSettingsCard } from '../components/UpdateSettingsCard'
import {
  DASHBOARD_CARD_IDS,
  DEFAULT_DASHBOARD_PREFERENCES,
  type DashboardCardId
} from '../lib/dashboardPreferences'
import { getHomeShortcutCatalog } from '../lib/homeShortcuts'

const DASHBOARD_CARD_OPTIONS: Array<{ id: DashboardCardId; label: string }> = [
  { id: 'securityRules', label: '安全策略' },
  { id: 'natRules', label: 'NAT 策略' },
  { id: 'addresses', label: '地址对象' },
  { id: 'addressGroups', label: '地址组' },
  { id: 'services', label: '服务对象' },
  { id: 'serviceGroups', label: '服务组' },
  { id: 'tags', label: '标签' }
]

const CACHE_DATASETS: DatasetName[] = [
  'info',
  'securityRules',
  'natRules',
  'addresses',
  'addressGroups',
  'services',
  'serviceGroups',
  'tags',
  'zones',
  'interfaces'
]

export function SettingsPage(): JSX.Element {
  const {
    appVersion,
    language,
    setLanguage,
    session,
    snapshot,
    updatedAt,
    pendingEdits,
    offline,
    defaultUiStyle,
    setDefaultUiStyle,
    dashboardPrefs,
    setDashboardPrefs,
    notify,
    confirm,
    updateProfileSettings,
    forgetKey,
    updateSessionProfile,
    removeCurrentDevice,
    clearLocalCache,
    lastSync
  } = useApp()
  const [label, setLabel] = useState(session.label)
  const [vsys, setVsys] = useState(session.vsys)
  const [tlsVerify, setTlsVerify] = useState(session.tlsVerify)
  const [timeoutSeconds, setTimeoutSeconds] = useState(
    String(Math.round(session.timeoutMs / 1000))
  )
  const [retries, setRetries] = useState(String(session.retries))
  const [saving, setSaving] = useState(false)
  const [shortcutPickerOpen, setShortcutPickerOpen] = useState(false)
  const [shortcutQuery, setShortcutQuery] = useState('')
  const [clearingWebUiCredential, setClearingWebUiCredential] = useState(false)
  const shortcutCatalog = useMemo(() => getHomeShortcutCatalog(), [])

  const saveProfile = async (): Promise<void> => {
    setSaving(true)
    try {
      const vsysChanged = vsys.trim() !== session.vsys
      const timeoutSec = Number(timeoutSeconds)
      const retryCount = Number(retries)
      if (!Number.isInteger(timeoutSec) || timeoutSec < 5 || timeoutSec > 120) {
        throw new Error('请求超时必须是 5-120 之间的整数秒')
      }
      if (!Number.isInteger(retryCount) || retryCount < 0 || retryCount > 5) {
        throw new Error('重试次数必须是 0-5 之间的整数')
      }
      await updateProfileSettings({
        label: label.trim(),
        vsys: vsys.trim(),
        tlsVerify,
        timeoutMs: timeoutSec * 1000,
        retries: retryCount
      })
      notify('设备设置已保存', 'success')
      if (vsysChanged) {
        notify('vsys 已变更，本地缓存已重置，请刷新数据', 'info')
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存设备设置失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  const clearCache = async (): Promise<void> => {
    const ok = await confirm({
      title: '清除本地缓存',
      message: '确定清除此设备在本客户端保存的配置缓存吗？',
      details: [
        '不会影响防火墙上的候选配置或运行配置。',
        "清除后需刷新以重新读取设备。",
        '保存的 API 密钥仍会保留。'
      ],
      confirmLabel: '清除',
      danger: true
    })
    if (!ok) return
    try {
      await clearLocalCache()
      notify('已清除本地缓存', 'success')
    } catch (err) {
      notify(err instanceof Error ? err.message : '清除缓存失败', 'error')
    }
  }

  const forgetSavedKey = async (): Promise<void> => {
    const ok = await confirm({
      title: '忘记 API 密钥',
      message: '确定删除本地保存的 API 密钥吗？',
      details: ["当前会话仍可使用；下次登录需重新输入。"],
      confirmLabel: '忘记密钥',
      danger: true
    })
    if (!ok) return
    try {
      await forgetKey()
      notify('已忘记保存的 API 密钥', 'success')
    } catch (err) {
      notify(err instanceof Error ? err.message : '操作失败', 'error')
    }
  }

  const clearSavedWebUiCredential = async (): Promise<void> => {
    const ok = await confirm({
      title: '清除 Web UI 登录凭据',
      message: '确定删除本地保存的原版 Web UI 账号密码吗？',
      details: ['清除后，原版 Web UI 登录页不再自动填充账号密码。', '当前已打开的 Web UI 会话仍可继续使用。'],
      confirmLabel: '清除凭据',
      danger: true
    })
    if (!ok) return
    setClearingWebUiCredential(true)
    try {
      const profile = await unwrap(window.pa.clearWebUiCredentials())
      updateSessionProfile(profile)
      notify('已清除保存的 Web UI 登录凭据', 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    } finally {
      setClearingWebUiCredential(false)
    }
  }

  const removeDevice = async (): Promise<void> => {
    const ok = await confirm({
      title: '移除设备',
      message: `确定移除设备“${session.label}”吗？`,
      details: ["删除本客户端保存的配置、缓存与 API 密钥。", '不会修改防火墙上的任何配置。'],
      confirmLabel: '移除设备',
      danger: true
    })
    if (!ok) return
    try {
      await removeCurrentDevice()
    } catch (err) {
      notify(err instanceof Error ? err.message : '移除设备失败', 'error')
    }
  }

  const toggleDashboardCard = (id: DashboardCardId, checked: boolean): void => {
    const selected = new Set(dashboardPrefs.cards)
    if (checked) selected.add(id)
    else selected.delete(id)
    setDashboardPrefs({
      cards: DASHBOARD_CARD_IDS.filter((cardId) => selected.has(cardId)),
      shortcuts: dashboardPrefs.shortcuts
    })
  }

  const toggleShortcut = (id: string, checked: boolean): void => {
    const selected = new Set(dashboardPrefs.shortcuts)
    if (checked) selected.add(id)
    else selected.delete(id)
    setDashboardPrefs({
      cards: dashboardPrefs.cards,
      shortcuts: shortcutCatalog.filter((item) => selected.has(item.id)).map((item) => item.id)
    })
  }

  const clearShortcuts = (): void => {
    setDashboardPrefs({ cards: dashboardPrefs.cards, shortcuts: [] })
  }

  const resetDashboardPreferences = (): void => {
    setDashboardPrefs(DEFAULT_DASHBOARD_PREFERENCES)
  }

  const shortcutTitle = (item: (typeof shortcutCatalog)[number]): string =>
    language === 'en' ? item.title : item.titleZh
  const shortcutPath = (item: (typeof shortcutCatalog)[number]): string =>
    language === 'en' ? item.path : item.pathZh

  const selectedShortcuts = useMemo(() => {
    const selected = new Set(dashboardPrefs.shortcuts)
    return shortcutCatalog.filter((item) => selected.has(item.id))
  }, [dashboardPrefs.shortcuts, shortcutCatalog])

  const filteredShortcutCatalog = useMemo(() => {
    const needle = shortcutQuery.trim().toLowerCase()
    if (!needle) return shortcutCatalog
    return shortcutCatalog.filter((item) =>
      [item.title, item.titleZh, item.path, item.pathZh, item.id]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [shortcutCatalog, shortcutQuery])

  const shortcutGroups = useMemo(() => {
    const groups: Array<{
      id: string
      title: string
      items: typeof shortcutCatalog
    }> = []
    for (const item of filteredShortcutCatalog) {
      let group = groups.find((entry) => entry.id === item.groupId)
      if (!group) {
        group = {
          id: item.groupId,
          title: language === 'en' ? item.groupTitle : item.groupTitleZh,
          items: []
        }
        groups.push(group)
      }
      group.items.push(item)
    }
    return groups
  }, [filteredShortcutCatalog, language])

  const openDocs = async (): Promise<void> => {
    const result = await window.pa.openExternal(API_DOCS_URL)
    if (!result.ok) notify(result.error.message, 'error')
  }

  return (
    <div className="page settings-page">
      <PageHeader
        eyebrow="系统"
        title="PA Desktop Console 设置"
        description="界面风格、连接、SSH 命令、密钥、缓存与客户端信息。"
      />

      <div className="settings-grid">
        <section className="card settings-card">
          <div className="card-heading">
            <div>
              <h3>界面与启动</h3>
              <p>选择每次打开应用时默认进入的界面风格。</p>
            </div>
            <LayoutTemplate size={20} />
          </div>
          <div className="style-choice-grid" role="radiogroup" aria-label="启动默认界面风格">
            <button
              type="button"
              role="radio"
              aria-checked={defaultUiStyle === 'console'}
              className={`style-choice ${defaultUiStyle === 'console' ? 'is-selected' : ''}`}
              onClick={() => setDefaultUiStyle('console')}
            >
              <span className="style-choice-preview style-choice-preview-native" aria-hidden="true">
                <span className="style-choice-sidebar" />
                <span className="style-choice-main" />
              </span>
              <span className="style-choice-copy">
                <strong>原生风格</strong>
                <small>PA Desktop Console 原生界面，加载快，操作集中</small>
              </span>
              <span className="style-choice-radio" aria-hidden="true" />
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={defaultUiStyle === 'panos'}
              className={`style-choice ${defaultUiStyle === 'panos' ? 'is-selected' : ''}`}
              onClick={() => setDefaultUiStyle('panos')}
            >
              <span className="style-choice-preview style-choice-preview-panos" aria-hidden="true">
                <span className="style-choice-preview-top" />
                <span className="style-choice-preview-body" />
              </span>
              <span className="style-choice-copy">
                <strong>经典风格</strong>
                <small>沿用 WebUI 布局与外观，适合熟悉 PAN-OS 的管理员</small>
              </span>
              <span className="style-choice-radio" aria-hidden="true" />
            </button>
          </div>
          <div className="settings-hint">
            默认风格将在下次启动应用时生效；当前界面不会立即切换。
          </div>
        </section>

        <section className="card settings-card">
          <div className="card-heading">
            <div>
              <h3>首页展示</h3>
              <p>选择设备概览显示的数据卡片与快捷入口；全部配置页面均可加入快捷入口。</p>
            </div>
            <LayoutGrid size={20} />
          </div>
          <div className="dashboard-pref-group">
            <div className="dashboard-pref-title">数据概览卡片</div>
            <div className="dashboard-pref-options">
              {DASHBOARD_CARD_OPTIONS.map((option) => (
                <Checkbox
                  key={option.id}
                  checked={dashboardPrefs.cards.includes(option.id)}
                  onChange={(event) => toggleDashboardCard(option.id, event.target.checked)}
                  label={option.label}
                />
              ))}
            </div>
          </div>
          <div className="dashboard-pref-group">
            <div className="dashboard-pref-heading">
              <div>
                <div className="dashboard-pref-title">快捷入口</div>
                <span className="dashboard-pref-subtitle">
                  全部 {shortcutCatalog.length} 个配置页面均可加入首页
                </span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                icon={<LayoutGrid size={14} />}
                onClick={() => setShortcutPickerOpen(true)}
              >
                选择快捷入口
              </Button>
            </div>
            <div className="dashboard-shortcut-summary">
              {selectedShortcuts.length > 0 ? (
                <div className="dashboard-shortcut-chips">
                  {selectedShortcuts.slice(0, 8).map((item) => (
                    <span className="dashboard-shortcut-chip" key={item.id}>
                      {shortcutTitle(item)}
                    </span>
                  ))}
                  {selectedShortcuts.length > 8 ? (
                    <span className="dashboard-shortcut-chip is-more">
                      +{selectedShortcuts.length - 8}
                    </span>
                  ) : null}
                </div>
              ) : (
                <span className="dashboard-pref-empty-text">尚未选择快捷入口。</span>
              )}
              <span className="dashboard-pref-count">
                已选 {selectedShortcuts.length} / {shortcutCatalog.length}
              </span>
            </div>
          </div>
          <div className="settings-actions">
            <Button
              variant="secondary"
              icon={<RotateCcw size={15} />}
              onClick={resetDashboardPreferences}
            >
              恢复默认
            </Button>
          </div>
          <div className="settings-hint">
            取消勾选即可隐藏；更改立即应用到设备概览。
          </div>
        </section>

        <section className="card settings-card">
          <div className="card-heading">
            <div>
              <h3>设备连接</h3>
              <p>当前设备：{session.host}:{session.port} · {session.username}</p>
            </div>
            <Badge tone={offline ? 'amber' : 'green'}>{offline ? '离线' : '已连接'}</Badge>
          </div>
          <div className="form-grid-2">
            <Field label="设备名称" hint="仅作为本客户端内的显示名称。">
              <TextInput value={label} onChange={(event) => setLabel(event.target.value)} maxLength={80} />
            </Field>
            <Field label="vsys" hint="单 vsys 通常为 vsys1；切换后重置缓存。">
              <TextInput
                value={vsys}
                onChange={(event) => setVsys(event.target.value)}
                spellCheck={false}
              />
            </Field>
          </div>
          <div className="form-grid-2">
            <Field
              label="请求超时（秒）"
              hint="单次请求超时；弱网建议 30–60 秒。"
            >
              <TextInput
                value={timeoutSeconds}
                onChange={(event) => setTimeoutSeconds(event.target.value.replace(/[^\d]/g, ''))}
                inputMode="numeric"
                aria-label="请求超时秒数"
              />
            </Field>
            <Field
              label="失败重试次数"
              hint="仅对读取和幂等写入自动重试；0 表示关闭。"
            >
              <TextInput
                value={retries}
                onChange={(event) => setRetries(event.target.value.replace(/[^\d]/g, ''))}
                inputMode="numeric"
                aria-label="失败重试次数"
              />
            </Field>
          </div>
          <Notice tone="info">
            读取与幂等写入自动重试；创建先核对设备；提交任务断网后续轮询。</Notice>
          <div className="settings-checks">
            <Checkbox
              checked={tlsVerify}
              onChange={(event) => setTlsVerify(event.target.checked)}
              label="校验 TLS 证书"
            />
            <span className="settings-hint">
              PA 默认使用自签名证书；保持关闭。开启前请安装受信任证书。</span>
          </div>
          {!tlsVerify ? (
            <Notice tone="warning">
              未校验 TLS 证书；仅建议在受信任网络中使用。</Notice>
          ) : null}
          <div className="settings-actions">
            <Button variant="primary" icon={<Save size={16} />} loading={saving} onClick={() => void saveProfile()}>
              保存设备设置
            </Button>
          </div>
        </section>

        <section className="card settings-card">
          <div className="card-heading">
            <div>
              <h3>API 密钥与安全</h3>
              <p>用户名和密码仅用于获取 API 密钥；管理员密码默认不保存，除非在登录时勾选保存加密 Web UI 凭据。</p>
            </div>
            <KeyRound size={20} />
          </div>
          <div className="security-status">
            {session.hasSavedKey ? (
              <CheckCircle2 size={20} />
            ) : (
              <Info size={20} />
            )}
            <div>
              <strong>{session.hasSavedKey ? '已保存加密 API 密钥' : '未保存 API 密钥'}</strong>
              <p>
                {session.hasSavedKey
                  ? "使用 Windows DPAPI（Electron safeStorage）加密存储。"
                  : '退出后需要重新输入密码才能登录。'}
              </p>
            </div>
          </div>
          <div className="settings-actions">
            <Button
              variant="secondary"
              icon={<Trash2 size={16} />}
              onClick={() => void forgetSavedKey()}
              disabled={!session.hasSavedKey}
            >
              忘记已保存的密钥
            </Button>
          </div>
          <div className="security-tip">
            <ShieldCheck size={16} />
            API 密钥直达防火墙 /api/，不经过云端。同一管理员可同时持有多把有效 API 密钥；
            再次用密码登录并获取新密钥，不会使本应用已保存的密钥失效。</div>
        </section>

        <section className="card settings-card">
          <div className="card-heading">
            <div>
              <h3>原版 Web UI 登录凭据</h3>
              <p>用于原版 Web UI 登录页的账号密码自动填充，使用系统加密存储。</p>
            </div>
            <PanelsTopLeft size={20} />
          </div>
          <div className="security-status">
            {session.hasSavedWebUiCredential ? <CheckCircle2 size={20} /> : <Info size={20} />}
            <div>
              <strong>{session.hasSavedWebUiCredential ? '已保存 Web UI 账号密码' : '未保存 Web UI 账号密码'}</strong>
              <p>
                {session.hasSavedWebUiCredential
                  ? '使用 Windows DPAPI（Electron safeStorage）加密保存，仅在主进程解密用于登录页填充。'
                  : '在登录页或原版 Web UI 顶部勾选“保存加密 Web UI 账号密码”即可启用自动填充。'}
              </p>
            </div>
          </div>
          <div className="settings-actions">
            <Button
              variant="secondary"
              icon={<Trash2 size={16} />}
              onClick={() => void clearSavedWebUiCredential()}
              disabled={!session.hasSavedWebUiCredential || clearingWebUiCredential}
            >
              清除 Web UI 凭据
            </Button>
          </div>
          <div className="security-tip">
            <ShieldCheck size={16} />
            凭据不会发送到渲染进程、不会写入日志；清除后可在下次登录时重新保存。
          </div>
        </section>

        <ProxySettingsCard />

        <SshCommandsCard />

        <UpdateSettingsCard />

        <section className="card settings-card">
          <div className="card-heading">
            <div>
              <h3>本地缓存</h3>
              <p>离线或网络缓慢时优先展示上次同步的数据。</p>
            </div>
            <Database size={20} />
          </div>
          <div className="cache-summary">
            <div>
              <span>最近同步</span>
              <strong>{formatDateTime(lastSync)}</strong>
              <small>{timeAgo(lastSync)}</small>
            </div>
            <div>
              <span>本地待提交记录</span>
              <strong>{pendingEdits.length} 项</strong>
              <small>仅当前客户端记录</small>
            </div>
          </div>
          <div className="cache-dataset-grid">
            {CACHE_DATASETS.map((dataset) => {
              const loaded = Boolean(updatedAt[dataset])
              let count: number | undefined
              if (dataset !== 'info' && dataset !== 'interfaces') {
                const value = snapshot[dataset]
                if (Array.isArray(value)) count = value.length
              }
              return (
                <div className={`cache-dataset ${loaded ? 'is-loaded' : ''}`} key={dataset}>
                  <span>{DATASET_LABELS[dataset]}</span>
                  <strong>{dataset === 'info' ? '系统信息' : count !== undefined ? `${count} 条` : loaded ? '已同步' : '未同步'}</strong>
                  <small>{loaded ? timeAgo(updatedAt[dataset]) : '—'}</small>
                </div>
              )
            })}
          </div>
          <div className="settings-actions">
            <Button variant="secondary" icon={<Trash2 size={16} />} onClick={() => void clearCache()}>
              清除本地缓存
            </Button>
          </div>
        </section>

        <section className="card settings-card">
          <div className="card-heading">
            <div>
              <h3>关于 PA Desktop Console</h3>
              <p>Windows 桌面客户端 · PAN-OS XML API</p>
            </div>
            <HardDrive size={20} />
          </div>
          <div className="about-list">
            <div>
              <span>界面语言</span>
              <div className="language-switch" role="group" aria-label="界面语言">
                <button
                  type="button"
                  className={language === 'zh-CN' ? 'is-active' : ''}
                  aria-pressed={language === 'zh-CN'}
                  onClick={() => setLanguage('zh-CN')}
                >
                  简体中文
                </button>
                <button
                  type="button"
                  className={language === 'en' ? 'is-active' : ''}
                  aria-pressed={language === 'en'}
                  onClick={() => setLanguage('en')}
                >
                  English
                </button>
              </div>
            </div>
            <div>
              <span>客户端版本</span>
              <strong>v{appVersion}</strong>
            </div>
            <div>
              <span>API 类型</span>
              <strong>PAN-OS XML API (HTTPS /api/)</strong>
            </div>
            <div>
              <span>目标设备</span>
              <strong>{snapshot.info?.model || '—'} · PAN-OS {snapshot.info?.swVersion || '—'}</strong>
            </div>
            <div>
              <span>许可证</span>
              <strong>GPL-3.0-only</strong>
            </div>
          </div>
          <div className="settings-actions">
            <Button variant="secondary" icon={<ExternalLink size={16} />} onClick={() => void openDocs()}>
              查看官方 API 文档
            </Button>
          </div>
          <div className="about-disclaimer">
            <TriangleAlert size={15} />
            <div>
              第三方工具，非 Palo Alto Networks 官方产品。GPL-3.0-only 许可，不提供担保。</div>
          </div>
        </section>

        <section className="card settings-card danger-card">
          <div className="card-heading">
            <div>
              <h3>移除当前设备</h3>
              <p>只删除本客户端保存的信息，不会改动防火墙配置。</p>
            </div>
            <Trash2 size={20} />
          </div>
          <div className="settings-actions">
            <Button variant="danger" icon={<Trash2 size={16} />} onClick={() => void removeDevice()}>
              移除设备并退出
            </Button>
          </div>
        </section>
      </div>

      <Modal
        open={shortcutPickerOpen}
        title="选择首页快捷入口"
        width={760}
        onClose={() => setShortcutPickerOpen(false)}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={clearShortcuts}
              disabled={selectedShortcuts.length === 0}
            >
              清空选择
            </Button>
            <Button
              variant="secondary"
              icon={<RotateCcw size={14} />}
              onClick={() => setDashboardPrefs(DEFAULT_DASHBOARD_PREFERENCES)}
            >
              恢复默认
            </Button>
            <Button variant="primary" onClick={() => setShortcutPickerOpen(false)}>
              完成
            </Button>
          </>
        }
      >
        <div className="shortcut-picker">
          <div className="shortcut-picker-toolbar">
            <SearchInput
              value={shortcutQuery}
              onChange={setShortcutQuery}
              placeholder="搜索配置页面名称或路径..."
            />
            <span className="shortcut-picker-count">
              已选 {selectedShortcuts.length} / {shortcutCatalog.length}
            </span>
          </div>
          <div className="shortcut-picker-body">
            {shortcutGroups.length === 0 ? (
              <div className="shortcut-picker-empty">没有匹配的配置页面。</div>
            ) : (
              shortcutGroups.map((group) => (
                <section className="shortcut-picker-group" key={group.id}>
                  <div className="shortcut-picker-group-title">
                    {group.title}
                    <span>{group.items.length}</span>
                  </div>
                  <div className="shortcut-picker-grid">
                    {group.items.map((item) => (
                      <Checkbox
                        key={item.id}
                        checked={dashboardPrefs.shortcuts.includes(item.id)}
                        onChange={(event) => toggleShortcut(item.id, event.target.checked)}
                        label={`${shortcutTitle(item)} · ${shortcutPath(item)}`}
                        className="shortcut-picker-option"
                      />
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        </div>
      </Modal>
    </div>
  )
}
