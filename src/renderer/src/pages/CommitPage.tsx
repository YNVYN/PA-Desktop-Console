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
  RotateCw,
  ShieldAlert
} from 'lucide-react'
import { useApp } from '../lib/app-context'
import { PENDING_ACTION_LABELS } from '../lib/constants'
import { formatDateTime, timeAgo } from '../lib/format'
import { Badge, Button, Notice, PageHeader, Textarea } from '../components/ui'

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
    offline,
    confirm,
    notify,
    navigate,
    lastSync
  } = useApp()
  const [description, setDescription] = useState('')
  const [expanded, setExpanded] = useState(false)
  const running = ['starting', 'queued', 'running'].includes(commitState.status)
  const finished = ['success', 'noop', 'error'].includes(commitState.status)
  const activeStep = stepIndex(commitState.status)

  const submit = async (): Promise<void> => {
    if (running) return
    if (offline) {
      notify('设备当前不可达，无法提交配置', 'error')
      return
    }
    const ok = await confirm({
      title: '提交配置',
      message: '即将提交防火墙上的全部候选配置。',
      details: [
        `本客户端记录了 ${pendingEdits.length} 项修改。`,
        '其他管理员在设备上所做的修改也会被一并提交。',
        '提交过程可能需要数分钟，请不要关闭设备电源或重启管理服务。',
        '此客户端执行完整提交，不支持部分提交。'
      ],
      confirmLabel: '开始提交',
      cancelLabel: '取消'
    })
    if (!ok) return
    await runCommit(description.trim())
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="系统"
        title="提交变更"
        description="PAN-OS 的对象与策略修改先进入候选配置，只有提交后才会生效。"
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
                <p>可选。提交说明会写入设备配置日志（最多 255 个字符）。</p>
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
                {running ? '提交中...' : '提交全部候选配置'}
              </Button>
            </div>
            {offline ? (
              <Notice tone="warning">设备当前不可达。请检查网络后重试连接，离线状态下不会调用提交接口。</Notice>
            ) : null}
          </section>

          {commitState.status === 'idle' ? (
            <section className="commit-idle card">
              <div className="commit-idle-icon">
                <CloudUpload size={26} />
              </div>
              <h3>等待提交</h3>
              <p>点击上方的“提交全部候选配置”，这里会显示任务 ID、实时进度和提交结果。</p>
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
                <p>没有本地记录。如果其他管理员改过配置，这里不会显示，但提交仍会应用那些变更。</p>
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
                如果设备启用了 HA 或 Panorama 管理，请确认变更同步范围。
              </li>
              <li>
                <CheckCircle2 size={15} />
                提交后可查看任务列表，确认结果为 Configuration committed successfully。
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  )
}
