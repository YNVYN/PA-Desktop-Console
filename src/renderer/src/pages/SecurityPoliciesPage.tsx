import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import type { SecurityRule } from '@shared/types'
import {
  Copy,
  ArrowDown,
  ArrowUp,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Search,
  ShieldCheck,
  Trash2
} from 'lucide-react'
import { RuleForm } from '../components/forms/RuleForm'
import { parseConfigResponse, serializeElement } from '../lib/configSchema'
import type { PathStep } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { RULE_ACTION_LABELS, RULE_ACTION_OPTIONS } from '../lib/constants'
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  PageHeader,
  Pagination,
  SearchInput,
  SkeletonRows
} from '../components/ui'

function listPreview(values: string[], max = 2): string {
  if (values.length === 0) return 'any'
  if (values.length <= max) return values.join(', ')
  return `${values.slice(0, max).join(', ')} +${values.length - max}`
}

function actionTone(action: string): 'green' | 'red' | 'amber' | 'violet' | 'neutral' {
  if (action === 'allow') return 'green'
  if (action === 'deny') return 'red'
  if (action === 'drop') return 'amber'
  if (action === 'reset-client' || action === 'reset-server' || action === 'reset-both') return 'violet'
  return 'neutral'
}

function matches(rule: SecurityRule, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [
    rule.name,
    rule.description,
    rule.action,
    RULE_ACTION_LABELS[rule.action] ?? '',
    rule.logSetting,
    rule.schedule,
    ...rule.tags,
    ...rule.fromZones,
    ...rule.toZones,
    ...rule.sources,
    ...rule.destinations,
    ...rule.applications,
    ...rule.services
  ]
    .join(' ')
    .toLowerCase()
    .includes(needle)
}

export function SecurityPoliciesPage({ embedded = false }: { embedded?: boolean } = {}): JSX.Element {
  const {
    snapshot,
    updatedAt,
    refreshing,
    offline,
    updateRecord,
    createRecord,
    deleteRecord,
    moveRule,
    notify,
    confirm,
    refresh,
    session
  } = useApp()
  const [query, setQuery] = useState('')
  const [actionFilter, setActionFilter] = useState('all')
  const [form, setForm] = useState<{ record?: SecurityRule } | null>(null)

  const filtered = useMemo(
    () =>
      snapshot.securityRules.filter(
        (rule) =>
          (actionFilter === 'all' || rule.action === actionFilter) && matches(rule, query)
      ),
    [snapshot.securityRules, query, actionFilter]
  )
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filtered, query)
  const loading = refreshing && !updatedAt.securityRules && snapshot.securityRules.length === 0

  const duplicate = async (rule: SecurityRule): Promise<void> => {
    if (offline) return
    const name = uniqueCopyName(rule.name, snapshot.securityRules.map((item) => item.name), 63)
    try {
      const vsys = (session.vsys ?? '').trim() || 'vsys1'
      const base = `/config/devices/entry[@name='localhost.localdomain']/vsys/entry[@name='${vsys}']/rulebase/security/rules`
      const steps: PathStep[] = [
        { key: 'devices' },
        { key: 'entry', name: 'localhost.localdomain' },
        { key: 'vsys' },
        { key: 'entry', name: vsys },
        { key: 'rulebase' },
        { key: 'security' },
        { key: 'rules' }
      ]
      const response = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: base }))
      const tree = parseConfigResponse(response.raw, steps)
      const entry = tree?.children.find(
        (child) => child.tag === 'entry' && child.attributes.name === rule.name
      )
      if (!entry) throw new Error('未找到原始规则数据，无法复制')
      entry.attributes.name = name
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: base,
          element: serializeElement(entry)
        })
      )
      await refresh(['securityRules'])
      notify(`已复制安全策略“${rule.name}”为“${name}”`, 'success')
    } catch (err) {
      notify(`复制失败：${messageOf(err)}`, 'error')
    }
  }

  const remove = async (rule: SecurityRule): Promise<void> => {
    const ok = await confirm({
      title: '删除安全策略',
      message: `确定删除策略“${rule.name}”吗？`,
      details: ['删除会立即写入防火墙候选配置，提交后生效。', '请确认没有其他策略依赖此规则的顺序。'],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await deleteRecord('securityRules', rule.name)
      notify(`已删除安全策略“${rule.name}”`, 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  const toggle = async (rule: SecurityRule): Promise<void> => {
    try {
      await updateRecord('securityRules', rule.name, { ...rule, disabled: !rule.disabled })
      notify(`已${rule.disabled ? '启用' : '停用'}策略“${rule.name}”`, 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  const move = async (rule: SecurityRule, direction: 'up' | 'down'): Promise<void> => {
    const rules = snapshot.securityRules
    const index = rules.findIndex((item) => item.name === rule.name)
    if (direction === 'up') {
      if (index <= 0) return
      try {
        await moveRule('securityRules', rule.name, 'before', rules[index - 1].name)
        notify(`已将“${rule.name}”上移`, 'success')
      } catch (err) {
        notify(messageOf(err), 'error')
      }
    } else {
      if (index < 0 || index >= rules.length - 1) return
      try {
        await moveRule('securityRules', rule.name, 'after', rules[index + 1].name)
        notify(`已将“${rule.name}”下移`, 'success')
      } catch (err) {
        notify(messageOf(err), 'error')
      }
    }
  }

  return (
    <div className={embedded ? 'security-policy-embedded' : 'page'}>
      {!embedded ? (
        <PageHeader
          eyebrow="策略"
          title="安全策略"
          description="规则按从上到下匹配；列表顺序即规则顺序。"
          actions={
            <Button
              variant="primary"
              icon={<Plus size={17} />}
              onClick={() => setForm({})}
              disabled={offline}
            >
              新建安全策略
            </Button>
          }
        />
      ) : (
        <div className="security-policy-embedded-actions">
          <span>规则按从上到下匹配；列表顺序即规则顺序。</span>
          <Button
            variant="primary"
            icon={<Plus size={16} />}
            onClick={() => setForm({})}
            disabled={offline}
          >
            新建安全策略
          </Button>
        </div>
      )}

      <div className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索策略名称、区域、地址、应用、服务..."
          />
          <div className="toolbar-filter">
            <select value={actionFilter} onChange={(event) => setActionFilter(event.target.value)}>
              <option value="all">全部动作</option>
              {RULE_ACTION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="toolbar-meta">
            {query || actionFilter !== 'all' ? (
              <Badge tone="blue">筛选出 {total} 条</Badge>
            ) : (
              <span>共 {snapshot.securityRules.length} 条</span>
            )}
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={7} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={query || actionFilter !== 'all' ? <Search size={24} /> : <ShieldCheck size={24} />}
            title={query || actionFilter !== 'all' ? '没有匹配的安全策略' : '还没有安全策略'}
            description={
              query || actionFilter !== 'all'
                ? '请尝试调整搜索关键词或动作筛选。'
                : "新建后请核对区域、地址、应用与服务，再提交。"
            }
            action={
              query || actionFilter !== 'all' ? (
                <Button
                  onClick={() => {
                    setQuery('')
                    setActionFilter('all')
                  }}
                >
                  清除筛选
                </Button>
              ) : (
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm({})} disabled={offline}>
                  新建安全策略
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table rule-table">
                <thead>
                  <tr>
                    <th style={{ width: '42px' }}>#</th>
                    <th style={{ width: '20%' }}>策略名称</th>
                    <th style={{ width: '12%' }}>区域</th>
                    <th style={{ width: '18%' }}>源 → 目的</th>
                    <th style={{ width: '17%' }}>应用 / 服务</th>
                    <th style={{ width: '8%' }}>动作</th>
                    <th style={{ width: '7%' }}>状态</th>
                    <th className="col-actions">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((rule) => {
                    const index = snapshot.securityRules.findIndex((item) => item.name === rule.name)
                    return (
                      <tr key={rule.name} className={rule.disabled ? 'row-disabled' : ''}>
                        <td className="rule-index">{index + 1}</td>
                        <td>
                          <button
                            type="button"
                            className="link-cell"
                            onClick={() => setForm({ record: rule })}
                            disabled={offline}
                          >
                            {rule.name}
                          </button>
                          {rule.description ? (
                            <div className="cell-sub" title={rule.description}>
                              {rule.description}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <div className="direction-cell">
                            <span>{listPreview(rule.fromZones, 1)}</span>
                            <span className="direction-arrow">→</span>
                            <span>{listPreview(rule.toZones, 1)}</span>
                          </div>
                        </td>
                        <td>
                          <div className="direction-cell">
                            <span title={rule.sources.join(', ')}>{listPreview(rule.sources, 2)}</span>
                            <span className="direction-arrow">→</span>
                            <span title={rule.destinations.join(', ')}>{listPreview(rule.destinations, 2)}</span>
                          </div>
                        </td>
                        <td>
                          <div className="stack-line">
                            <span title={rule.applications.join(', ')}>{listPreview(rule.applications, 2)}</span>
                            <span className="cell-sub" title={rule.services.join(', ')}>
                              {listPreview(rule.services, 2)}
                            </span>
                          </div>
                        </td>
                        <td>
                          <Badge tone={actionTone(rule.action)}>
                            {RULE_ACTION_LABELS[rule.action] ?? rule.action}
                          </Badge>
                        </td>
                        <td>
                          <Badge tone={rule.disabled ? 'amber' : 'green'}>
                            {rule.disabled ? '已停用' : '启用'}
                          </Badge>
                        </td>
                        <td className="col-actions">
                          <div className="row-actions">
                            <IconButton
                              label="上移"
                              disabled={offline || index <= 0}
                              onClick={() => void move(rule, 'up')}
                            >
                              <ArrowUp size={15} />
                            </IconButton>
                            <IconButton
                              label="下移"
                              disabled={offline || index >= snapshot.securityRules.length - 1}
                              onClick={() => void move(rule, 'down')}
                            >
                              <ArrowDown size={15} />
                            </IconButton>
                            <IconButton
                              label={rule.disabled ? '启用' : '停用'}
                              disabled={offline}
                              onClick={() => void toggle(rule)}
                            >
                              {rule.disabled ? <Power size={15} /> : <PowerOff size={15} />}
                            </IconButton>
                            <IconButton
                              label="复制"
                              disabled={offline}
                              onClick={() => void duplicate(rule)}
                            >
                              <Copy size={15} />
                            </IconButton>
                            <IconButton
                              label="编辑"
                              disabled={offline}
                              onClick={() => setForm({ record: rule })}
                            >
                              <Pencil size={15} />
                            </IconButton>
                            <IconButton
                              label="删除"
                              tone="danger"
                              disabled={offline}
                              onClick={() => void remove(rule)}
                            >
                              <Trash2 size={15} />
                            </IconButton>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </div>

      {form ? (
        <RuleForm key={form.record?.name ?? 'new'} record={form.record} onClose={() => setForm(null)} />
      ) : null}
    </div>
  )
}
