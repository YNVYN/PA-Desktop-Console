import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import {
  Copy,
  FileCode2,
  Play,
  RefreshCw,
  ShieldAlert,
  Terminal
} from 'lucide-react'
import type { RawApiAction, RawApiRequest, RawApiResult } from '@shared/types'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  Badge,
  Button,
  Checkbox,
  Field,
  Notice,
  PageHeader,
  SelectInput,
  TextInput,
  Textarea
} from '../components/ui'

const ACTIONS: Array<{
  value: RawApiAction
  label: string
  hint?: string
}> = [
  { value: 'op', label: '运行命令 (op)', hint: 'type=op，执行 show/request 等命令' },
  { value: 'get', label: '读取配置 (get)', hint: "读取候选或运行配置。" },
  { value: 'show', label: '读取配置 (show)', hint: 'type=config&action=show' },
  { value: 'complete', label: '补全 (complete)', hint: '按 XPath 获取 API 补全值' },
  { value: 'set', label: '写入/合并 (set)', hint: '写入 XPath 所指向的容器' },
  { value: 'edit', label: '替换条目 (edit)', hint: '替换 XPath 所指向的条目' },
  { value: 'delete', label: '删除条目 (delete)', hint: '删除 XPath 所指向的条目' },
  { value: 'move', label: '移动条目 (move)', hint: '调整规则等条目的顺序' },
  { value: 'rename', label: '重命名条目 (rename)', hint: '重命名条目并保留引用' },
  { value: 'clone', label: '克隆条目 (clone)', hint: '从已有条目复制新条目' },
  {
    value: 'override',
    label: '覆盖模板 (override)',
    hint: "覆盖 Panorama 模板节点（action=override）。"
  },
  {
    value: 'multi-move',
    label: '批量移动 (multi-move)',
    hint: "批量移动条目（action=multi-move）。"
  },
  {
    value: 'multi-clone',
    label: '批量克隆 (multi-clone)',
    hint: "批量克隆条目（action=multi-clone）。"
  }
]

const WRITE_ACTIONS = new Set<RawApiAction>([
  'set',
  'edit',
  'delete',
  'move',
  'rename',
  'clone',
  'override',
  'multi-move',
  'multi-clone'
])

const ELEMENT_ACTIONS = new Set<RawApiAction>([
  'set',
  'edit',
  'override',
  'multi-move',
  'multi-clone'
])

const DEVICE_XPATH = "/config/devices/entry[@name='localhost.localdomain']"

interface Preset {
  label: string
  action: RawApiAction
  xpath?: string
  running?: boolean
  command?: string
}

function prettyXml(raw: string): string {
  return raw.replace(/>\s*</g, '>\n<').trim()
}

export function ApiExplorerPage(): JSX.Element {
  const { session, offline, notify, confirm, refresh } = useApp()
  const vsysPath = `${DEVICE_XPATH}/vsys/entry[@name='${session.vsys}']`
  const presets = useMemo<Preset[]>(
    () => [
      { label: '设备概览：运行配置', action: 'get', xpath: DEVICE_XPATH, running: true },
      { label: '完整候选配置', action: 'get', xpath: '/config' },
      {
        label: '当前 vsys 候选配置',
        action: 'get',
        xpath: vsysPath
      },
      { label: '当前 vsys 地址对象', action: 'get', xpath: `${vsysPath}/address` },
      { label: '当前 vsys 安全策略', action: 'get', xpath: `${vsysPath}/rulebase/security` },
      { label: '当前 vsys NAT 策略', action: 'get', xpath: `${vsysPath}/rulebase/nat` },
      { label: '网络接口', action: 'get', xpath: `${DEVICE_XPATH}/network/interface` },
      { label: '共享对象', action: 'get', xpath: '/config/shared' },
      {
        label: '查看所有后台任务',
        action: 'op',
        command: '<show><jobs><all/></jobs></show>'
      },
      {
        label: '查看系统信息',
        action: 'op',
        command: '<show><system><info/></system></show>'
      }
    ],
    [vsysPath]
  )

  const [action, setAction] = useState<RawApiAction>('get')
  const [xpath, setXpath] = useState(vsysPath)
  const [running, setRunning] = useState(false)
  const [element, setElement] = useState(
    '<entry name="EXAMPLE"><description>replace me</description></entry>'
  )
  const [command, setCommand] = useState('<show><system><info/></system></show>')
  const [where, setWhere] = useState<'after' | 'before' | 'top' | 'bottom'>('after')
  const [dst, setDst] = useState('')
  const [newname, setNewname] = useState('')
  const [from, setFrom] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<RawApiResult | null>(null)

  const actionInfo = ACTIONS.find((item) => item.value === action)
  const isConfigAction = action !== 'op'
  const isWrite = WRITE_ACTIONS.has(action)

  const applyPreset = (label: string): void => {
    const preset = presets.find((item) => item.label === label)
    if (!preset) return
    setAction(preset.action)
    if (preset.xpath !== undefined) setXpath(preset.xpath)
    if (preset.running !== undefined) setRunning(preset.running)
    if (preset.command !== undefined) setCommand(preset.command)
    setError('')
  }

  const execute = async (): Promise<void> => {
    setError('')
    if (isWrite || action === 'op') {
      const ok = await confirm({
        title: action === 'op' ? '执行运行命令' : '直接写入候选配置',
        message:
          action === 'op'
            ? '将直接执行下面的 PAN-OS 运行命令。'
            : "跳过表单校验，直接写入候选配置。",
        details:
          action === 'op'
            ? [
                "请确认命令无副作用，或已知晓其影响。",
                '错误的运行命令可能影响设备状态或业务。'
              ]
            : [
                "错误结构可能被设备拒绝，或提交后影响业务。",
                "不自动提交；需另行执行 Commit。",
                "请确认 XPath、XML 元素与完整条目。"
              ],
        confirmLabel: '执行',
        danger: true
      })
      if (!ok) return
    }

    const request: RawApiRequest = { action }
    if (isConfigAction) {
      request.xpath = xpath
      request.running = running
      if (ELEMENT_ACTIONS.has(action)) request.element = element
      if (action === 'move') {
        request.where = where
        if (where === 'before' || where === 'after') request.dst = dst
      }
      if (action === 'rename') request.newname = newname
      if (action === 'clone') {
        request.from = from
        request.newname = newname
      }
    } else {
      request.command = command
    }

    setBusy(true)
    try {
      const response = await unwrap(window.pa.executeRawApi(request))
      setResult(response)
      notify('API 请求执行成功', 'success')
      if (isWrite) void refresh()
    } catch (err) {
      setResult(null)
      setError(messageOf(err))
      notify(messageOf(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  const copyResult = async (): Promise<void> => {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.raw)
      notify('已复制原始响应', 'success')
    } catch {
      notify('复制失败，请手动选择响应文本', 'error')
    }
  }

  return (
    <div className="page api-explorer-page">
      <PageHeader
        eyebrow="系统"
        title="API 工作台"
        description="直接调用 PAN-OS XML API，覆盖全部配置节点与运行命令。"
        actions={
          <Badge tone={offline ? 'amber' : 'green'}>{offline ? '离线' : 'API 可用'}</Badge>
        }
      />

      <Notice tone="warning">
        <ShieldAlert size={15} /> 高级工具：XML 写入跳过校验，直接进入候选配置；需另行 Commit。完整表单请用原版 Web UI。</Notice>

      <div className="api-explorer-layout">
        <section className="card api-request-card">
          <div className="card-heading">
            <div>
              <h3>请求</h3>
              <p>请求使用当前设备的 API 密钥与 HTTPS。</p>
            </div>
            <Terminal size={20} />
          </div>

          <div className="api-preset-row">
            <Field label="常用模板" hint="选择后填入操作与 XPath/命令，可继续修改。">
              <SelectInput defaultValue="" onChange={(event) => applyPreset(event.target.value)}>
                <option value="">选择常用模板...</option>
                {presets.map((preset) => (
                  <option key={preset.label} value={preset.label}>
                    {preset.label}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="操作" hint={actionInfo?.hint}>
              <SelectInput
                value={action}
                onChange={(event) => {
                  setAction(event.target.value as RawApiAction)
                  setError('')
                }}
              >
                {ACTIONS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </SelectInput>
            </Field>
          </div>

          {isConfigAction ? (
            <>
              <Field
                label="XPath"
                hint={
                  action === 'set'
                    ? "set：XPath 指向容器；element 为新对象。"
                    : action === 'edit'
                      ? 'edit 的 XPath 指向条目，例如 .../address/entry[@name="OBJECT"]。'
                      : action === 'clone'
                        ? "clone：XPath 指向目标容器；from 为源条目名称或 XPath。"
                        : action === 'override' || action === 'multi-move' || action === 'multi-clone'
                          ? "XPath 指向目标容器或节点；element 为完整动作 XML。"
                          : "可带筛选，例如 entry[@name=\"OBJECT\"]。"
                }
              >
                <Textarea
                  value={xpath}
                  onChange={(event) => setXpath(event.target.value)}
                  rows={3}
                  spellCheck={false}
                  className="mono-area"
                  placeholder="/config/..."
                />
              </Field>

              {action === 'get' || action === 'show' ? (
                <Checkbox
                  checked={running}
                  onChange={(event) => setRunning(event.target.checked)}
                  label="读取运行配置 (running=yes)"
                />
              ) : null}

              {ELEMENT_ACTIONS.has(action) ? (
                <Field
                  label={action === 'multi-move' || action === 'multi-clone' ? 'XML 元素 / 批量列表' : 'XML 元素'}
                  hint={
                    action === 'override'
                      ? '完整 XML 元素；会覆盖模板节点中对应字段。'
                      : action === 'multi-move' || action === 'multi-clone'
                        ? "完整 XML，通常包含 selected-list 与批量节点。"
                        : "必须是完整 XML 元素；未知字段原样发送。"
                  }
                >
                  <Textarea
                    value={element}
                    onChange={(event) => setElement(event.target.value)}
                    rows={8}
                    spellCheck={false}
                    className="mono-area"
                  />
                </Field>
              ) : null}

              {action === 'move' ? (
                <>
                  <div className="api-inline-grid">
                    <Field label="位置 (where)">
                      <SelectInput
                        value={where}
                        onChange={(event) =>
                          setWhere(event.target.value as 'after' | 'before' | 'top' | 'bottom')
                        }
                      >
                        <option value="after">after（目标之后）</option>
                        <option value="before">before（目标之前）</option>
                        <option value="top">top（最前）</option>
                        <option value="bottom">bottom（最后）</option>
                      </SelectInput>
                    </Field>
                    {where === 'before' || where === 'after' ? (
                      <Field label="目标 XPath (dst)" hint="参照条目或规则的 XPath。">
                        <TextInput
                          value={dst}
                          onChange={(event) => setDst(event.target.value)}
                          spellCheck={false}
                          placeholder="/config/..."
                        />
                      </Field>
                    ) : null}
                  </div>
                </>
              ) : null}

              {action === 'rename' ? (
                <Field label="新名称 (newname)" hint="不能与同级已有名称重复。">
                  <TextInput
                    value={newname}
                    onChange={(event) => setNewname(event.target.value)}
                    spellCheck={false}
                  />
                </Field>
              ) : null}

              {action === 'clone' ? (
                <div className="api-inline-grid">
                  <Field label="源条目 (from)" hint="源条目的名称，或设备要求的源 XPath。">
                    <TextInput
                      value={from}
                      onChange={(event) => setFrom(event.target.value)}
                      spellCheck={false}
                      placeholder="SOURCE_OBJECT"
                    />
                  </Field>
                  <Field label="新名称 (newname)">
                    <TextInput
                      value={newname}
                      onChange={(event) => setNewname(event.target.value)}
                      spellCheck={false}
                      placeholder="CLONED_OBJECT"
                    />
                  </Field>
                </div>
              ) : null}
            </>
          ) : (
            <Field
              label="命令 XML (cmd)"
              hint="例如 <show><system><info/></system></show>；不含外层 <request>。"
            >
              <Textarea
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                rows={9}
                spellCheck={false}
                className="mono-area"
              />
            </Field>
          )}

          {error ? (
            <Notice tone="danger">
              <ShieldAlert size={15} /> {error}
            </Notice>
          ) : null}

          <div className="settings-actions">
            <Button
              variant="primary"
              icon={action === 'op' && !isWrite ? <Play size={16} /> : <Terminal size={16} />}
              loading={busy}
              disabled={offline}
              onClick={() => void execute()}
            >
              {isWrite ? '写入候选配置' : action === 'op' ? '执行命令' : '发送请求'}
            </Button>
            {offline ? <span className="settings-hint">设备当前不可达，恢复连接后可执行请求。</span> : null}
          </div>
        </section>

        <section className="card api-result-card">
          <div className="card-heading">
            <div>
              <h3>响应</h3>
              <p>
                {result
                  ? `操作成功 · ${result.elapsedMs} ms${result.summary ? ` · ${result.summary}` : ''}`
                  : '执行请求后在此显示设备返回的原始 XML。'}
              </p>
            </div>
            <div className="api-result-actions">
              <button
                type="button"
                className="icon-btn"
                title="复制原始响应"
                aria-label="复制原始响应"
                disabled={!result}
                onClick={() => void copyResult()}
              >
                <Copy size={16} />
              </button>
            </div>
          </div>
          {result ? (
            <pre className="api-result-xml" tabIndex={0}>
              {prettyXml(result.raw)}
            </pre>
          ) : (
            <div className="api-result-empty">
              <FileCode2 size={30} />
              <p>尚无响应</p>
              <span>只读操作可直接执行；写入和运行命令会要求确认。</span>
            </div>
          )}
        </section>
      </div>

      <div className="api-explorer-footer">
        <span>
          <RefreshCw size={14} /> 写入成功后刷新本地缓存；运行命令后请手动刷新。</span>
        <span>
          <FileCode2 size={14} /> 支持全部配置动作；完整表单请使用原版 Web UI。</span>
      </div>
    </div>
  )
}
