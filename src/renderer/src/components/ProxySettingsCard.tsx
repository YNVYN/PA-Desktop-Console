import type { JSX } from 'react'
import { useCallback, useEffect, useState } from 'react'
import { Globe2, Save } from 'lucide-react'
import type { ProxyProtocol, ProxySettings } from '@shared/types'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { Badge, Button, Checkbox, Field, SelectInput, TextInput } from './ui'

export function ProxySettingsCard(): JSX.Element {
  const { notify } = useApp()
  const [settings, setSettings] = useState<ProxySettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [enabled, setEnabled] = useState(false)
  const [protocol, setProtocol] = useState<ProxyProtocol>('http')
  const [host, setHost] = useState('')
  const [port, setPort] = useState('8080')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [clearPassword, setClearPassword] = useState(false)
  const [verifyTls, setVerifyTls] = useState(true)
  const [useForApi, setUseForApi] = useState(true)
  const [useForSsh, setUseForSsh] = useState(true)
  const [useForWebUi, setUseForWebUi] = useState(true)
  const [useForUpdates, setUseForUpdates] = useState(true)

  const hydrate = useCallback((saved: ProxySettings): void => {
    setSettings(saved)
    setEnabled(saved.enabled)
    setProtocol(saved.protocol)
    setHost(saved.host)
    setPort(String(saved.port))
    setUsername(saved.username)
    setPassword('')
    setClearPassword(false)
    setVerifyTls(saved.verifyTls)
    setUseForApi(saved.useForApi)
    setUseForSsh(saved.useForSsh)
    setUseForWebUi(saved.useForWebUi)
    setUseForUpdates(saved.useForUpdates)
  }, [])

  useEffect(() => {
    let active = true
    void unwrap(window.pa.getProxySettings())
      .then((saved) => {
        if (active) hydrate(saved)
      })
      .catch((error: unknown) => {
        if (active) notify(messageOf(error), 'error')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [hydrate, notify])

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      const saved = await unwrap(
        window.pa.saveProxySettings({
          enabled,
          protocol,
          host: host.trim(),
          port: Number(port),
          username: username.trim(),
          ...(password ? { password } : {}),
          clearPassword: clearPassword && Boolean(settings?.hasPassword),
          verifyTls,
          useForApi,
          useForSsh,
          useForWebUi,
          useForUpdates
        })
      )
      hydrate(saved)
      notify('代理设置已保存', 'success')
    } catch (error) {
      notify(messageOf(error), 'error')
    } finally {
      setSaving(false)
    }
  }

  const disabled = loading || saving || !enabled

  return (
    <section className="card settings-card settings-card-wide proxy-settings-card">
      <div className="card-heading">
        <div>
          <h3>网络代理</h3>
          <p>支持 HTTP、HTTPS 与 SOCKS5，按用途分别启用。</p>
        </div>
        <Globe2 size={20} />
      </div>

      <div className="settings-checks">
        <Checkbox
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          disabled={loading || saving}
          label="启用代理"
        />
        <Badge tone={enabled ? 'green' : 'neutral'}>{enabled ? '已启用' : '未启用'}</Badge>
      </div>

      <div className="form-grid-2">
        <Field label="代理协议">
          <SelectInput
            value={protocol}
            onChange={(event) => setProtocol(event.target.value as ProxyProtocol)}
            disabled={disabled}
            aria-label="代理协议"
          >
            <option value="http">HTTP</option>
            <option value="https">HTTPS</option>
            <option value="socks5">SOCKS5</option>
          </SelectInput>
        </Field>
        <Field label="端口">
          <TextInput
            value={port}
            onChange={(event) => setPort(event.target.value.replace(/[^\d]/g, ''))}
            inputMode="numeric"
            maxLength={5}
            disabled={disabled}
            aria-label="代理端口"
          />
        </Field>
      </div>

      <Field label="代理服务器" hint="主机名或 IP，不含协议与端口。">
        <TextInput
          value={host}
          onChange={(event) => setHost(event.target.value)}
          placeholder="proxy.example.com"
          maxLength={255}
          spellCheck={false}
          autoComplete="off"
          disabled={disabled}
          aria-label="代理服务器"
        />
      </Field>

      <div className="form-grid-2">
        <Field label="用户名（可选）">
          <TextInput
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            maxLength={255}
            spellCheck={false}
            autoComplete="off"
            disabled={disabled}
            aria-label="代理用户名"
          />
        </Field>
        <Field
          label="密码（可选）"
          hint={settings?.hasPassword ? '已有保存的密码；留空保持不变。' : '使用系统安全存储加密保存。'}
        >
          <TextInput
            type="password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
              if (event.target.value) setClearPassword(false)
            }}
            maxLength={1024}
            autoComplete="new-password"
            placeholder={settings?.hasPassword ? '已保存' : ''}
            disabled={disabled || clearPassword}
            aria-label="代理密码"
          />
        </Field>
      </div>

      <div className="settings-checks">
        <Checkbox
          checked={verifyTls}
          onChange={(event) => setVerifyTls(event.target.checked)}
          disabled={disabled}
          label="校验代理 TLS 证书"
        />
        {settings?.hasPassword ? (
          <Checkbox
            checked={clearPassword}
            onChange={(event) => {
              setClearPassword(event.target.checked)
              if (event.target.checked) setPassword('')
            }}
            disabled={loading || saving}
            label="清除已保存的代理密码"
          />
        ) : null}
      </div>

      <div className="proxy-scope">
        <div className="proxy-scope-title">代理用途</div>
        <div className="proxy-scope-grid">
          <Checkbox
            checked={useForApi}
            onChange={(event) => setUseForApi(event.target.checked)}
            disabled={disabled}
            label="API 请求"
          />
          <Checkbox
            checked={useForSsh}
            onChange={(event) => setUseForSsh(event.target.checked)}
            disabled={disabled}
            label="SSH 连接"
          />
          <Checkbox
            checked={useForWebUi}
            onChange={(event) => setUseForWebUi(event.target.checked)}
            disabled={disabled}
            label="Web UI"
          />
          <Checkbox
            checked={useForUpdates}
            onChange={(event) => setUseForUpdates(event.target.checked)}
            disabled={disabled}
            label="应用更新"
          />
        </div>
        <div className="settings-hint">仅勾选的用途走代理。</div>
      </div>

      <div className="settings-actions">
        <Button
          variant="primary"
          icon={<Save size={16} />}
          loading={saving}
          disabled={loading}
          onClick={() => void save()}
        >
          保存代理设置
        </Button>
      </div>
    </section>
  )
}
