import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Terminal as XTerminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import {
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Play,
  Plus,
  Save,
  Server,
  Trash2,
  Terminal,
  WifiOff,
  X
} from 'lucide-react'
import type { SshCommandSnippet, SshConnectRequest, SshStatus } from '@shared/types'
import { useApp } from '../lib/app-context'
import { messageOf, PaApiError, unwrap } from '../lib/api'
import {
  Badge,
  Button,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SearchInput,
  TextInput,
  Textarea
} from '../components/ui'

function isConnectedStatus(status: SshStatus): boolean {
  return status.state === 'connected'
}

function normalizeCommandForShell(command: string): string {
  const normalized = command.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n+$/, '')
  return `${normalized.replace(/\n/g, '\r')}\r`
}

export function SshPage(): JSX.Element {
  const { session, notify, confirm } = useApp()
  const defaultUsername = session.username === 'API Key' ? '' : session.username
  const [port, setPort] = useState('22')
  const [username, setUsername] = useState(defaultUsername)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [status, setStatus] = useState<SshStatus>({ state: 'disconnected' })
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [quickCommand, setQuickCommand] = useState('')
  const [commands, setCommands] = useState<SshCommandSnippet[]>([])
  const [commandsLoading, setCommandsLoading] = useState(true)
  const [commandQuery, setCommandQuery] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editorLabel, setEditorLabel] = useState('')
  const [editorCommand, setEditorCommand] = useState('')
  const [savingCommand, setSavingCommand] = useState(false)

  const termHostRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<XTerminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const connectedRef = useRef(false)

  const connected = isConnectedStatus(status)
  const connecting = busy || status.state === 'connecting'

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

  // Terminal lifetime. The terminal is created once and kept while the page is
  // mounted; the SSH connection itself is closed by the cleanup below.
  useEffect(() => {
    const host = termHostRef.current
    if (!host) return
    const terminal = new XTerminal({
      cursorBlink: true,
      fontFamily: '"Cascadia Mono", Consolas, "Courier New", monospace',
      fontSize: 13,
      lineHeight: 1.2,
      scrollback: 5000,
      theme: {
        background: '#0e161c',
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
  }, [fitTerminal])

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

  const connect = useCallback(async (): Promise<void> => {
    setFormError('')
    const numericPort = Number(port)
    if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
      setFormError('SSH 端口必须是 1-65535 之间的整数')
      return
    }
    if (!username.trim()) {
      setFormError('请输入 SSH 用户名')
      return
    }
    if (!password) {
      setFormError('请输入 SSH 密码')
      return
    }

    setBusy(true)
    const dimensions = fitRef.current?.proposeDimensions()
    const base: SshConnectRequest = {
      port: numericPort,
      username: username.trim(),
      password,
      cols: dimensions?.cols ?? terminalRef.current?.cols ?? 80,
      rows: dimensions?.rows ?? terminalRef.current?.rows ?? 24
    }
    try {
      terminalRef.current?.reset()
      await unwrap(window.pa.sshConnect(base))
    } catch (error) {
      const apiError = error instanceof PaApiError ? error : null
      if (apiError?.code === 'SSH_HOST_KEY' && apiError.details?.[0]) {
        const actual = apiError.details[0]
        const known = apiError.details[1] || ''
        const trusted = await confirm({
          title: known ? 'SSH 主机密钥已变化' : '确认 SSH 主机密钥',
          message: known
            ? '设备当前 SSH 主机密钥与本机记录的指纹不一致。'
            : `首次连接 ${session.host} 的 SSH 服务，请核对主机密钥指纹。`,
          details: [
            `当前指纹：${actual}`,
            known
              ? `已记录指纹：${known}`
              : '如无法确认来源，请取消，并在设备控制台或可信渠道核对指纹。',
            '信任后指纹会保存在本机；以后主机密钥变化时客户端会拒绝连接。'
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
        }
      } else {
        setFormError(apiError?.message ?? messageOf(error))
      }
    } finally {
      setBusy(false)
    }
  }, [port, username, password, confirm, session.host])

  const disconnect = useCallback(async (): Promise<void> => {
    try {
      await unwrap(window.pa.sshDisconnect())
    } catch (error) {
      notify(messageOf(error), 'error')
    }
  }, [notify])

  const sendText = useCallback(
    (text: string): boolean => {
      if (!connectedRef.current) {
        notify('请先连接 SSH 终端', 'info')
        return false
      }
      const command = text.replace(/\r/g, '\n').replace(/\n+$/, '')
      if (!command.trim()) return false
      const payload = normalizeCommandForShell(command)
      void window.pa.sshWrite(payload).then((result) => {
        if (!result.ok) notify(result.error.message, 'error')
      })
      terminalRef.current?.focus()
      return true
    },
    [notify]
  )

  const sendSavedCommand = useCallback(
    async (command: SshCommandSnippet): Promise<void> => {
      sendText(command.command)
    },
    [sendText]
  )

  const sendQuickCommand = useCallback(
    (event: React.FormEvent<HTMLFormElement>): void => {
      event.preventDefault()
      if (!quickCommand.trim()) return
      if (sendText(quickCommand)) setQuickCommand('')
    },
    [quickCommand, sendText]
  )

  const startNewCommand = (): void => {
    setEditingId(null)
    setEditorLabel('')
    setEditorCommand('')
    setEditorOpen(true)
  }

  const startEditCommand = (item: SshCommandSnippet): void => {
    setEditingId(item.id)
    setEditorLabel(item.label)
    setEditorCommand(item.command)
    setEditorOpen(true)
  }

  const cancelEditCommand = (): void => {
    setEditorOpen(false)
    setEditingId(null)
    setEditorLabel('')
    setEditorCommand('')
  }

  const saveCommand = async (): Promise<void> => {
    if (!editorLabel.trim() || !editorCommand.trim()) {
      notify('命令名称和命令内容不能为空', 'error')
      return
    }
    setSavingCommand(true)
    try {
      await unwrap(
        window.pa.saveSshCommand({
          id: editingId ?? undefined,
          label: editorLabel,
          command: editorCommand
        })
      )
      cancelEditCommand()
      await loadCommands()
      notify('常用命令已保存', 'success')
    } catch (error) {
      notify(messageOf(error), 'error')
    } finally {
      setSavingCommand(false)
    }
  }

  const deleteCommand = async (item: SshCommandSnippet): Promise<void> => {
    const ok = await confirm({
      title: '删除常用命令',
      message: `确定删除“${item.label}”吗？`,
      details: ['只删除本机保存的命令，不会影响防火墙配置。'],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.deleteSshCommand(item.id))
      await loadCommands()
      notify('常用命令已删除', 'success')
    } catch (error) {
      notify(messageOf(error), 'error')
    }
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

  return (
    <div className="page ssh-page">
      <PageHeader
        eyebrow="工具"
        title="SSH 终端"
        description="连接当前防火墙的命令行，保存常用命令以便快速发送。SSH 使用独立的 Web 管理账号密码，不会保存密码。"
        actions={<Badge tone={stateTone}>{stateText}</Badge>}
      />

      <Notice tone="warning">
        <WifiOff size={15} /> SSH 命令会直接发送到当前 CLI 模式，不会自动进入 configure 或执行
        commit。离开本页面会断开 SSH 会话。请先确认当前模式和命令影响，再执行高风险命令。
      </Notice>

      <div className="ssh-layout">
        <section className="ssh-terminal-card" aria-label="SSH 终端">
          <header className="ssh-term-head">
            <div className="ssh-term-identity">
              <span className="ssh-term-icon">
                <Terminal size={17} />
              </span>
              <div>
                <strong>SSH</strong>
                <span>
                  {session.host}
                  {port ? `:${port}` : ''}
                  {username.trim() ? ` · ${username.trim()}` : ''}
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
                  {status.fingerprint.replace(/^SHA256:/, 'SHA256:').slice(0, 24)}…
                </span>
              ) : null}
              {connected ? (
                <button type="button" className="ssh-disconnect" onClick={() => void disconnect()}>
                  断开连接
                </button>
              ) : null}
            </div>
          </header>

          <div className="ssh-terminal-wrap">
            <div className="ssh-xterm-host" ref={termHostRef} />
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
                        disabled={connecting}
                      />
                    </Field>
                    <Field label="端口">
                      <TextInput
                        value={port}
                        onChange={(event) => setPort(event.target.value.replace(/[^\d]/g, ''))}
                        inputMode="numeric"
                        aria-label="SSH 端口"
                        disabled={connecting}
                      />
                    </Field>
                  </div>

                  <Field label="SSH 密码" hint="仅用于本次 SSH 连接，不写入磁盘">
                    <div className="ssh-password-wrap">
                      <TextInput
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        type={showPassword ? 'text' : 'password'}
                        placeholder="请输入 SSH 密码"
                        autoComplete="current-password"
                        disabled={connecting}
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

                  {formError ? (
                    <div className="ssh-connect-error" role="alert">
                      {formError}
                    </div>
                  ) : null}

                  {connecting ? (
                    <div className="ssh-connecting">
                      <Loader2 size={15} className="spin" /> 正在建立 SSH 会话...
                    </div>
                  ) : null}

                  <div className="ssh-connect-actions">
                    <Button
                      type="submit"
                      variant="primary"
                      loading={connecting}
                      icon={<Terminal size={16} />}
                    >
                      连接
                    </Button>
                    <span className="ssh-connect-tip">
                      首次连接需确认主机密钥；连接后自动关闭 CLI 分页。
                    </span>
                  </div>
                </form>
              </div>
            ) : null}
          </div>

          <form className="ssh-quick-command" onSubmit={sendQuickCommand}>
            <Server size={15} />
            <input
              value={quickCommand}
              onChange={(event) => setQuickCommand(event.target.value)}
              placeholder={connected ? '输入命令并回车发送...' : '连接后可直接在终端输入，也可使用下方命令框'}
              aria-label="快捷命令输入"
              disabled={!connected}
              spellCheck={false}
              autoComplete="off"
            />
            <button type="submit" disabled={!connected || !quickCommand.trim()}>
              发送
            </button>
          </form>
        </section>

        <section className="card ssh-command-card" aria-label="常用命令">
          <div className="ssh-command-head">
            <div className="card-heading">
              <div>
                <h3>常用命令</h3>
                <p>点击即可发送到当前 SSH 会话。</p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              icon={<Plus size={15} />}
              onClick={startNewCommand}
              disabled={editorOpen}
            >
              新建
            </Button>
          </div>

          <SearchInput
            value={commandQuery}
            onChange={setCommandQuery}
            placeholder="搜索名称或命令..."
            className="ssh-command-search"
          />

          {editorOpen ? (
            <div className="ssh-command-editor">
              <Field label="名称">
                <TextInput
                  value={editorLabel}
                  onChange={(event) => setEditorLabel(event.target.value)}
                  placeholder="例如：查看运行配置"
                  maxLength={80}
                  spellCheck={false}
                />
              </Field>
              <Field label="命令" hint="可多行；每一行会按顺序发送到当前终端。">
                <Textarea
                  value={editorCommand}
                  onChange={(event) => setEditorCommand(event.target.value)}
                  placeholder="例如：show running security-policy"
                  rows={4}
                  maxLength={4096}
                  spellCheck={false}
                  className="mono-area"
                />
              </Field>
              <div className="ssh-command-editor-actions">
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Save size={15} />}
                  loading={savingCommand}
                  onClick={() => void saveCommand()}
                >
                  保存命令
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<X size={15} />}
                  onClick={cancelEditCommand}
                >
                  取消
                </Button>
              </div>
            </div>
          ) : null}

          <div className="ssh-command-list">
            {commandsLoading ? (
              <div className="ssh-command-empty">
                <Loader2 size={16} className="spin" /> 正在读取常用命令...
              </div>
            ) : filteredCommands.length === 0 ? (
              <div className="ssh-command-empty">
                <Terminal size={25} />
                <strong>{commands.length === 0 ? '还没有常用命令' : '没有匹配的命令'}</strong>
                <span>
                  {commands.length === 0
                    ? '保存常用查询或配置命令，下一次可以直接发送。'
                    : '尝试更换搜索关键词。'}
                </span>
              </div>
            ) : (
              filteredCommands.map((item) => (
                <article className="ssh-command-item" key={item.id}>
                  <div className="ssh-command-item-text">
                    <strong title={item.label}>{item.label}</strong>
                    <code title={item.command}>{item.command}</code>
                  </div>
                  <div className="ssh-command-item-actions">
                    <IconButton
                      label="发送命令"
                      tone="accent"
                      disabled={!connected}
                      onClick={() => void sendSavedCommand(item)}
                    >
                      <Play size={14} />
                    </IconButton>
                    <IconButton label="编辑命令" onClick={() => startEditCommand(item)}>
                      <Pencil size={14} />
                    </IconButton>
                    <IconButton
                      label="删除命令"
                      tone="danger"
                      onClick={() => void deleteCommand(item)}
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </div>
                </article>
              ))
            )}
          </div>

          <div className="ssh-command-note">
            <KeyRound size={13} />
            常用命令以明文保存在本机用户目录，请不要保存密码或其他密钥。
          </div>
        </section>
      </div>
    </div>
  )
}
