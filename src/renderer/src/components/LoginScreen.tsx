import type * as React from 'react'
import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import type { ApiKeyLoginRequest, Language, LoginRequest, ProfileSummary } from '@shared/types'
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  Loader2,
  LockKeyhole,
  Server,
  ShieldCheck
} from 'lucide-react'
import { messageOf } from '../lib/api'
import appLogo from '../assets/images/app-logo.png'

interface LoginScreenProps {
  profiles: ProfileSummary[]
  initialProfileId: string | null
  initialError?: string | null
  onLogin: (request: LoginRequest) => Promise<void>
  onLoginWithApiKey: (request: ApiKeyLoginRequest) => Promise<void>
  onConnectSaved: (profileId: string) => Promise<void>
  language: Language
  onLanguageChange: (language: Language) => void
}

export function LoginScreen({
  profiles,
  initialProfileId,
  initialError,
  onLogin,
  onLoginWithApiKey,
  onConnectSaved,
  language,
  onLanguageChange
}: LoginScreenProps): JSX.Element {
  const initial = profiles.find((profile) => profile.id === initialProfileId) ?? null
  const [selectedId, setSelectedId] = useState(initial?.id ?? '')
  const [host, setHost] = useState(initial?.host ?? '')
  const [port, setPort] = useState(String(initial?.port ?? 443))
  const [username, setUsername] = useState(initial?.username ?? '')
  const [password, setPassword] = useState('')
  const [tlsVerify, setTlsVerify] = useState(initial?.tlsVerify ?? false)
  const [rememberKey, setRememberKey] = useState(true)
  const [saveWebUiCredentials, setSaveWebUiCredentials] = useState(true)
  const [showPassword, setShowPassword] = useState(false)
  const [authMode, setAuthMode] = useState<'password' | 'apiKey'>('password')
  const [apiKey, setApiKey] = useState('')
  const [error, setError] = useState(initialError ?? '')
  const [busy, setBusy] = useState<'password' | 'apiKey' | 'saved' | null>(null)

  const selectedProfile = useMemo(
    () => profiles.find((profile) => profile.id === selectedId) ?? null,
    [profiles, selectedId]
  )

  useEffect(() => {
    if (initialError) setError(initialError)
  }, [initialError])

  const selectProfile = (id: string): void => {
    setSelectedId(id)
    setError('')
    const profile = profiles.find((item) => item.id === id)
    if (profile) {
      setHost(profile.host)
      setPort(String(profile.port))
      setUsername(profile.username)
      setTlsVerify(profile.tlsVerify)
      setPassword('')
      setApiKey('')
    } else {
      setHost('')
      setPort('443')
      setUsername('')
      setPassword('')
      setApiKey('')
      setTlsVerify(false)
    }
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setError('')
    if (authMode === 'apiKey') {
      setBusy('apiKey')
      try {
        await onLoginWithApiKey({
          host,
          port: Number(port),
          apiKey,
          username: username.trim() || undefined,
          tlsVerify,
          rememberKey,
          profileId: selectedProfile?.id,
          label: selectedProfile?.label
        })
      } catch (err) {
        setError(messageOf(err))
      } finally {
        setBusy(null)
      }
      return
    }
    setBusy('password')
    try {
      await onLogin({
        host,
        port: Number(port),
        username,
        password,
        tlsVerify,
        rememberKey,
        saveWebUiCredentials,
        profileId: selectedProfile?.id,
        label: selectedProfile?.label
      })
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(null)
    }
  }

  const connectSaved = async (): Promise<void> => {
    if (!selectedProfile) return
    setError('')
    setBusy('saved')
    try {
      await onConnectSaved(selectedProfile.id)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="login-screen">
      <div className="login-pattern" aria-hidden="true" />
      <button
        type="button"
        className="login-language-toggle"
        onClick={() => onLanguageChange(language === 'zh-CN' ? 'en' : 'zh-CN')}
        title={language === 'zh-CN' ? 'Switch to English' : '切换到简体中文'}
        aria-label={language === 'zh-CN' ? 'Switch to English' : '切换到简体中文'}
      >
        <Languages size={15} />
        <span>{language === 'zh-CN' ? 'English' : '简体中文'}</span>
      </button>
      <div className="login-column">
        <div className="login-card">
          <div className="login-brand">
            <img src={appLogo} alt="" className="login-app-logo" />
            <div className="login-brand-title">PA Desktop Console</div>
            <div className="login-brand-subtitle">防火墙桌面控制台 · 通过 PAN-OS XML API 管理设备</div>
          </div>

          <div className="login-auth-tabs" role="tablist" aria-label="登录方式">
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'password'}
              className={authMode === 'password' ? 'is-active' : ''}
              onClick={() => {
                setAuthMode('password')
                setError('')
              }}
            >
              账号密码
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'apiKey'}
              className={authMode === 'apiKey' ? 'is-active' : ''}
              onClick={() => {
                setAuthMode('apiKey')
                setError('')
              }}
            >
              API Key
            </button>
          </div>

          {profiles.length > 0 ? (
            <label className="login-profile-select">
              <span>设备配置</span>
              <select value={selectedId} onChange={(event) => selectProfile(event.target.value)}>
                <option value="">新建连接 / 手动输入</option>
                {profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.label} · {profile.host}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {selectedProfile?.hasSavedKey ? (
            <div className="login-saved-key">
              <div className="login-saved-key-text">
                <KeyRound size={16} />
                <span>此设备已保存加密的 API 密钥</span>
              </div>
              <button
                type="button"
                className="login-link-button"
                disabled={busy !== null}
                onClick={() => void connectSaved()}
              >
                {busy === 'saved' ? <Loader2 size={14} className="spin" /> : null}
                使用已保存密钥连接
              </button>
            </div>
          ) : null}

          <form className="login-form" onSubmit={(event) => void submit(event)}>
            <div className="login-row">
              <label className="login-field login-field-grow">
                <span>设备地址</span>
                <div className="login-input-wrap">
                  <Server size={16} />
                  <input
                    value={host}
                    onChange={(event) => setHost(event.target.value)}
                    placeholder="192.168.1.1 或 firewall.example.com"
                    autoFocus
                    spellCheck={false}
                    required
                  />
                </div>
              </label>
              <label className="login-field login-field-port">
                <span>端口</span>
                <div className="login-input-wrap">
                  <input
                    value={port}
                    onChange={(event) => setPort(event.target.value.replace(/[^\d]/g, ''))}
                    inputMode="numeric"
                    placeholder="443"
                    aria-label="端口"
                  />
                </div>
              </label>
            </div>

            <label className="login-field">
              <span>{authMode === 'apiKey' ? '管理员账号（可选）' : '管理员账号'}</span>
              <div className="login-input-wrap">
                <LockKeyhole size={16} />
                <input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  spellCheck={false}
                  placeholder={authMode === 'apiKey' ? '仅用于显示，可留空' : 'admin'}
                  required={authMode !== 'apiKey'}
                />
              </div>
            </label>

            {authMode === 'apiKey' ? (
              <label className="login-field">
                <span>API 密钥</span>
                <div className="login-input-wrap">
                  <KeyRound size={16} />
                  <input
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                    type={showPassword ? 'text' : 'password'}
                    placeholder="粘贴管理员 API Key"
                    autoComplete="off"
                    spellCheck={false}
                    required
                  />
                  <button
                    type="button"
                    className="login-password-toggle"
                    aria-label={showPassword ? '隐藏 API 密钥' : '显示 API 密钥'}
                    onClick={() => setShowPassword((value) => !value)}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                <span className="login-field-hint">
                  在设备 Web UI 的“管理”中生成。</span>
              </label>
            ) : (
              <label className="login-field">
                <span>密码</span>
                <div className="login-input-wrap">
                  <LockKeyhole size={16} />
                  <input
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    type={showPassword ? 'text' : 'password'}
                    placeholder="请输入管理员密码"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="login-password-toggle"
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    onClick={() => setShowPassword((value) => !value)}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>
            )}

            <div className="login-options">
              <label className="login-check">
                <input
                  type="checkbox"
                  checked={tlsVerify}
                  onChange={(event) => setTlsVerify(event.target.checked)}
                />
                <span className="login-check-box" />
                <span>
                  <ShieldCheck size={14} /> 校验 TLS 证书
                </span>
              </label>
              <label className="login-check">
                <input
                  type="checkbox"
                  checked={rememberKey}
                  onChange={(event) => setRememberKey(event.target.checked)}
                />
                <span className="login-check-box" />
                <span>保存加密 API 密钥</span>
              </label>
              {authMode === 'password' ? (
                <label className="login-check" title="仅用于原版 Web UI 登录页自动填充；使用系统加密存储。">
                  <input
                    type="checkbox"
                    checked={saveWebUiCredentials}
                    onChange={(event) => setSaveWebUiCredentials(event.target.checked)}
                  />
                  <span className="login-check-box" />
                  <span>保存加密 Web UI 账号密码</span>
                </label>
              ) : null}
            </div>

            {!tlsVerify ? (
              <div className="login-tls-hint">
                测试设备可关闭；生产环境请启用并安装受信任证书。</div>
            ) : null}

            {error ? (
              <div className="login-error" role="alert">
                {error}
              </div>
            ) : null}

            <button type="submit" className="login-submit" disabled={busy !== null}>
              {busy === 'password' || busy === 'apiKey' ? (
                <Loader2 size={18} className="spin" />
              ) : null}
              <span>
                {busy === 'password' || busy === 'apiKey'
                  ? '正在连接...'
                  : authMode === 'apiKey'
                    ? '使用 API Key 登录'
                    : '登录'}
              </span>
              {busy === null ? <ArrowRight size={17} /> : null}
            </button>
          </form>

          <div className="login-footer">
            {authMode === 'password'
              ? '账号密码用于向防火墙换取 API 密钥；勾选“保存加密 Web UI 账号密码”时还会加密保存，供原版 Web UI 自动填充。后续操作使用 API 密钥。'
              : '仅使用 API 密钥访问防火墙 /api/；无需输入管理员密码。'}
            <br />
            同一管理员可同时持有多把有效 API 密钥；重新获取新密钥不会使已保存密钥失效。
            密码修改、密钥被吊销或删除管理员账号后，需要重新登录。<br />
            API 密钥使用 Windows DPAPI 加密存储；非 Palo Alto Networks 官方产品。
          </div>
        </div>
      </div>
    </div>
  )
}
