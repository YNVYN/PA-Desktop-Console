import type { JSX, MouseEvent as ReactMouseEvent } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Terminal as XTerminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import {
  Check,
  Cable,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Play,
  Search,
  Settings as SettingsIcon,
  Terminal,
  Trash2,
  X
} from 'lucide-react'
import type {
  SshCommandSnippet,
  SshConnectRequest,
  SshSavedCredentials,
  SshStatus
} from '@shared/types'
import { useApp } from '../lib/app-context'
import { SerialTerminalPanel } from '../components/SerialTerminalPanel'
import { messageOf, PaApiError, unwrap } from '../lib/api'
import {
  Badge,
  Button,
  Field,
  IconButton,
  PageHeader,
  SearchInput,
  TextInput
} from '../components/ui'

interface TerminalContextMenu {
  x: number
  y: number
  hasSelection: boolean
}

function isConnectedStatus(status: SshStatus): boolean {
  return status.state === 'connected'
}

function normalizeCommandForShell(command: string): string {
  const normalized = command.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n+$/, '')
  return `${normalized.replace(/\n/g, '\r')}\r`
}

function normalizePastedText(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\r')
}

export function SshPage(): JSX.Element {
  const { session, notify, confirm, navigate } = useApp()
  const defaultUsername = session.username === 'API Key' ? '' : session.username
  const [port, setPort] = useState('22')
  const [username, setUsername] = useState(defaultUsername)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [rememberCredentials, setRememberCredentials] = useState(true)
  const [savedMeta, setSavedMeta] = useState<SshSavedCredentials | null>(null)
  const [savedLoading, setSavedLoading] = useState(true)
  const [status, setStatus] = useState<SshStatus>({ state: 'disconnected' })
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [commands, setCommands] = useState<SshCommandSnippet[]>([])
  const [commandsLoading, setCommandsLoading] = useState(true)
  const [commandQuery, setCommandQuery] = useState('')
  const [commonOpen, setCommonOpen] = useState(false)
  const [contextMenu, setContextMenu] = useState<TerminalContextMenu | null>(null)
  const [mode, setMode] = useState<'ssh' | 'serial'>('ssh')

  const termHostRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<XTerminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const connectedRef = useRef(false)
  const commonRef = useRef<HTMLDivElement>(null)

  const connected = isConnectedStatus(status)
  const connecting = busy || status.state === 'connecting'
  const hasSavedPassword = Boolean(savedMeta?.hasPassword)

  const fitTerminal = useCallback((): void => {
    const fit = fitRef.current
    const terminal = terminalRef.current
    if (!fit || !terminal) return
    try {
      fit.fit()
      if (connectedRef.current) {
        const dimensions = fit.proposeDimensions()
        if (dimensions) void window.pa.sshResize(dimensions.cols, dimensions.rows)
      }
    } catch {
      // A hidden or not-yet-laid-out terminal cannot be fitted.
    }
  }, [])

  const copySelection = useCallback(async (): Promise<void> => {
    const terminal = terminalRef.current
    const selection = terminal?.getSelection() ?? ''
    setContextMenu(null)
    if (!selection) return
    try {
      await unwrap(window.pa.writeClipboardText(selection))
    } catch (error) {
      notify(messageOf(error), 'error')
    }
    terminal?.focus()
  }, [notify])

  const pasteClipboard = useCallback(async (): Promise<void> => {
    setContextMenu(null)
    const terminal = terminalRef.current
    if (!connectedRef.current) {
      notify('请先连接 SSH 终端', 'info')
      return
    }
    try {
      const text = await unwrap(window.pa.readClipboardText())
      if (text) {
        const result = await window.pa.sshWrite(normalizePastedText(text))
        if (!result.ok) notify(result.error.message, 'error')
      }
    } catch (error) {
      notify(messageOf(error), 'error')
    }
    terminal?.focus()
  }, [notify])

  // Terminal lifetime. The terminal is created once and kept while the page is
  // mounted; the SSH connection itself is closed by the cleanup below.
  useEffect(() => {
    const host = termHostRef.current
    if (!host) return
    const terminal = new XTerminal({
      cursorBlink: true,
      fontFamily: '"Cascadia Mono", Consolas, "Courier New", monospace',
      fontSize: 14,
      lineHeight: 1.2,
      scrollback: 5000,
      theme: {
        background: '#0b1319',
        foreground: '#d8e3ea',
        cursor: '#ffcb06',
        selectionBackground: 'rgba(255, 203, 6, 0.28)'
      }
    })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(host)
    terminalRef.current = terminal
    fitRef.current = fit
    const sizeTimer = window.setTimeout(fitTerminal, 80)
    const input = terminal.onData((data) => {
      if (!connectedRef.current) return
      void window.pa.sshWrite(data)
    })
    terminal.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true
      const modifier = event.ctrlKey || event.metaKey
      if (modifier && event.shiftKey && event.code === 'KeyC') {
        void copySelection()
        return false
      }
      if (modifier && event.shiftKey && event.code === 'KeyV') {
        void pasteClipboard()
        return false
      }
      return true
    })
    const observer = new ResizeObserver(() => fitTerminal())
    observer.observe(host)
    return () => {
      window.clearTimeout(sizeTimer)
      observer.disconnect()
      input.dispose()
      terminal.dispose()
      terminalRef.current = null
      fitRef.current = null
      connectedRef.current = false
      void window.pa.sshDisconnect()
    }
  }, [fitTerminal, copySelection, pasteClipboard])

  useEffect(() => {
    const offData = window.pa.onSshData(({ data }) => {
      terminalRef.current?.write(data)
    })
    const offStatus = window.pa.onSshStatus((next) => {
      setStatus(next)
      if (next.state === 'connected') {
        connectedRef.current = true
        setBusy(false)
        setPassword('')
        setFormError('')
        window.setTimeout(() => {
          fitTerminal()
          terminalRef.current?.focus()
        }, 60)
      } else if (next.state === 'error' || next.state === 'closed' || next.state === 'disconnected') {
        connectedRef.current = false
        if (next.state === 'error' || next.state === 'closed') {
          setFormError(next.message || 'SSH 连接已断开')
        } else {
          setFormError('')
        }
      }
    })
    return () => {
      offData()
      offStatus()
    }
  }, [fitTerminal])

  const loadCommands = useCallback(async (): Promise<void> => {
    setCommandsLoading(true)
    try {
      setCommands(await unwrap(window.pa.listSshCommands()))
    } catch (error) {
      notify(messageOf(error), 'error')
    } finally {
      setCommandsLoading(false)
    }
  }, [notify])

  useEffect(() => {
    void loadCommands()
  }, [loadCommands])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const saved = await unwrap(window.pa.getSshCredentials())
        if (cancelled) return
        if (saved) {
          setPort(String(saved.port))
          setUsername(saved.username)
          setSavedMeta(saved)
          setRememberCredentials(saved.hasPassword)
        }
      } catch (error) {
        if (!cancelled) notify(messageOf(error), 'error')
      } finally {
        if (!cancelled) setSavedLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [notify])

  useEffect(() => {
    if (!commonOpen) return
    const onMouseDown = (event: globalThis.MouseEvent): void => {
      if (!commonRef.current?.contains(event.target as Node)) setCommonOpen(false)
    }
    window.addEventListener('mousedown', onMouseDown)
    return () => window.removeEventListener('mousedown', onMouseDown)
  }, [commonOpen])

  useEffect(() => {
    if (!contextMenu) return
    const close = (): void => setContextMenu(null)
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [contextMenu])

  const persistCredentials = useCallback(
    async (
      numericPort: number,
      sshUsername: string,
      sshPassword: string
    ): Promise<void> => {
      if (!rememberCredentials || !sshPassword) return
      try {
        const result = await unwrap(
          window.pa.saveSshCredentials({
            port: numericPort,
            username: sshUsername,
            password: sshPassword
          })
        )
        if (result.stored) {
          setSavedMeta({
            port: numericPort,
            username: sshUsername,
            hasPassword: true,
            encrypted: result.encrypted
          })
          notify(
            result.encrypted
              ? 'SSH 用户名和密码已加密保存'
              : 'SSH 凭据已保存（开发明文模式）',
            result.encrypted ? 'success' : 'info'
          )
        }
      } catch (error) {
        notify(`SSH 已连接，但保存凭据失败：${messageOf(error)}`, 'error')
      }
    },
    [notify, rememberCredentials]
  )

  const connect = useCallback(async (): Promise<void> => {
    setFormError('')
    const numericPort = Number(port)
    if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
      setFormError('SSH 端口必须是 1-65535 之间的整数')
      return
    }
    const sshUsername = username.trim()
    if (!sshUsername) {
      setFormError('请输入 SSH 用户名')
      return
    }
    if (!password) {
      if (!hasSavedPassword || !savedMeta || savedMeta.username !== sshUsername) {
        setFormError(
          hasSavedPassword && savedMeta
            ? `已保存的密码属于用户名 ${savedMeta.username}，请重新输入密码`
            : '请输入 SSH 密码'
        )
        return
      }
    }

    const usedSavedPassword = !password
    const enteredPassword = password
    setBusy(true)
    const dimensions = fitRef.current?.proposeDimensions()
    const base: SshConnectRequest = {
      port: numericPort,
      username: sshUsername,
      password: usedSavedPassword ? '' : enteredPassword,
      useSavedPassword: usedSavedPassword,
      cols: dimensions?.cols ?? terminalRef.current?.cols ?? 80,
      rows: dimensions?.rows ?? terminalRef.current?.rows ?? 24
    }
    try {
      terminalRef.current?.reset()
      try {
        await unwrap(window.pa.sshConnect(base))
      } catch (error) {
        const apiError = error instanceof PaApiError ? error : null
        if (apiError?.code === 'SSH_HOST_KEY' && apiError.details?.[0]) {
          const actual = apiError.details[0]
          const known = apiError.details[1] || ''
          const trusted = await confirm({
            title: known ? 'SSH 主机密钥已变化' : '确认 SSH 主机密钥',
            message: known
              ? "设备 SSH 主机密钥与本机记录不一致。"
              : `首次连接 ${session.host} 的 SSH 服务，请核对主机密钥指纹。`,
            details: [
              `当前指纹：${actual}`,
              known
                ? `已记录指纹：${known}`
                : "请通过可信渠道核对指纹；无法确认时取消连接。",
              "信任后保存指纹；之后密钥变化将拒绝连接。"
            ],
            confirmLabel: known ? '更新密钥并连接' : '信任并连接',
            danger: Boolean(known)
          })
          if (!trusted) {
            setFormError('已取消信任 SSH 主机密钥，连接未建立。')
            return
          }
          try {
            await unwrap(
              window.pa.sshConnect({
                ...base,
                trustedFingerprint: actual,
                replaceHostKey: Boolean(known)
              })
            )
          } catch (retryError) {
            setFormError(messageOf(retryError))
            return
          }
        } else {
          setFormError(apiError?.message ?? messageOf(error))
          return
        }
      }
      if (!usedSavedPassword) {
        await persistCredentials(numericPort, sshUsername, enteredPassword)
      }
      setPassword('')
    } catch (error) {
      setFormError(error instanceof PaApiError ? error.message : messageOf(error))
    } finally {
      setBusy(false)
    }
  }, [
    port,
    username,
    password,
    hasSavedPassword,
    savedMeta,
    session.host,
    confirm,
    persistCredentials
  ])

  const disconnect = useCallback(async (): Promise<void> => {
    try {
      await unwrap(window.pa.sshDisconnect())
    } catch (error) {
      notify(messageOf(error), 'error')
    }
  }, [notify])

  const forgetSavedCredentials = useCallback(async (): Promise<void> => {
    const ok = await confirm({
      title: '忘记已保存的 SSH 凭据',
      message: `确定删除设备“${session.label}”保存的 SSH 用户名和密码吗？`,
      details: ["仅删除本机保存的 SSH 凭据。", '常用命令仍会保留。'],
      confirmLabel: '忘记凭据',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.clearSshCredentials())
      setSavedMeta(null)
      setRememberCredentials(true)
      notify('已忘记保存的 SSH 凭据', 'success')
    } catch (error) {
      notify(messageOf(error), 'error')
    }
  }, [confirm, notify, session.label])

  const sendText = useCallback(
    (text: string): void => {
      if (!connectedRef.current) {
        notify('请先连接 SSH 终端', 'info')
        return
      }
      const command = text.replace(/\r/g, '\n').replace(/\n+$/, '')
      if (!command.trim()) return
      const payload = normalizeCommandForShell(command)
      void window.pa.sshWrite(payload).then((result) => {
        if (!result.ok) notify(result.error.message, 'error')
      })
      terminalRef.current?.focus()
    },
    [notify]
  )

  const sendSavedCommand = useCallback(
    (item: SshCommandSnippet): void => {
      setCommonOpen(false)
      setCommandQuery('')
      sendText(item.command)
    },
    [sendText]
  )

  const openContextMenu = (event: ReactMouseEvent<HTMLDivElement>): void => {
    event.preventDefault()
    if (event.button !== 2) return
    const width = 232
    const height = 238
    setContextMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8)),
      hasSelection: Boolean(terminalRef.current?.getSelection())
    })
  }

  const toggleCommonMenu = (): void => {
    setCommonOpen((open) => {
      if (!open) {
        setCommandQuery('')
        void loadCommands()
      }
      return !open
    })
  }

  const filteredCommands = useMemo(() => {
    const needle = commandQuery.trim().toLowerCase()
    if (!needle) return commands
    return commands.filter((item) =>
      `${item.label}\n${item.command}`.toLowerCase().includes(needle)
    )
  }, [commands, commandQuery])

  const stateText =
    status.state === 'connected'
      ? '已连接'
      : status.state === 'connecting'
        ? '正在连接...'
        : status.state === 'error'
          ? '连接失败'
          : status.state === 'closed'
            ? '连接已断开'
            : '未连接'
  const stateTone =
    status.state === 'connected'
      ? 'green'
      : status.state === 'connecting'
        ? 'amber'
        : status.state === 'error' || status.state === 'closed'
          ? 'red'
          : 'neutral'

  const displayPort = connected && status.port ? status.port : Number(port) || 22
  const displayUsername = connected && status.username ? status.username : username.trim()
  const displayHost = status.host || session.host

  return (
    <div className="page ssh-page">
      <PageHeader
        eyebrow="工具"
        title="终端"
        description="SSH 登录防火墙 CLI，或通过串口访问设备 Console。"
        actions={
          mode === 'ssh' ? <Badge tone={stateTone}>{stateText}</Badge> : undefined
        }
      />

      <div className="terminal-mode-tabs" role="tablist" aria-label="终端连接方式">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'ssh'}
          className={`terminal-mode-tab ${mode === 'ssh' ? 'is-active' : ''}`}
          onClick={() => {
            setMode('ssh')
            setContextMenu(null)
            window.setTimeout(fitTerminal, 60)
          }}
        >
          <Terminal size={15} />
          <span>SSH 登录</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'serial'}
          className={`terminal-mode-tab ${mode === 'serial' ? 'is-active' : ''}`}
          onClick={() => {
            setMode('serial')
            setContextMenu(null)
          }}
        >
          <Cable size={15} />
          <span>串口访问</span>
        </button>
      </div>

      <div className={mode === 'ssh' ? 'terminal-mode-panel' : 'terminal-mode-panel is-hidden'}>
      <section className="ssh-terminal-card" aria-label="SSH 终端">
        <header className="ssh-term-head">
          <div className="ssh-term-identity">
            <span className="ssh-term-icon">
              <Terminal size={17} />
            </span>
            <div>
              <strong>SSH</strong>
              <span title={`${displayHost}:${displayPort}`}>
                {displayHost}
                {`:${displayPort}`}
                {displayUsername ? ` · ${displayUsername}` : ''}
              </span>
            </div>
          </div>
          <div className="ssh-term-actions">
            {status.fingerprint ? (
              <span
                className="ssh-fingerprint"
                title={`已记录 SSH 主机密钥：${status.fingerprint}`}
              >
                <KeyRound size={13} />
                {status.fingerprint.slice(0, 24)}…
              </span>
            ) : null}
            <div className="ssh-common-wrap" ref={commonRef}>
              <button
                type="button"
                className={`ssh-common-button ${commonOpen ? 'is-open' : ''}`}
                onClick={toggleCommonMenu}
                aria-expanded={commonOpen}
                aria-haspopup="menu"
                title="所有设备共用的 SSH 常用命令"
              >
                <Play size={13} />
                <span>常用命令</span>
                <ChevronDown size={13} />
              </button>
              {commonOpen ? (
                <div className="ssh-common-menu" role="menu" aria-label="SSH 常用命令">
                  <div className="ssh-common-menu-head">
                    <div>
                      <strong>常用命令</strong>
                      <span>所有设备共用 · {commands.length} 条</span>
                    </div>
                    <Search size={14} />
                  </div>
                  <SearchInput
                    value={commandQuery}
                    onChange={setCommandQuery}
                    placeholder="搜索名称或命令..."
                    className="ssh-common-search"
                  />
                  <div className="ssh-common-list">
                    {commandsLoading ? (
                      <div className="ssh-common-empty">
                        <Loader2 size={14} className="spin" /> 正在读取...
                      </div>
                    ) : filteredCommands.length === 0 ? (
                      <div className="ssh-common-empty">
                        {commands.length === 0 ? '暂无常用命令' : '没有匹配的命令'}
                      </div>
                    ) : (
                      filteredCommands.map((item) => (
                        <button
                          type="button"
                          className="ssh-common-item"
                          key={item.id}
                          disabled={!connected}
                          onClick={() => sendSavedCommand(item)}
                          title={connected ? '发送到当前终端' : '连接后可以发送'}
                        >
                          <strong>{item.label}</strong>
                          <code>{item.command}</code>
                        </button>
                      ))
                    )}
                  </div>
                  <button
                    type="button"
                    className="ssh-common-manage"
                    onClick={() => {
                      setCommonOpen(false)
                      navigate('settings')
                    }}
                  >
                    <SettingsIcon size={13} />
                    <span>在系统设置中管理常用命令</span>
                  </button>
                </div>
              ) : null}
            </div>
            {connected ? (
              <button type="button" className="ssh-disconnect" onClick={() => void disconnect()}>
                断开连接
              </button>
            ) : null}
          </div>
        </header>

        <div className="ssh-terminal-wrap">
          <div className="ssh-xterm-host" ref={termHostRef} onContextMenu={openContextMenu} />
          {!connected ? (
            <div className="ssh-connect-overlay">
              <form
                className="ssh-connect-card"
                onSubmit={(event) => {
                  event.preventDefault()
                  void connect()
                }}
              >
                <div className="ssh-connect-heading">
                  <div className="ssh-connect-heading-icon">
                    <Terminal size={19} />
                  </div>
                  <div>
                    <h3>连接 SSH</h3>
                    <p>设备：{session.host}</p>
                  </div>
                </div>

                <div className="ssh-connect-row">
                  <Field label="SSH 用户名" hint="需要具有 SSH 管理权限的账号">
                    <TextInput
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder="admin"
                      autoComplete="username"
                      spellCheck={false}
                      disabled={connecting || savedLoading}
                    />
                  </Field>
                  <Field label="端口">
                    <TextInput
                      value={port}
                      onChange={(event) => setPort(event.target.value.replace(/[^\d]/g, ''))}
                      inputMode="numeric"
                      aria-label="SSH 端口"
                      disabled={connecting || savedLoading}
                    />
                  </Field>
                </div>

                <Field
                  label="SSH 密码"
                  hint={
                    hasSavedPassword
                      ? "留空使用已保存密码；填写将覆盖。"
                      : "密码使用系统安全存储加密保存。"
                  }
                >
                  <div className="ssh-password-wrap">
                    <TextInput
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      type={showPassword ? 'text' : 'password'}
                      placeholder={hasSavedPassword ? '已保存密码（留空即可）' : '请输入 SSH 密码'}
                      autoComplete="current-password"
                      disabled={connecting || savedLoading}
                    />
                    <button
                      type="button"
                      className="ssh-password-toggle"
                      aria-label={showPassword ? '隐藏 SSH 密码' : '显示 SSH 密码'}
                      onClick={() => setShowPassword((value) => !value)}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </Field>

                <div className="ssh-remember-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={rememberCredentials}
                      onChange={(event) => setRememberCredentials(event.target.checked)}
                      disabled={connecting || savedLoading}
                    />
                    <span>保存 SSH 用户名和密码（系统安全存储加密）</span>
                  </label>
                  {hasSavedPassword ? (
                    <button
                      type="button"
                      className="ssh-forget-link"
                      onClick={() => void forgetSavedCredentials()}
                      disabled={connecting || savedLoading}
                    >
                      <Trash2 size={13} />
                      忘记已保存凭据
                    </button>
                  ) : null}
                </div>

                {hasSavedPassword && savedMeta ? (
                  <div className="ssh-saved-note">
                    <CheckCircle2 size={14} />
                    <span>
                      已为用户名 <strong>{savedMeta.username}</strong> 保存密码（端口 {savedMeta.port}）。
                      {rememberCredentials ? '' : ' 当前未勾选保存；旧凭据仍保留。'}
                    </span>
                  </div>
                ) : null}

                {formError ? (
                  <div className="ssh-connect-error" role="alert">
                    {formError}
                  </div>
                ) : null}

                {savedLoading ? (
                  <div className="ssh-connecting">
                    <Loader2 size={15} className="spin" /> 正在读取已保存的 SSH 凭据...
                  </div>
                ) : connecting ? (
                  <div className="ssh-connecting">
                    <Loader2 size={15} className="spin" /> 正在建立 SSH 会话...
                  </div>
                ) : null}

                <div className="ssh-connect-actions">
                  <Button
                    type="submit"
                    variant="primary"
                    loading={connecting}
                    disabled={savedLoading}
                    icon={<Terminal size={16} />}
                  >
                    连接
                  </Button>
                  <span className="ssh-connect-tip">
                    首次连接需确认主机密钥；连接后自动关闭分页。</span>
                </div>
              </form>
            </div>
          ) : null}
        </div>
      </section>

      {mode === 'ssh' && contextMenu
        ? createPortal(
            <>
              <div
                className="ssh-context-backdrop"
                onMouseDown={(event) => {
                  event.preventDefault()
                  setContextMenu(null)
                }}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setContextMenu(null)
                }}
              />
              <div
                className="ssh-context-menu"
                role="menu"
                style={{ left: contextMenu.x, top: contextMenu.y }}
                onContextMenu={(event) => event.preventDefault()}
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={!contextMenu.hasSelection}
                  onClick={() => void copySelection()}
                >
                  <Copy size={14} />
                  <span>复制选中内容</span>
                  <kbd>Ctrl+Shift+C</kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!connected}
                  onClick={() => void pasteClipboard()}
                >
                  <ClipboardPaste size={14} />
                  <span>粘贴</span>
                  <kbd>Ctrl+Shift+V</kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    terminalRef.current?.selectAll()
                    terminalRef.current?.focus()
                    setContextMenu(null)
                  }}
                >
                  <Check size={14} />
                  <span>全选</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    terminalRef.current?.clear()
                    terminalRef.current?.focus()
                    setContextMenu(null)
                  }}
                >
                  <X size={14} />
                  <span>清空屏幕</span>
                </button>
                <div className="ssh-context-separator" />
                <button
                  type="button"
                  role="menuitem"
                  disabled={!connected}
                  onClick={() => {
                    setContextMenu(null)
                    if (!connectedRef.current) return
                    void window.pa.sshWrite('\x03').then((result) => {
                      if (!result.ok) notify(result.error.message, 'error')
                    })
                    terminalRef.current?.focus()
                  }}
                >
                  <span className="ssh-context-blank" />
                  <span>发送 Ctrl+C（中断当前命令）</span>
                </button>
              </div>
            </>,
            document.body
          )
        : null}
      </div>

      {mode === 'serial' ? <SerialTerminalPanel /> : null}
    </div>
  )
}
