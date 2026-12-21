import type { FormEvent, JSX } from 'react'
import { useMemo, useState } from 'react'
import type { FileTransferResult, RawApiResult, ReportRequest } from '@shared/types'
import {
  BarChart3,
  Copy,
  Download,
  FileCode2,
  Loader2,
  Send,
  Terminal,
  Upload,
  UserRoundCheck
} from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  Badge,
  Button,
  DatalistInput,
  Field,
  Notice,
  PageHeader,
  SelectInput,
  TextInput,
  Textarea
} from '../components/ui'

type ToolsTab = 'userId' | 'reports' | 'version' | 'transfer'
type TransferKind = 'import' | 'export'
type ReportType = ReportRequest['reporttype']

const USER_PRESETS: Array<{ label: string; xml: string }> = [
  {
    label: '登录映射',
    xml: `<uid-message>
  <version>1.0</version>
  <type>update</type>
  <payload>
    <login>
      <entry name="user1" ip="192.0.2.10" timeout="30"/>
    </login>
  </payload>
</uid-message>`
  },
  {
    label: '注销映射',
    xml: `<uid-message>
  <version>1.0</version>
  <type>update</type>
  <payload>
    <logout>
      <entry name="user1" ip="192.0.2.10"/>
    </logout>
  </payload>
</uid-message>`
  },
  {
    label: '登录与注销组合',
    xml: `<uid-message>
  <version>1.0</version>
  <type>update</type>
  <payload>
    <login>
      <entry name="user1" ip="192.0.2.10" timeout="30"/>
    </login>
    <logout>
      <entry name="user2" ip="192.0.2.11"/>
    </logout>
  </payload>
</uid-message>`
  }
]

const DYNAMIC_REPORT_NAMES = [
  'top-app-summary',
  'top-applications-summary',
  'top-application-categories-summary',
  'top-application-risk-summary',
  'top-application-subcategories-summary',
  'top-application-tech-summary',
  'top-attacker-countries-summary',
  'top-attackers-summary',
  'top-attacks-acc',
  'top-blocked-url-categories-summary',
  'top-blocked-url-summary',
  'top-data-dst-summary',
  'top-data-egress-zones-summary',
  'top-data-filename-summary',
  'top-data-filetype-summary',
  'top-data-ingress-zones-summary',
  'top-data-src-summary',
  'top-dst-summary',
  'top-egress-zones-summary',
  'acc-summary'
]

const PREDEFINED_REPORT_NAMES = [
  'top-applications',
  'top-attackers',
  'bandwidth-trend',
  'top-threats',
  'top-urls'
]

const PERIODS = [
  { value: 'last-60-seconds', label: '最近 60 秒' },
  { value: 'last-15-minutes', label: '最近 15 分钟' },
  { value: 'last-hour', label: '最近 1 小时' },
  { value: 'last-12-hrs', label: '最近 12 小时' },
  { value: 'last-calendar-day', label: '上一自然日' },
  { value: 'last-7-days', label: '最近 7 天' },
  { value: 'last-calendar-week', label: '上一自然周' },
  { value: 'last-30-days', label: '最近 30 天' }
]

const IMPORT_CATEGORIES = [
  'configuration',
  'software',
  'content',
  'anti-virus',
  'url-database',
  'signed-url-database',
  'pandb-url-database',
  'license',
  'certificate',
  'keypair',
  'high-availability-key',
  'private-key',
  'global-protect-client',
  'custom-logo',
  'application-block-page',
  'file-block-page',
  'url-block-page',
  'virus-block-page',
  'ssl-cert-status-page',
  'ssl-optout-text',
  'credential-block-page',
  'credential-coach-text',
  'data-filter-block-page',
  'safe-search-block-page'
]

const EXPORT_CATEGORIES = [
  'configuration',
  'certificate',
  'tech-support',
  'device-state',
  'application-pcap',
  'threat-pcap',
  'filtered-pcap',
  'scheduled-pcap',
  'application-block-page',
  'captive-portal-text',
  'file-block-page',
  'url-block-page',
  'virus-block-page',
  'ssl-cert-status-page',
  'ssl-optout-text'
]

function parseTransferParams(text: string): Record<string, string> {
  const params: Record<string, string> = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const index = line.indexOf('=')
    if (index <= 0) {
      throw new Error(`附加参数格式应为 key=value：${line}`)
    }
    const key = line.slice(0, index).trim()
    const value = line.slice(index + 1).trim()
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(key)) {
      throw new Error(`附加参数名格式不正确：${key}`)
    }
    if (['type', 'key', 'file', 'category'].includes(key)) {
      throw new Error(`不能手动设置保留参数：${key}`)
    }
    if (value.length > 4096 || /[\r\n\0]/.test(value)) {
      throw new Error(`附加参数 ${key} 的值格式不正确`)
    }
    params[key] = value
  }
  return params
}

function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function prettyXml(raw: string): string {
  return raw.replace(/>\s*</g, '>\n<').trim()
}

interface ApiToolsPageProps {
  initialTab?: ToolsTab
  variant?: 'tools' | 'acc'
}

export function ApiToolsPage({
  initialTab = 'userId',
  variant = 'tools'
}: ApiToolsPageProps = {}): JSX.Element {
  const { session, offline, notify, confirm, bumpActivities } = useApp()
  const isAcc = variant === 'acc'
  const [tab, setTab] = useState<ToolsTab>(initialTab)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<RawApiResult | null>(null)

  const [cmd, setCmd] = useState(USER_PRESETS[0].xml)
  const [vsys, setVsys] = useState('')

  const [reporttype, setReporttype] = useState<ReportType>('dynamic')
  const [reportname, setReportname] = useState('top-app-summary')
  const [period, setPeriod] = useState('last-hour')
  const [timeMode, setTimeMode] = useState<'period' | 'custom'>('period')
  const [starttime, setStarttime] = useState('')
  const [endtime, setEndtime] = useState('')
  const [topn, setTopn] = useState('10')

  const [importCategory, setImportCategory] = useState('configuration')
  const [importParams, setImportParams] = useState('')
  const [exportCategory, setExportCategory] = useState('configuration')
  const [exportParams, setExportParams] = useState('')
  const [transferBusy, setTransferBusy] = useState<TransferKind | null>(null)
  const [transferError, setTransferError] = useState('')
  const [transferResult, setTransferResult] = useState<FileTransferResult | null>(null)
  const [transferResultKind, setTransferResultKind] = useState<TransferKind>('import')

  const reportNames = useMemo(() => {
    if (reporttype === 'dynamic') return DYNAMIC_REPORT_NAMES
    if (reporttype === 'predefined') return PREDEFINED_REPORT_NAMES
    return []
  }, [reporttype])

  const switchTab = (next: ToolsTab): void => {
    setTab(next)
    setError('')
    setResult(null)
    setTransferError('')
    setTransferResult(null)
  }

  const copyResult = async (): Promise<void> => {
    if (!result) return
    try {
      await unwrap(window.pa.writeClipboardText(result.raw))
      notify('已复制响应原文', 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  const sendUserId = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setError('')
    if (!cmd.trim()) {
      setError('请输入 uid-message XML')
      return
    }
    const ok = await confirm({
      title: '发送 User-ID 映射',
      message: "通过 type=user-id 发送 IP-用户映射。",
      details: [
        "直接更新运行时映射，不写入候选配置。",
        "错误映射可能影响基于用户的策略匹配。",
        "请核对 XML 与 vsys，并先用测试用户验证。"
      ],
      confirmLabel: '发送映射',
      danger: true
    })
    if (!ok) return
    setBusy(true)
    try {
      const response = await unwrap(window.pa.runUserId({ cmd, vsys: vsys.trim() || undefined }))
      setResult(response)
      notify('User-ID 请求已完成', 'success')
      bumpActivities()
    } catch (err) {
      setResult(null)
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  const loadVersion = async (): Promise<void> => {
    setError('')
    setBusy(true)
    try {
      const response = await unwrap(window.pa.getVersionInfo())
      setResult(response)
    } catch (err) {
      setResult(null)
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  const runReport = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setError('')
    if (!reportname.trim()) {
      setError('请输入报告名称')
      return
    }
    const topnNumber = topn.trim() ? Number(topn) : undefined
    if (topnNumber !== undefined && (!Number.isInteger(topnNumber) || topnNumber < 1 || topnNumber > 1000)) {
      setError("Top N 必须为 1–1000 的整数，或留空。")
      return
    }
    if (reporttype === 'dynamic' && timeMode === 'custom') {
      if (!starttime.trim() || !endtime.trim()) {
        setError('自定义时间范围需要同时填写开始和结束时间')
        return
      }
    }
    const request: ReportRequest = {
      reporttype,
      reportname: reportname.trim(),
      topn: topnNumber
    }
    if (reporttype === 'dynamic') {
      if (timeMode === 'period') request.period = period
      else {
        request.starttime = starttime.trim()
        request.endtime = endtime.trim()
      }
    }
    setBusy(true)
    try {
      const response = await unwrap(window.pa.runReport(request))
      setResult(response)
      notify('报告请求已完成', 'success')
    } catch (err) {
      setResult(null)
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  const copyTransferRaw = async (): Promise<void> => {
    if (!transferResult?.raw) return
    try {
      await unwrap(window.pa.writeClipboardText(transferResult.raw))
      notify('已复制响应原文', 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  const startImport = async (): Promise<void> => {
    setTransferError('')
    const category = importCategory.trim()
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(category)) {
      setTransferError('文件类别格式不正确')
      return
    }
    let params: Record<string, string>
    try {
      params = parseTransferParams(importParams)
    } catch (err) {
      setTransferError((err as Error).message)
      return
    }
    const ok = await confirm({
      title: '导入文件到防火墙',
      message: "将选择本地文件并上传到防火墙。",
      details: [
        `导入类别：${category}${Object.keys(params).length > 0 ? `；附加参数：${Object.keys(params).join('、')}` : ''}`,
        "部分类别会直接安装、更新或导入，不经过候选配置。",
        "导入可能影响设备行为，请确认文件来源。"
      ],
      confirmLabel: '选择文件并导入',
      danger: true
    })
    if (!ok) return
    setTransferBusy('import')
    setTransferResult(null)
    try {
      const response = await unwrap(window.pa.importFile({ category, params }))
      if (response.canceled) {
        notify(response.summary, 'info')
        return
      }
      setTransferResult(response)
      setTransferResultKind('import')
      notify(response.summary, 'success')
      bumpActivities()
    } catch (err) {
      setTransferError(messageOf(err))
    } finally {
      setTransferBusy(null)
    }
  }

  const startExport = async (): Promise<void> => {
    setTransferError('')
    const category = exportCategory.trim()
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(category)) {
      setTransferError('文件类别格式不正确')
      return
    }
    let params: Record<string, string>
    try {
      params = parseTransferParams(exportParams)
    } catch (err) {
      setTransferError((err as Error).message)
      return
    }
    const ok = await confirm({
      title: '导出防火墙文件',
      message: "将从防火墙导出文件并保存到本机。",
      details: [
        `导出类别：${category}${Object.keys(params).length > 0 ? `；附加参数：${Object.keys(params).join('、')}` : ''}`,
        "导出内容可能包含敏感信息，请妥善保管。",
        "异步导出会自动等待并下载。"
      ],
      confirmLabel: '选择保存位置',
      danger: true
    })
    if (!ok) return
    setTransferBusy('export')
    setTransferResult(null)
    try {
      const response = await unwrap(window.pa.exportFile({ category, params }))
      if (response.canceled) {
        notify(response.summary, 'info')
        return
      }
      setTransferResult(response)
      setTransferResultKind('export')
      notify(response.saved ? '文件已导出' : '导出请求已完成', 'success')
      bumpActivities()
    } catch (err) {
      setTransferError(messageOf(err))
    } finally {
      setTransferBusy(null)
    }
  }

  const transferResultPanel = transferResult ? (
    <section className="card api-tools-result">
      <div className="card-heading">
        <div>
          <h3>{transferResultKind === 'import' ? '导入响应' : transferResult.saved ? '导出完成' : '导出响应'}</h3>
          <p>
            {transferResult.summary}
            {transferResult.elapsedMs ? ` · ${transferResult.elapsedMs} ms` : ''}
            {transferResult.saved && transferResult.bytes !== undefined
              ? ` · ${formatBytes(transferResult.bytes)}`
              : ''}
          </p>
        </div>
        {transferResult.raw ? (
          <Button variant="ghost" size="sm" icon={<Copy size={15} />} onClick={() => void copyTransferRaw()}>
            复制
          </Button>
        ) : null}
      </div>
      {transferResult.filePath ? (
        <div className="api-tools-file">
          <span>保存位置</span>
          <code>{transferResult.filePath}</code>
        </div>
      ) : null}
      {transferResult.raw ? (
        <pre className="api-result-xml" tabIndex={0}>
          {prettyXml(transferResult.raw)}
        </pre>
      ) : null}
    </section>
  ) : null

  const resultPanel = result ? (
    <section className="card api-tools-result">
      <div className="card-heading">
        <div>
          <h3>响应</h3>
          <p>耗时 {result.elapsedMs} ms · {result.summary}</p>
        </div>
        <Button variant="ghost" size="sm" icon={<Copy size={15} />} onClick={() => void copyResult()}>
          复制
        </Button>
      </div>
      <pre className="api-result-xml" tabIndex={0}>
        {prettyXml(result.raw)}
      </pre>
    </section>
  ) : null

  return (
    <div className="page api-tools-page">
      <PageHeader
        eyebrow={isAcc ? 'Monitor' : '工具'}
        title={isAcc ? 'ACC' : 'API 工具'}
        description={
          isAcc
            ? "Application Command Center 报告，通过 type=report 查询。"
            : "User-ID、报告、版本与文件传输 API。"
        }
        actions={
          <Badge tone={offline ? 'amber' : 'green'}>{offline ? '离线' : 'API 可用'}</Badge>
        }
      />

      {isAcc ? null : (
        <div className="api-tools-tabs" role="tablist" aria-label="API 工具类型">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'userId'}
            className={tab === 'userId' ? 'is-active' : ''}
            onClick={() => switchTab('userId')}
          >
            <UserRoundCheck size={16} />
            User-ID
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'reports'}
            className={tab === 'reports' ? 'is-active' : ''}
            onClick={() => switchTab('reports')}
          >
            <BarChart3 size={16} />
            报告
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'version'}
            className={tab === 'version' ? 'is-active' : ''}
            onClick={() => switchTab('version')}
          >
            <FileCode2 size={16} />
            版本信息
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'transfer'}
            className={tab === 'transfer' ? 'is-active' : ''}
            onClick={() => switchTab('transfer')}
          >
            <Upload size={16} />
            文件传输
          </button>
        </div>
      )}

      {tab === 'userId' ? (
        <div className="api-tools-grid">
          <section className="card">
            <div className="card-heading">
              <div>
                <h3>User-ID 映射</h3>
                <p>通过 type=user-id 发送 uid-message。</p>
              </div>
              <UserRoundCheck size={20} />
            </div>
            <Notice tone="warning">
              立即影响运行时映射，请谨慎操作。</Notice>
            <form className="form-stack" onSubmit={(event) => void sendUserId(event)}>
              <div className="api-tools-preset-row">
                <span>填入示例：</span>
                {USER_PRESETS.map((preset) => (
                  <Button
                    key={preset.label}
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setCmd(preset.xml)}
                    disabled={busy}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
              <Field label="uid-message XML (cmd)" hint="完整 <uid-message>；支持 login、logout 等。">
                <Textarea
                  value={cmd}
                  onChange={(event) => setCmd(event.target.value)}
                  rows={15}
                  spellCheck={false}
                  className="mono-area"
                  disabled={busy}
                />
              </Field>
              <Field
                label="vsys（可选）"
                hint={`留空时由设备决定；当前设备配置的 vsys 为 ${session.vsys}。`}
              >
                <TextInput
                  value={vsys}
                  onChange={(event) => setVsys(event.target.value)}
                  placeholder={session.vsys}
                  spellCheck={false}
                  disabled={busy}
                />
              </Field>
              <div className="api-tools-actions">
                <Button
                  type="submit"
                  variant="primary"
                  icon={busy ? <Loader2 size={16} className="spin" /> : <Send size={16} />}
                  loading={busy}
                  disabled={offline || busy}
                >
                  发送 User-ID 映射
                </Button>
              </div>
            </form>
          </section>
          <div className="api-tools-output">
            {error ? <Notice tone="danger">{error}</Notice> : null}
            {resultPanel ?? (
              <section className="card api-tools-result api-tools-result-empty">
                <Terminal size={28} />
                <h3>尚无响应</h3>
                <p>发送后会在这里显示设备的原始响应 XML。</p>
              </section>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'reports' ? (
        <div className="api-tools-grid">
          <section className="card">
            <div className="card-heading">
              <div>
                <h3>生成报告</h3>
                <p>支持 dynamic、predefined 与 custom 报告，异步任务自动等待。</p>
              </div>
              <BarChart3 size={20} />
            </div>
            <form className="form-stack" onSubmit={(event) => void runReport(event)}>
              <div className="form-grid-2">
                <Field label="报告类型" required>
                  <SelectInput
                    value={reporttype}
                    onChange={(event) => setReporttype(event.target.value as ReportType)}
                    disabled={busy}
                  >
                    <option value="dynamic">动态报告（dynamic / ACC）</option>
                    <option value="predefined">预定义报告（predefined）</option>
                    <option value="custom">自定义报告（custom）</option>
                  </SelectInput>
                </Field>
                <Field label="报告名称 (reportname)" required hint="可输入下拉建议之外的自定义报告名称。">
                  <DatalistInput
                    options={reportNames}
                    listId="pa-report-name-list"
                    value={reportname}
                    onChange={(event) => setReportname(event.target.value)}
                    placeholder="例如 top-app-summary"
                    spellCheck={false}
                    disabled={busy}
                  />
                </Field>
              </div>
              {reporttype === 'dynamic' ? (
                <>
                  <div className="api-inline-grid">
                    <Field label="时间选择">
                      <SelectInput
                        value={timeMode}
                        onChange={(event) => setTimeMode(event.target.value as 'period' | 'custom')}
                        disabled={busy}
                      >
                        <option value="period">相对时间段（period）</option>
                        <option value="custom">自定义起止时间</option>
                      </SelectInput>
                    </Field>
                    {timeMode === 'period' ? (
                      <Field label="时间段 (period)">
                        <SelectInput
                          value={period}
                          onChange={(event) => setPeriod(event.target.value)}
                          disabled={busy}
                        >
                          {PERIODS.map((item) => (
                            <option key={item.value} value={item.value}>
                              {item.label}（{item.value}）
                            </option>
                          ))}
                        </SelectInput>
                      </Field>
                    ) : (
                      <>
                        <Field label="开始时间 (starttime)" hint="用 + 代替空格，例如 2026/12/21+00:00:00">
                          <TextInput
                            value={starttime}
                            onChange={(event) => setStarttime(event.target.value)}
                            placeholder="2026/12/21+00:00:00"
                            spellCheck={false}
                            disabled={busy}
                          />
                        </Field>
                        <Field label="结束时间 (endtime)" hint="用 + 代替空格。">
                          <TextInput
                            value={endtime}
                            onChange={(event) => setEndtime(event.target.value)}
                            placeholder="2026/12/21+23:59:59"
                            spellCheck={false}
                            disabled={busy}
                          />
                        </Field>
                      </>
                    )}
                  </div>
                </>
              ) : null}
              <Field label="Top N (topn)" hint="可选，1-1000；留空时使用报告默认值。">
                <TextInput
                  value={topn}
                  onChange={(event) => setTopn(event.target.value.replace(/[^\d]/g, ''))}
                  placeholder="10"
                  inputMode="numeric"
                  disabled={busy}
                />
              </Field>
              <div className="api-tools-actions">
                <Button
                  type="submit"
                  variant="primary"
                  icon={busy ? <Loader2 size={16} className="spin" /> : <BarChart3 size={16} />}
                  loading={busy}
                  disabled={offline || busy}
                >
                  生成报告
                </Button>
              </div>
            </form>
          </section>
          <div className="api-tools-output">
            {error ? <Notice tone="danger">{error}</Notice> : null}
            {resultPanel ?? (
              <section className="card api-tools-result api-tools-result-empty">
                <BarChart3 size={28} />
                <h3>尚无报告</h3>
                <p>任务完成后显示设备返回的 XML。</p>
              </section>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'version' ? (
        <div className="api-tools-grid">
          <section className="card">
            <div className="card-heading">
              <div>
                <h3>版本信息</h3>
                <p>通过 type=version 读取版本、型号与多 vsys 信息。</p>
              </div>
              <FileCode2 size={20} />
            </div>
            <div className="api-tools-actions">
              <Button
                variant="primary"
                icon={busy ? <Loader2 size={16} className="spin" /> : <FileCode2 size={16} />}
                loading={busy}
                onClick={() => void loadVersion()}
                disabled={offline || busy}
              >
                读取版本信息
              </Button>
            </div>
          </section>
          <div className="api-tools-output">
            {error ? <Notice tone="danger">{error}</Notice> : null}
            {resultPanel ?? (
              <section className="card api-tools-result api-tools-result-empty">
                <FileCode2 size={28} />
                <h3>尚未读取</h3>
                <p>点击“读取版本信息”获取 type=version 响应。</p>
              </section>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'transfer' ? (
        <div className="api-tools-grid">
          <div className="api-transfer-forms">
            <section className="card">
              <div className="card-heading">
                <div>
                  <h3>导入文件（type=import）</h3>
                  <p>上传本地文件；类别与参数对应 Import Files API。</p>
                </div>
                <Upload size={20} />
              </div>
              <Notice tone="warning">
                部分类别会直接安装或导入，不经过候选配置。</Notice>
              <div className="form-stack">
                <Field
                  label="导入类别 (category)"
                  required
                  hint="类别可自定义；证书参数：certificate-name、format、passphrase、vsys。"
                >
                  <DatalistInput
                    options={IMPORT_CATEGORIES}
                    listId="pa-import-category-list"
                    value={importCategory}
                    onChange={(event) => setImportCategory(event.target.value)}
                    placeholder="configuration"
                    spellCheck={false}
                    disabled={transferBusy !== null}
                  />
                </Field>
                <Field
                  label="附加参数（可选）"
                  hint="每行一个 key=value；例如 vsys=vsys1、certificate-name=my-cert、format=pem、passphrase=...。"
                >
                  <Textarea
                    value={importParams}
                    onChange={(event) => setImportParams(event.target.value)}
                    placeholder={'certificate-name=my-cert\nformat=pem\npassphrase=change-me\nvsys=vsys1'}
                    rows={3}
                    spellCheck={false}
                    className="mono-area"
                    disabled={transferBusy !== null}
                  />
                </Field>
                <div className="api-tools-actions">
                  <Button
                    variant="danger"
                    icon={<Upload size={16} />}
                    loading={transferBusy === 'import'}
                    disabled={offline || transferBusy !== null}
                    onClick={() => void startImport()}
                  >
                    选择文件并导入
                  </Button>
                </div>
              </div>
            </section>

            <section className="card">
              <div className="card-heading">
                <div>
                  <h3>导出文件（type=export）</h3>
                  <p>导出配置、证书、技术支持数据、设备状态或抓包。</p>
                </div>
                <Download size={20} />
              </div>
              <div className="form-stack">
                <Field
                  label="导出类别 (category)"
                  required
                  hint="支持任意官方类别；证书与 PCAP 参数按需填写。"
                >
                  <DatalistInput
                    options={EXPORT_CATEGORIES}
                    listId="pa-export-category-list"
                    value={exportCategory}
                    onChange={(event) => setExportCategory(event.target.value)}
                    placeholder="configuration"
                    spellCheck={false}
                    disabled={transferBusy !== null}
                  />
                </Field>
                <Field
                  label="附加参数（可选）"
                  hint="每行一个 key=value；例如 certificate-name=my-cert、format=pem、passphrase=...、include-key=no、from=20261221。"
                >
                  <Textarea
                    value={exportParams}
                    onChange={(event) => setExportParams(event.target.value)}
                    placeholder={'certificate-name=my-cert\nformat=pem\npassphrase=change-me\ninclude-key=no'}
                    rows={3}
                    spellCheck={false}
                    className="mono-area"
                    disabled={transferBusy !== null}
                  />
                </Field>
                <div className="api-tools-actions">
                  <Button
                    variant="yellow"
                    icon={<Download size={16} />}
                    loading={transferBusy === 'export'}
                    disabled={offline || transferBusy !== null}
                    onClick={() => void startExport()}
                  >
                    导出并保存...
                  </Button>
                </div>
              </div>
            </section>
          </div>
          <div className="api-tools-output">
            {transferError ? <Notice tone="danger">{transferError}</Notice> : null}
            {transferResultPanel ?? (
              <section className="card api-tools-result api-tools-result-empty">
                <Upload size={28} />
                <h3>尚无传输结果</h3>
                <p>显示导入响应或导出保存结果。</p>
              </section>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
