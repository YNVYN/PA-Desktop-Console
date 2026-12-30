import type { JSX } from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { DeviceSystemSettings } from '@shared/types'
import { RefreshCw, Save } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  Button,
  DatalistInput,
  Field,
  Notice,
  PageHeader,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'

const EMPTY_SETTINGS: DeviceSystemSettings = {
  hostname: '',
  domain: '',
  timezone: '',
  locale: '',
  loginBanner: '',
  dnsPrimary: '',
  dnsSecondary: '',
  ntpPrimary: '',
  ntpSecondary: ''
}

const TIMEZONE_SUGGESTIONS = [
  'Asia/Hong_Kong',
  'Asia/Shanghai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'US/Pacific',
  'US/Eastern',
  'Europe/London',
  'UTC'
]

export function DeviceSettingsPage(): JSX.Element {
  const { offline, notify, bumpActivities } = useApp()
  const [settings, setSettings] = useState<DeviceSystemSettings>(EMPTY_SETTINGS)
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      setSettings(await unwrap(window.pa.getDeviceSettings()))
      setLoaded(true)
    } catch (err) {
      setLoaded(false)
      setError(messageOf(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const setField = <K extends keyof DeviceSystemSettings>(key: K, value: DeviceSystemSettings[K]): void => {
    setSettings((current) => ({ ...current, [key]: value }))
  }

  const save = async (): Promise<void> => {
    setError('')
    if (!settings.timezone.trim()) {
      setError("时区不能为空，例如 Asia/Hong_Kong。")
      return
    }
    setSaving(true)
    try {
      const updated = await unwrap(window.pa.updateDeviceSettings(settings))
      setSettings(updated)
      notify('设备系统设置已保存到候选配置', 'success')
      bumpActivities()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page device-settings-page">
      <PageHeader
        eyebrow="设备 / 设置"
        title="设备设置"
        description="通过 XML API 修改设备系统设置；提交后生效。"
        actions={
          <div className="config-page-actions">
            <Button
              variant="secondary"
              icon={<RefreshCw size={16} />}
              onClick={() => void load()}
              disabled={loading || offline}
            >
              刷新
            </Button>
            <Button
              variant="primary"
              icon={<Save size={16} />}
              loading={saving}
              onClick={() => void save()}
              disabled={offline || loading || !loaded}
            >
              保存系统设置
            </Button>
          </div>
        }
      />

      <Notice tone="warning">
        主机名与接口设置可能影响管理访问，请确保具备带外管理。</Notice>

      {error ? <Notice tone="danger">{error}</Notice> : null}

      {loading ? (
        <div className="panel">
          <SkeletonRows rows={8} />
        </div>
      ) : (
        <div className="device-settings-grid">
          <section className="card settings-card">
            <div className="card-heading">
              <div>
                <h3>基本设置</h3>
                <p>主机名、域名、时区和登录横幅。</p>
              </div>
            </div>
            <div className="form-grid-2">
              <Field label="主机名" hint="最多 63 个字符；只允许字母、数字和连字符。">
                <TextInput
                  value={settings.hostname}
                  onChange={(event) => setField('hostname', event.target.value)}
                  placeholder="例如：pa-edge-01"
                  disabled={saving || offline}
                  spellCheck={false}
                />
              </Field>
              <Field label="域名" hint="可选 DNS 域名后缀，例如 corp.example.com。">
                <TextInput
                  value={settings.domain}
                  onChange={(event) => setField('domain', event.target.value)}
                  placeholder="corp.example.com"
                  disabled={saving || offline}
                  spellCheck={false}
                />
              </Field>
            </div>
            <Field
              label="时区"
              required
              hint="使用 IANA 时区名称，输入框提供常用选项。"
            >
              <DatalistInput
                listId="pa-device-timezone-list"
                options={TIMEZONE_SUGGESTIONS}
                value={settings.timezone}
                onChange={(event) => setField('timezone', event.target.value)}
                placeholder="Asia/Hong_Kong"
                disabled={saving || offline}
                spellCheck={false}
              />
            </Field>
            <Field label="登录横幅" hint="登录页提示文字，最多 1024 个字符。">
              <Textarea
                value={settings.loginBanner}
                onChange={(event) => setField('loginBanner', event.target.value)}
                placeholder="可选，例如：仅限授权管理员访问"
                rows={3}
                maxLength={1024}
                disabled={saving || offline}
              />
            </Field>
          </section>

          <section className="card settings-card">
            <div className="card-heading">
              <div>
                <h3>DNS 服务器</h3>
                <p>用于域名解析的 DNS 服务器。</p>
              </div>
            </div>
            <Field label="首选 DNS" hint="IPv4 地址或主机名。留空表示清除该字段。">
              <TextInput
                value={settings.dnsPrimary}
                onChange={(event) => setField('dnsPrimary', event.target.value)}
                placeholder="例如：8.8.8.8"
                disabled={saving || offline}
                spellCheck={false}
              />
            </Field>
            <Field label="备用 DNS">
              <TextInput
                value={settings.dnsSecondary}
                onChange={(event) => setField('dnsSecondary', event.target.value)}
                placeholder="可选"
                disabled={saving || offline}
                spellCheck={false}
              />
            </Field>
            <Notice tone="info">仅更新 DNS 服务器，其他 DNS 配置保持不变。</Notice>
          </section>

          <section className="card settings-card">
            <div className="card-heading">
              <div>
                <h3>NTP 服务器</h3>
                <p>用于时间同步的 NTP 服务器。</p>
              </div>
            </div>
            <Field label="首选 NTP 服务器" hint="IP 地址或主机名。留空表示清除。">
              <TextInput
                value={settings.ntpPrimary}
                onChange={(event) => setField('ntpPrimary', event.target.value)}
                placeholder="例如：pool.ntp.org"
                disabled={saving || offline}
                spellCheck={false}
              />
            </Field>
            <Field label="备用 NTP 服务器">
              <TextInput
                value={settings.ntpSecondary}
                onChange={(event) => setField('ntpSecondary', event.target.value)}
                placeholder="可选"
                disabled={saving || offline}
                spellCheck={false}
              />
            </Field>
            <Notice tone="info">仅更新主/备 NTP 服务器，其他字段保持不变。</Notice>
          </section>
        </div>
      )}
    </div>
  )
}
