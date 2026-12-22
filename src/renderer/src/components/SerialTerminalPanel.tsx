import type { JSX } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal as XTerminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { Cable, ChevronDown, Loader2, PlugZap, Settings2, Unplug } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import { Badge, Button, Field, SelectInput } from './ui'
import './SerialTerminalPanel.css'

type SerialState = 'disconnected' | 'connecting' | 'connected'

function serialSupportAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator
}

function describePort(port: SerialPort): string {
  const info = port.getInfo()
  if (info.usbVendorId !== undefined || info.usbProductId !== undefined) {
    const vendor = info.usbVendorId !== undefined
      ? info.usbVendorId.toString(16).padStart(4, '0')
      : '----'
    const product = info.usbProductId !== undefined
      ? info.usbProductId.toString(16).padStart(4, '0')
      : '----'
    return `USB ${vendor}:${product}`
  }
  return '串口设备'
}

export function SerialTerminalPanel(): JSX.Element {
  const { notify } = useApp()
  const [baudRate, setBaudRate] = useState('9600')
  const [dataBits, setDataBits] = useState('8')
  const [stopBits, setStopBits] = useState('1')
  const [parity, setParity] = useState<'none' | 'even' | 'odd'>('none')
  const [flowControl, setFlowControl] = useState<'none' | 'hardware'>('none')
  const [state, setState] = useState<SerialState>('disconnected')
  const [portLabel, setPortLabel] = useState('')
  const [error, setError] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)

  const hostRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<XTerminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const portRef = useRef<SerialPort | null>(null)
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null)
  const writerRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null)
  const closingRef = useRef(false)
  const encoderRef = useRef(new TextEncoder())
  const supported = serialSupportAvailable()

  const fitTerminal = useCallback((): void => {
    try {
      fitRef.current?.fit()
    } catch {
      // Hidden or not-yet-laid-out terminal cannot be fitted.
    }
  }, [])

  const closeSerial = useCallback(async (showNotice: boolean): Promise<void> => {
    if (closingRef.current) return
    closingRef.current = true
    const port = portRef.current
    const reader = readerRef.current
    const writer = writerRef.current
    portRef.current = null
    readerRef.current = null
    writerRef.current = null
    try {
      await reader?.cancel()
    } catch {
      // Reader may already be closed after an unplug.
    }
    try {
      reader?.releaseLock()
    } catch {
      // The lock may already be released by the read loop.
    }
    try {
      writer?.releaseLock()
    } catch {
      // Writer may already be released.
    }
    if (port) {
      try {
        await port.close()
      } catch {
        // The OS may have already removed the device.
      }
    }
    setState('disconnected')
    setPortLabel('')
    closingRef.current = false
    if (showNotice) notify('串口连接已断开', 'info')
  }, [notify])

  useEffect(() => {
    const host = hostRef.current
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
      const writer = writerRef.current
      if (!writer) return
      try {
        void writer.write(encoderRef.current.encode(data)).catch((writeError) => {
          setError(`串口发送失败：${messageOf(writeError)}`)
        })
      } catch (writeError) {
        setError(`串口发送失败：${messageOf(writeError)}`)
      }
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
      void closeSerial(false)
    }
  }, [closeSerial, fitTerminal])

  const connect = async (): Promise<void> => {
    if (state !== 'disconnected') return
    if (!supported) {
      notify('当前运行环境不支持 Web Serial 串口访问', 'error')
      return
    }
    setState('connecting')
    setError('')
    let port: SerialPort | null = null
    try {
      port = await navigator.serial.requestPort()
      await port.open({
        baudRate: Number(baudRate),
        dataBits: Number(dataBits),
        stopBits: Number(stopBits),
        parity,
        flowControl,
        bufferSize: 4096
      })
      const reader = port.readable?.getReader()
      const writer = port.writable?.getWriter()
      if (!reader || !writer) throw new Error('串口没有可用的读取或写入通道')
      portRef.current = port
      readerRef.current = reader
      writerRef.current = writer
      setPortLabel(describePort(port))
      setState('connected')
      setSettingsOpen(false)
      terminalRef.current?.reset()
      terminalRef.current?.focus()
      notify(`串口已打开（${baudRate} baud）`, 'success')
      const decoder = new TextDecoder()
      void (async () => {
        try {
          for (;;) {
            const { value, done } = await reader.read()
            if (done) break
            if (value && value.length > 0) {
              terminalRef.current?.write(decoder.decode(value, { stream: true }))
            }
          }
        } catch (readError) {
          if (!closingRef.current) {
            setError(`串口读取中断：${messageOf(readError)}`)
            notify(`串口读取中断：${messageOf(readError)}`, 'error')
          }
        } finally {
          if (portRef.current === port && !closingRef.current) {
            void closeSerial(false)
          }
        }
      })()
    } catch (connectError) {
      if (port) {
        try {
          await port.close()
        } catch {
          // Ignore close failures for a port that never opened.
        }
      }
      setState('disconnected')
      const message = messageOf(connectError)
      setError(message)
      if (!/cancel|abort|No port selected/i.test(message)) {
        notify(`打开串口失败：${message}`, 'error')
      }
    }
  }

  const disconnect = async (): Promise<void> => {
    await closeSerial(true)
    setError('')
  }

  const busy = state === 'connecting'
  const summary = `${baudRate} baud · ${dataBits}${parity === 'none' ? 'N' : parity === 'even' ? 'E' : 'O'}${stopBits} · ${flowControl === 'none' ? '无流控' : '硬件流控'}`

  return (
    <div className="serial-panel">
      <section className="ssh-terminal-card serial-terminal-card" aria-label="串口终端">
        <header className="ssh-term-head">
          <div className="ssh-term-identity">
            <span className="ssh-term-icon">
              <Cable size={17} />
            </span>
            <div>
              <strong>串口</strong>
              <span>
                {state === 'connected'
                  ? `${portLabel || '串口设备'} · ${summary}`
                  : '尚未连接串口'}
              </span>
            </div>
          </div>
          <div className="ssh-term-actions">
            {state === 'connected' ? (
              <button type="button" className="ssh-term-button is-danger" onClick={() => void disconnect()}>
                <Unplug size={14} />
                断开串口
              </button>
            ) : null}
            <button
              type="button"
              className={`ssh-common-button ${settingsOpen ? 'is-open' : ''}`}
              aria-expanded={settingsOpen}
              aria-haspopup="true"
              onClick={() => setSettingsOpen((open) => !open)}
              title="串口设置"
            >
              <Settings2 size={13} />
              <span>串口设置</span>
              <ChevronDown size={13} />
            </button>
          </div>
        </header>

        {settingsOpen ? (
          <div className="serial-settings-panel" role="region" aria-label="串口设置">
            <div className="serial-settings-head">
              <strong>串口参数</strong>
              <span>{state === 'connected' ? '当前已连接；断开串口后可修改。' : '选择参数后连接串口，设置只在需要时展开。'}</span>
            </div>
            <div className="serial-config-grid">
              <Field label="波特率">
                <SelectInput value={baudRate} onChange={(event) => setBaudRate(event.target.value)} disabled={state !== 'disconnected'}>
                  {['9600', '19200', '38400', '57600', '115200', '230400', '460800', '921600'].map((value) => (
                    <option key={value} value={value}>{value}</option>
                  ))}
                </SelectInput>
              </Field>
              <Field label="数据位">
                <SelectInput value={dataBits} onChange={(event) => setDataBits(event.target.value)} disabled={state !== 'disconnected'}>
                  <option value="8">8</option>
                  <option value="7">7</option>
                  <option value="6">6</option>
                  <option value="5">5</option>
                </SelectInput>
              </Field>
              <Field label="停止位">
                <SelectInput value={stopBits} onChange={(event) => setStopBits(event.target.value)} disabled={state !== 'disconnected'}>
                  <option value="1">1</option>
                  <option value="2">2</option>
                </SelectInput>
              </Field>
              <Field label="校验位">
                <SelectInput value={parity} onChange={(event) => setParity(event.target.value as 'none' | 'even' | 'odd')} disabled={state !== 'disconnected'}>
                  <option value="none">无</option>
                  <option value="even">偶校验</option>
                  <option value="odd">奇校验</option>
                </SelectInput>
              </Field>
              <Field label="流控">
                <SelectInput value={flowControl} onChange={(event) => setFlowControl(event.target.value as 'none' | 'hardware')} disabled={state !== 'disconnected'}>
                  <option value="none">无</option>
                  <option value="hardware">硬件 RTS/CTS</option>
                </SelectInput>
              </Field>
              <div className="serial-config-actions">
                {state === 'connected' ? (
                  <Button variant="secondary" onClick={() => setSettingsOpen(false)}>
                    完成
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    icon={busy ? <Loader2 size={16} className="spin" /> : <PlugZap size={16} />}
                    onClick={() => void connect()}
                    disabled={busy || !supported}
                  >
                    {busy ? '正在选择串口...' : '选择并连接串口'}
                  </Button>
                )}
              </div>
            </div>
            {!supported ? (
              <div className="serial-message is-error">当前运行环境不支持 Web Serial，无法访问串口。</div>
            ) : null}
            {error ? <div className="serial-message is-error">{error}</div> : null}
            <div className="serial-hint">
              点击“选择并连接串口”后在系统端口列表中选择 COM 端口；连接成功后可直接在下方终端输入命令。串口配置不会修改防火墙候选配置。
            </div>
          </div>
        ) : null}

        <div className="serial-terminal-wrap">
          <div className="ssh-xterm-host serial-xterm-host" ref={hostRef} />
          {state !== 'connected' ? (
            <div className="ssh-connect-overlay">
              <div className="serial-empty-card">
                <div className="ssh-connect-heading">
                  <div className="ssh-connect-heading-icon">
                    <Cable size={19} />
                  </div>
                  <div>
                    <h3>串口访问</h3>
                    <p>连接设备的 Console 端口以查看启动日志或进行本地管理。</p>
                  </div>
                </div>
                <p className="serial-empty-copy">
                  当前参数：{summary}。直接连接串口，或先展开“串口设置”调整参数。
                </p>
                {!settingsOpen && error ? (
                  <div className="serial-message is-error serial-empty-error">{error}</div>
                ) : null}
                <div className="serial-empty-actions">
                  <Button
                    variant="primary"
                    icon={busy ? <Loader2 size={16} className="spin" /> : <PlugZap size={16} />}
                    onClick={() => void connect()}
                    disabled={busy || !supported}
                  >
                    {busy ? '正在选择串口...' : '选择并连接串口'}
                  </Button>
                  {!settingsOpen ? (
                    <Button
                      variant="secondary"
                      icon={<Settings2 size={15} />}
                      onClick={() => setSettingsOpen(true)}
                      disabled={busy}
                    >
                      串口设置
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  )
}
