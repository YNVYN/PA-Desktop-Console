import type { JSX } from 'react'
import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  CloudUpload,
  Info,
  Loader2,
  RotateCcw,
  RotateCw,
  ShieldAlert
} from 'lucide-react'
import { useApp } from '../lib/app-context'
import { PENDING_ACTION_LABELS } from '../lib/constants'
import { formatDateTime, timeAgo } from '../lib/format'
import { Badge, Button, Checkbox, Field, Notice, PageHeader, TextInput, Textarea } from '../components/ui'

const STEPS = ['准备', '排队', '提交', '完成']

function stepIndex(status: string): number {
  if (status === 'starting') return 0
  if (status === 'queued') return 1
  if (status === 'running') return 2
  if (status === 'success' || status === 'noop' || status === 'error') return 3
  return -1
}

export function CommitPage(): JSX.Element {
  const {
    pendingEdits,
    commitState,
    runCommit,
    revertCandidateConfig,
    offline,
    confirm,
    notify,
    navigate,
    lastSync
  } = useApp()
  const [description, setDescription] = useState('')
  const [force, setForce] = useState(false)
  const [partial, setPartial] = useState(false)
  const [excludeDeviceNetwork, setExcludeDeviceNetwork] = useState(false)
  const [excludeSharedObjects, setExcludeSharedObjects] = useState(false)
  const [admins, setAdmins] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [reverting, setReverting] = useState(false)
  const running = ['starting', 'queued', 'running'].includes(commitState.status)
  const finished = ['success', 'noop', 'error'].includes(commitState.status)
  const activeStep = stepIndex(commitState.status)

  const revertCandidate = async (): Promise<void> => {
    if (running || reverting || offline) return
    const ok = await confirm({
      title: '恢复到运行配置',
      message: '确定丢弃候选配置中所有尚未提交的更改，恢复到当前运行配置吗？',
      details: [
        '将清除所有管理员在候选配置中的未提交修改，而不仅是本客户端的修改。',
        '防火墙当前生效的运行配置不会改变；此操作不可撤销。'
      ],
      confirmLabel: '恢复到运行配置',
      cancelLabel: '取消',
      danger: true
    })
    if (!ok) return
    setReverting(true)
    try {
      await revertCandidateConfig()
    } catch {
      // The app context already reports the failure.
    } finally {
      setReverting(false)
    }
  }

  const submit = async (): Promise<void> => {
    if (running) return
    if (offline) {
      notify('设备当前不可达，无法提交配置', 'error')
      return
    }
    const adminList = admins
      .split(/[,\n]/)
      .map((name) => name.trim())
      .filter(Boolean)
    if (partial && !excludeDeviceNetwork && !excludeSharedObjects && adminList.length === 0) {
      notify("部分提交需至少选择一项排除范围或指定管理员。", 'error')
      return
    }
    const partialOptions = partial
      ? {
          deviceAndNetworkExcluded: excludeDeviceNetwork,
          sharedObjectsExcluded: excludeSharedObjects,
          admins: adminList
        }
      : undefined
    const scopeText = partial
      ? `部分提交：${[
          excludeDeviceNetwork ? '排除设备与网络配置' : '',
          excludeSharedObjects ? '排除共享对象' : '',
          adminList.length > 0 ? `仅管理员 ${adminList.join('、')}` : ''
        ]
          .filter(Boolean)
          .join('；')}`
      : '完整提交：防火墙上的全部候选配置。'
    const ok = await confirm({
      title: partial ? '部分提交配置' : '提交配置',
      message: partial ? '即将提交选定范围内的候选配置。' : '即将提交防火墙上的全部候选配置。',
      details: [
        `本客户端记录了 ${pendingEdits.length} 项修改。`,
        scopeText,
        ...(force ? ["强制提交前会终止其他非提交任务。"] : []),
        "范围内其他管理员的修改也会被提交。",
        "提交可能需要数分钟，请勿断电或重启管理服务。"
      ],
      confirmLabel: partial ? '开始部分提交' : '开始提交',
      cancelLabel: '取消'
    })
    if (!ok) return
    await runCommit({
      description: description.trim(),
      force,
      partial: partialOptions
    })
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="系统"
        title="提交变更"
        description="修改先写入候选配置，提交后生效。支持完整、强制与部分提交。"
        actions={
          <Button
            variant="secondary"
            icon={<RotateCw size={16} />}
            onClick={() => navigate('dashboard')}
          >
            返回概览
          </Button>
        }
      />

      <div className="commit-layout">
        <div className="commit-main">
          <section className="card commit-card">
            <div className="card-heading">
              <div>
                <h3>提交说明</h3>
                <p>可选；写入配置日志，最多 255 个字符。</p>
              </div>
              <Badge tone={pendingEdits.length > 0 ? 'amber' : 'neutral'}>
                {pendingEdits.length > 0 ? `${pendingEdits.length} 项本地变更` : '无本地记录'}
              </Badge>
            </div>
            <Textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="例如：新增办公区到互联网的 HTTPS 策略"
              rows={3}
              maxLength={255}
              disabled={running}
            />
            <div className="commit-options">
              <Checkbox
                checked={force}
                onChange={(event) => setForce(event.target.checked)}
                label="强制提交：先终止其他非提交任务"
                disabled={running}
              />
              <Checkbox
                checked={partial}
                onChange={(event) => setPartial(event.target.checked)}
                label="部分提交（partial）：仅提交选定范围"
                disabled={running}
              />
              {partial ? (
                <div className="commit-partial-options">
                  <Checkbox
                    checked={excludeSharedObjects}
                    onChange={(event) => setExcludeSharedObjects(event.target.checked)}
                    label="排除共享对象（shared-object）"
                    disabled={running}
                  />
                  <Checkbox
                    checked={excludeDeviceNetwork}
                    onChange={(event) => setExcludeDeviceNetwork(event.target.checked)}
                    label="排除设备与网络配置（device-and-network）"
                    disabled={running}
                  />
                  <Field
                    label="仅提交指定管理员的部分提交（可选）"
                    hint="多个管理员用逗号或换行分隔。"
                  >
                    <TextInput
                      value={admins}
                      onChange={(event) => setAdmins(event.target.value)}
                      placeholder="例如：admin, socadmin"
                      disabled={running}
                      spellCheck={false}
                    />
                  </Field>
                  <Notice tone="info">
                    使用 action=partial；至少选择一项排除范围或填写管理员。</Notice>
                </div>
              ) : null}
            </div>
            <div className="commit-actions">
              <div className="commit-hint">
                <Clock size={15} />
                上次同步：{formatDateTime(lastSync)}（{timeAgo(lastSync)}）
              </div>
              <Button
                variant="yellow"
                size="md"
                icon={<CloudUpload size={18} />}
                loading={running}
                disabled={offline || running}
                onClick={() => void submit()}
              >
                {running ? '提交中...' : partial ? '提交部分配置' : '提交全部候选配置'}
              </Button>
            </div>
            {offline ? (
              <Notice tone="warning">设备不可达，离线状态下不会提交。</Notice>
            ) : null}
          </section>

          <section className="card commit-revert-card">
            <div className="card-heading">
              <div>
                <h3>恢复到运行配置</h3>
                <p>丢弃候选配置中尚未提交的所有更改，不改变当前运行配置。</p>
              </div>
              <RotateCcw size={20} />
            </div>
            <div className="commit-revert-callout">
              <AlertTriangle size={16} />
              <div>
                将清除候选配置里所有管理员的未提交修改，不仅是本客户端的修改；操作不可撤销。
              </div>
            </div>
            <div className="settings-actions">
              <Button
                variant="danger"
                icon={<RotateCcw size={16} />}
                loading={reverting}
                disabled={offline || running || reverting}
                onClick={() => void revertCandidate()}
              >
                {reverting ? '正在恢复...' : '恢复到运行配置'}
              </Button>
            </div>
            {offline ? (
              <Notice tone="warning">设备不可达，离线状态下无法恢复配置。</Notice>
            ) : null}
          </section>

          {commitState.status === 'idle' ? (
            <section className="commit-idle card">
              <div className="commit-idle-icon">
                <CloudUpload size={26} />
              </div>
              <h3>等待提交</h3>
              <p>点击“提交全部候选配置”查看任务进度。</p>
            </section>
          ) : (
            <section className={`card commit-progress-card commit-${commitState.status}`}>
              <div className="commit-progress-head">
                <div>
                  <h3>
                    {commitState.status === 'success'
                      ? '提交成功'
                      : commitState.status === 'error'
                        ? '提交失败'
                        : commitState.status === 'noop'
                          ? '没有需要提交的更改'
                          : '正在提交'}
                  </h3>
                  <p>{commitState.resultMessage || commitState.message || '等待防火墙返回状态...'}</p>
                </div>
                {commitState.jobId ? (
                  <Badge tone="dark">任务 #{commitState.jobId}</Badge>
                ) : null}
              </div>

              <div className="commit-steps">
                {STEPS.map((step, index) => {
                  const done = activeStep > index || commitState.status === 'success' || commitState.status === 'noop'
                  const current = activeStep === index && running
                  const failed = activeStep === index && commitState.status === 'error'
                  return (
                    <div
                      className={`commit-step ${done ? 'is-done' : ''} ${current ? 'is-current' : ''} ${failed ? 'is-failed' : ''}`}
                      key={step}
                    >
                      <span className="commit-step-icon">
                        {failed ? (
                          <AlertTriangle size={15} />
                        ) : done ? (
                          <CheckCircle2 size={15} />
                        ) : current ? (
                          <Loader2 size={15} className="spin" />
                        ) : (
                          <Circle size={15} />
                        )}
                      </span>
                      <span>{step}</span>
                    </div>
                  )
                })}
              </div>

              <div className="commit-progress-track">
                <div
                  className={`commit-progress-bar ${commitState.status === 'error' ? 'is-error' : ''}`}
                  style={{ width: `${Math.max(commitState.progress, commitState.status === 'starting' ? 4 : 0)}%` }}
                />
              </div>
              <div className="commit-progress-meta">
                <span>{commitState.progress}%</span>
                {commitState.jobId ? <span>Job ID {commitState.jobId}</span> : null}
                {commitState.finishedAt ? <span>完成时间 {formatDateTime(commitState.finishedAt)}</span> : null}
              </div>

              {commitState.details && commitState.details.length > 0 ? (
                <div className="commit-details">
                  <button
                    type="button"
                    className="commit-details-toggle"
                    onClick={() => setExpanded((value) => !value)}
                  >
                    {expanded ? '收起任务详情' : `查看任务详情（${commitState.details.length} 行）`}
                  </button>
                  {expanded ? (
                    <pre>
                      {commitState.details.join('\n')}
                    </pre>
                  ) : null}
                </div>
              ) : null}

              {commitState.warnings && commitState.warnings.length > 0 ? (
                <Notice tone="warning">
                  <div className="notice-title">
                    <ShieldAlert size={15} /> 提交警告
                  </div>
                  {commitState.warnings.map((warning, index) => (
                    <div key={index}>{warning}</div>
                  ))}
                </Notice>
              ) : null}

              {commitState.status === 'error' ? (
                <div className="commit-error-actions">
                  <Button variant="secondary" onClick={() => void submit()} disabled={offline || running}>
                    重新提交
                  </Button>
                </div>
              ) : null}

              {finished && commitState.status !== 'error' ? (
                <div className="commit-success-actions">
                  <Button variant="secondary" onClick={() => navigate('dashboard')}>
                    返回设备概览
                  </Button>
                </div>
              ) : null}
            </section>
          )}
        </div>

        <aside className="commit-side">
          <section className="card">
            <div className="card-heading">
              <div>
                <h3>本地记录的变更</h3>
                <p>当前会话中通过本客户端产生的修改</p>
              </div>
            </div>
            {pendingEdits.length === 0 ? (
              <div className="side-empty">
                <Info size={18} />
                <p>无本地记录；其他管理员的变更仍会提交。</p>
              </div>
            ) : (
              <ul className="pending-list side-pending-list">
                {pendingEdits.slice().reverse().map((edit) => (
                  <li key={edit.id}>
                    <span className={`pending-dot pending-${edit.action}`} />
                    <span className="pending-name">{edit.name}</span>
                    <span className="pending-action">
                      {PENDING_ACTION_LABELS[edit.action] ?? edit.action}
                    </span>
                    <span className="pending-time">{timeAgo(edit.time)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card commit-help">
            <div className="card-heading">
              <div>
                <h3>提交前检查</h3>
                <p>降低变更风险</p>
              </div>
            </div>
            <ul className="check-list">
              <li>
                <AlertTriangle size={15} />
                确认策略引用的地址、服务、区域均已存在。
              </li>
              <li>
                <AlertTriangle size={15} />
                确认新增或删除的对象没有被其他策略错误引用。
              </li>
              <li>
                <AlertTriangle size={15} />
                启用 HA 或 Panorama 时，请确认同步范围。</li>
              <li>
                <CheckCircle2 size={15} />
                提交后在任务列表确认结果。</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  )
}
