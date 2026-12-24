import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import type { NatRule } from '@shared/types'
import {
  Copy,
  ArrowDown,
  ArrowUp,
  Network,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Search,
  Trash2
} from 'lucide-react'
import { NatForm } from '../components/forms/NatForm'
import { parseConfigResponse, serializeElement } from '../lib/configSchema'
import type { PathStep } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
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

function natKind(rule: NatRule): { label: string; tone: 'blue' | 'green' | 'violet' | 'amber' } {
  const hasSource = rule.sourceTranslation.type !== 'none'
  const hasDest = Boolean(rule.destinationTranslation.translatedAddress)
  if (hasSource && hasDest) return { label: 'SNAT+DNAT', tone: 'violet' }
  if (hasSource) return { label: 'SNAT', tone: 'blue' }
  if (hasDest) return { label: 'DNAT', tone: 'green' }
  return { label: '未转换', tone: 'amber' }
}

function sourceTranslationPreview(rule: NatRule): string {
  const st = rule.sourceTranslation
  if (st.type === 'none') return '—'
  if (st.type === 'dynamic-ip-and-port') {
    if (st.interfaceAddress) return `接口 ${st.interfaceAddress}`
    return `DIPP ${listPreview(st.translatedAddresses, 2)}`
  }
  if (st.type === 'dynamic-ip') {
    return `动态 IP ${listPreview(st.translatedAddresses, 2)}`
  }
  return `静态 IP ${listPreview(st.translatedAddresses, 1)}${st.biDirectional ? ' · 双向' : ''}`
}

function destinationTranslationPreview(rule: NatRule): string {
  const dt = rule.destinationTranslation
  if (!dt.translatedAddress && !dt.translatedPort) return '—'
  return `${dt.translatedAddress ?? '原地址'}${dt.translatedPort ? `:${dt.translatedPort}` : ''}`
}

function matches(rule: NatRule, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [
    rule.name,
    rule.description,
    rule.service,
    rule.toInterface,
    sourceTranslationPreview(rule),
    destinationTranslationPreview(rule),
    ...rule.tags,
    ...rule.fromZones,
    ...rule.toZones,
    ...rule.sources,
    ...rule.destinations
  ]
    .join(' ')
    .toLowerCase()
    .includes(needle)
}

export function NatPoliciesPage(): JSX.Element {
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
  const [form, setForm] = useState<{ record?: NatRule } | null>(null)
  const filtered = useMemo(
    () => snapshot.natRules.filter((rule) => matches(rule, query)),
    [snapshot.natRules, query]
  )
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filtered, query)
  const loading = refreshing && !updatedAt.natRules && snapshot.natRules.length === 0

  const duplicate = async (rule: NatRule): Promise<void> => {
    if (offline) return
    const name = uniqueCopyName(rule.name, snapshot.natRules.map((item) => item.name), 63)
    try {
      const vsys = (session.vsys ?? '').trim() || 'vsys1'
      const base = `/config/devices/entry[@name='localhost.localdomain']/vsys/entry[@name='${vsys}']/rulebase/nat/rules`
      const steps: PathStep[] = [
        { key: 'devices' },
        { key: 'entry', name: 'localhost.localdomain' },
        { key: 'vsys' },
        { key: 'entry', name: vsys },
        { key: 'rulebase' },
        { key: 'nat' },
        { key: 'rules' }
      ]
      const response = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: base }))
      const tree = parseConfigResponse(response.raw, steps)
      const entry = tree?.children.find(
        (child) => child.tag === 'entry' && child.attributes.name === rule.name
      )
      if (!entry) throw new Error('未找到原始 NAT 规则数据，无法复制')
      entry.attributes.name = name
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: base,
          element: serializeElement(entry)
        })
      )
      await refresh(['natRules'])
      notify(`已复制 NAT 策略“${rule.name}”为“${name}”`, 'success')
    } catch (err) {
      notify(`复制失败：${messageOf(err)}`, 'error')
    }
  }

  const remove = async (rule: NatRule): Promise<void> => {
    const ok = await confirm({
      title: '删除 NAT 策略',
      message: `确定删除 NAT 策略“${rule.name}”吗？`,
      details: ['删除会立即写入防火墙候选配置，提交后生效。'],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await deleteRecord('natRules', rule.name)
      notify(`已删除 NAT 策略“${rule.name}”`, 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  const toggle = async (rule: NatRule): Promise<void> => {
    try {
      await updateRecord('natRules', rule.name, { ...rule, disabled: !rule.disabled })
      notify(`已${rule.disabled ? '启用' : '停用'} NAT 策略“${rule.name}”`, 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  const move = async (rule: NatRule, direction: 'up' | 'down'): Promise<void> => {
    const rules = snapshot.natRules
    const index = rules.findIndex((item) => item.name === rule.name)
    if (direction === 'up') {
      if (index <= 0) return
      try {
        await moveRule('natRules', rule.name, 'before', rules[index - 1].name)
        notify(`已将“${rule.name}”上移`, 'success')
      } catch (err) {
        notify(messageOf(err), 'error')
      }
    } else {
      if (index < 0 || index >= rules.length - 1) return
      try {
        await moveRule('natRules', rule.name, 'after', rules[index + 1].name)
        notify(`已将“${rule.name}”下移`, 'success')
      } catch (err) {
        notify(messageOf(err), 'error')
      }
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="策略"
        title="NAT 策略"
        description="管理源/目的地址转换；规则按从上到下匹配。"
        actions={
          <Button
            variant="primary"
            icon={<Plus size={17} />}
            onClick={() => setForm({})}
            disabled={offline}
          >
            新建 NAT 策略
          </Button>
        }
      />

      <div className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索名称、区域、地址、转换地址..."
          />
          <div className="toolbar-meta">
            {query ? <Badge tone="blue">筛选出 {total} 条</Badge> : <span>共 {snapshot.natRules.length} 条</span>}
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={6} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Network size={24} />}
            title={query ? '没有匹配的 NAT 策略' : '还没有 NAT 策略'}
            description={
              query ? '请尝试调整搜索关键词。' : "创建前请先配置源区域和目的区域。"
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>清除搜索</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm({})} disabled={offline}>
                  新建 NAT 策略
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table rule-table nat-table">
                <thead>
                  <tr>
                    <th style={{ width: '42px' }}>#</th>
                    <th style={{ width: '14%' }}>策略名称</th>
                    <th style={{ width: '10%' }}>区域</th>
                    <th style={{ width: '15%' }}>源 → 目的</th>
                    <th style={{ width: '9%' }}>服务</th>
                    <th style={{ width: '14%' }}>源转换</th>
                    <th style={{ width: '10%' }}>目的转换</th>
                    <th style={{ width: '7%' }}>状态</th>
                    <th className="col-actions">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((rule) => {
                    const index = snapshot.natRules.findIndex((item) => item.name === rule.name)
                    const kind = natKind(rule)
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
                          <div className="cell-sub">
                            <Badge tone={kind.tone}>{kind.label}</Badge>
                          </div>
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
                            <span title={rule.sources.join(', ')}>{listPreview(rule.sources, 1)}</span>
                            <span className="direction-arrow">→</span>
                            <span title={rule.destinations.join(', ')}>{listPreview(rule.destinations, 1)}</span>
                          </div>
                        </td>
                        <td className="muted">{rule.service}</td>
                        <td>
                          <span className="cell-description" title={sourceTranslationPreview(rule)}>
                            {sourceTranslationPreview(rule)}
                          </span>
                        </td>
                        <td>
                          <span className="cell-description" title={destinationTranslationPreview(rule)}>
                            {destinationTranslationPreview(rule)}
                          </span>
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
                              disabled={offline || index >= snapshot.natRules.length - 1}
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
        <NatForm key={form.record?.name ?? 'new'} record={form.record} onClose={() => setForm(null)} />
      ) : null}
    </div>
  )
}
