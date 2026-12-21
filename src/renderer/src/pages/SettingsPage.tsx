import type { JSX } from 'react'
import { useState } from 'react'
import {
  CheckCircle2,
  Database,
  ExternalLink,
  HardDrive,
  Info,
  KeyRound,
  Save,
  ShieldCheck,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import type { DatasetName } from '@shared/types'
import { useApp } from '../lib/app-context'
import { API_DOCS_URL, DATASET_LABELS } from '../lib/constants'
import { formatDateTime, timeAgo } from '../lib/format'
import { Badge, Button, Checkbox, Field, Notice, PageHeader, TextInput } from '../components/ui'
import { SshCommandsCard } from '../components/SshCommandsCard'
import { ProxySettingsCard } from '../components/ProxySettingsCard'
import { UpdateSettingsCard } from '../components/UpdateSettingsCard'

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
    notify,
    confirm,
    updateProfileSettings,
    forgetKey,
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

  const openDocs = async (): Promise<void> => {
    const result = await window.pa.openExternal(API_DOCS_URL)
    if (!result.ok) notify(result.error.message, 'error')
  }

  return (
    <div className="page settings-page">
      <PageHeader
        eyebrow="系统"
        title="PA Console 设置"
        description="连接、SSH 命令、密钥、缓存与客户端信息。"
      />

      <div className="settings-grid">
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
              <p>管理员密码不保存；SSH 凭据可单独加密保存。</p>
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
            API 密钥直达防火墙 /api/，不经过云端。</div>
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
              <h3>关于 PA Console</h3>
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
    </div>
  )
}
