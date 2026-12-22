import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AddressGroup } from '@shared/types'
import { Copy, Check, Layers3, Minus, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { AddressGroupForm } from '../components/forms/AddressGroupForm'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { addressGroupUsage, referenceList } from '../lib/references'
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  IconButton,
  PageHeader,
  Pagination,
  SearchInput,
  SkeletonRows
} from '../components/ui'
import '../components/BulkSelection.css'

function matches(group: AddressGroup, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [group.name, group.filter, group.description, ...group.members, ...group.tags]
    .join(' ')
    .toLowerCase()
    .includes(needle)
}

interface BulkCheckboxProps {
  checked: boolean
  indeterminate: boolean
  disabled?: boolean
  label?: string
  ariaLabel?: string
  title?: string
  onChange: (checked: boolean) => void
}

function BulkCheckbox({
  checked,
  indeterminate,
  disabled = false,
  label,
  ariaLabel,
  title,
  onChange
}: BulkCheckboxProps): JSX.Element {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <label className="checkbox bulk-checkbox" title={title}>
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="checkbox-box">
        {indeterminate ? <Minus size={12} strokeWidth={3} /> : <Check size={12} strokeWidth={3} />}
      </span>
      {label ? <span>{label}</span> : null}
    </label>
  )
}

export function AddressGroupsPage(): JSX.Element {
  const { snapshot, updatedAt, refreshing, offline, createRecord, deleteRecord, notify, confirm } = useApp()
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<{ record?: AddressGroup } | null>(null)
  const [selectedState, setSelectedState] = useState<Set<string>>(() => new Set())
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null)

  const filtered = useMemo(
    () => snapshot.addressGroups.filter((item) => matches(item, query)),
    [snapshot.addressGroups, query]
  )
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filtered, query)
  const loading = refreshing && !updatedAt.addressGroups && snapshot.addressGroups.length === 0
  const selectionDisabled = offline || bulkDeleting

  const filteredNames = useMemo(() => new Set(filtered.map((item) => item.name)), [filtered])
  const selectedNames = useMemo(
    () => new Set([...selectedState].filter((name) => filteredNames.has(name))),
    [selectedState, filteredNames]
  )

  useEffect(() => {
    setSelectedState((current) => {
      if (current.size === 0) return current
      let changed = false
      const next = new Set<string>()
      for (const name of current) {
        if (filteredNames.has(name)) next.add(name)
        else changed = true
      }
      return changed ? next : current
    })
  }, [filteredNames])

  const allPageSelected =
    pageItems.length > 0 && pageItems.every((item) => selectedNames.has(item.name))
  const somePageSelected =
    !allPageSelected && pageItems.some((item) => selectedNames.has(item.name))
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((item) => selectedNames.has(item.name))
  const someFilteredSelected = !allFilteredSelected && selectedNames.size > 0

  const setRowSelected = (name: string, checked: boolean): void => {
    setSelectedState((current) => {
      if (checked ? current.has(name) : !current.has(name)) return current
      const next = new Set(current)
      if (checked) next.add(name)
      else next.delete(name)
      return next
    })
  }

  const setPageSelected = (checked: boolean): void => {
    setSelectedState((current) => {
      const next = new Set(current)
      for (const item of pageItems) {
        if (checked) next.add(item.name)
        else next.delete(item.name)
      }
      return next
    })
  }

  const setFilteredSelected = (checked: boolean): void => {
    setSelectedState((current) => {
      const next = new Set(current)
      for (const item of filtered) {
        if (checked) next.add(item.name)
        else next.delete(item.name)
      }
      return next
    })
  }

  const clearSelection = (): void => {
    setSelectedState((current) => (current.size === 0 ? current : new Set()))
  }

  const duplicate = async (group: AddressGroup): Promise<void> => {
    if (offline || bulkDeleting) return
    const name = uniqueCopyName(group.name, snapshot.addressGroups.map((item) => item.name), 63)
    try {
      await createRecord('addressGroups', { ...group, name })
      notify(`已复制地址组“${group.name}”为“${name}”`, 'success')
    } catch (err) {
      notify(`复制失败：${messageOf(err)}`, 'error')
    }
  }

  const remove = async (group: AddressGroup): Promise<void> => {
    const usage = addressGroupUsage(snapshot, group.name)
    const ok = await confirm({
      title: '删除地址组',
      message: `确定删除“${group.name}”吗？`,
      details: ['删除会立即写入防火墙候选配置，提交后生效。', ...referenceList(usage)],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await deleteRecord('addressGroups', group.name)
      setSelectedState((current) => {
        if (!current.has(group.name)) return current
        const next = new Set(current)
        next.delete(group.name)
        return next
      })
      notify(`已删除地址组“${group.name}”`, 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  const removeSelected = async (): Promise<void> => {
    if (offline || bulkDeleting) return
    const targets = filtered.filter((item) => selectedNames.has(item.name))
    if (targets.length === 0) return
    const names = targets.map((item) => item.name)
    const preview = names.slice(0, 3).map((name) => `“${name}”`).join('、')
    const more = names.length > 3 ? ` 等共 ${names.length} 项` : ''
    const ok = await confirm({
      title: '删除所选地址组',
      message: `确定删除所选的 ${targets.length} 个地址组吗？`,
      details: [
        `待删除：${preview + more}`,
        '删除会立即写入防火墙候选配置，提交后生效。'
      ],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    setBulkDeleting(true)
    setBulkProgress({ done: 0, total: targets.length })
    const succeeded: string[] = []
    const failed: Array<{ name: string; message: string }> = []
    try {
      for (const [index, target] of targets.entries()) {
        try {
          await deleteRecord('addressGroups', target.name)
          succeeded.push(target.name)
        } catch (err) {
          failed.push({ name: target.name, message: messageOf(err) })
        }
        setBulkProgress({ done: index + 1, total: targets.length })
      }
    } finally {
      setSelectedState((current) => {
        if (succeeded.length === 0) return current
        const next = new Set(current)
        for (const name of succeeded) next.delete(name)
        return next
      })
      setBulkDeleting(false)
      setBulkProgress(null)
    }
    const failurePreview = failed
      .slice(0, 2)
      .map((item) => `${item.name}（${item.message}）`)
      .join('；')
    const failureSummary =
      failed.length > 2 ? `${failurePreview} 等 ${failed.length} 项` : failurePreview
    if (failed.length === 0) {
      notify(`已删除 ${succeeded.length} 个地址组`, 'success')
    } else if (succeeded.length === 0) {
      notify(`删除所选失败：${failureSummary}`, 'error')
    } else {
      notify(`已删除 ${succeeded.length} 项，${failed.length} 项失败：${failureSummary}`, 'error')
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="对象"
        title="地址组"
        description="静态组组合成员对象；动态组按标签过滤器匹配。"
        actions={
          <Button
            variant="primary"
            icon={<Plus size={17} />}
            onClick={() => setForm({})}
            disabled={offline || bulkDeleting}
          >
            新建地址组
          </Button>
        }
      />

      <div className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索名称、成员、过滤器..."
          />
          <div className="toolbar-meta">
            {query ? <Badge tone="blue">筛选出 {total} 条</Badge> : <span>共 {snapshot.addressGroups.length} 条</span>}
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={6} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Layers3 size={24} />}
            title={query ? '没有匹配的地址组' : '还没有地址组'}
            description={
              query ? '请尝试调整搜索关键词。' : "可在安全策略和 NAT 策略中引用。"
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>清除搜索</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm({})} disabled={offline}>
                  新建地址组
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="bulk-bar">
              <BulkCheckbox
                checked={allFilteredSelected}
                indeterminate={someFilteredSelected}
                disabled={selectionDisabled}
                label={`全选筛选结果（${total}）`}
                ariaLabel="全选筛选结果"
                onChange={setFilteredSelected}
              />
              <span className="bulk-count">{`已选 ${selectedNames.size} 项`}</span>
              {bulkDeleting && bulkProgress ? (
                <span className="bulk-progress" aria-live="polite">
                  {`正在删除 ${bulkProgress.done}/${bulkProgress.total}`}
                </span>
              ) : null}
              <div className="bulk-actions">
                {selectedNames.size > 0 ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={clearSelection}
                    disabled={bulkDeleting}
                  >
                    清除选择
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 size={15} />}
                  onClick={() => void removeSelected()}
                  disabled={offline || selectedNames.size === 0 || bulkDeleting}
                  loading={bulkDeleting}
                  title={offline ? '离线状态下无法修改配置' : undefined}
                >
                  删除所选
                </Button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table bulk-table">
                <thead>
                  <tr>
                    <th className="bulk-select-col" scope="col">
                      <BulkCheckbox
                        checked={allPageSelected}
                        indeterminate={somePageSelected}
                        disabled={selectionDisabled}
                        ariaLabel="全选当前页"
                        title="全选当前页"
                        onChange={setPageSelected}
                      />
                    </th>
                    <th style={{ width: '20%' }}>名称</th>
                    <th style={{ width: '9%' }}>类型</th>
                    <th style={{ width: '27%' }}>成员 / 过滤器</th>
                    <th style={{ width: '12%' }}>标签</th>
                    <th>描述</th>
                    <th className="col-actions">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((group) => (
                    <tr
                      key={group.name}
                      className={selectedNames.has(group.name) ? 'bulk-row-selected' : undefined}
                    >
                      <td
                        className="bulk-select-col"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <Checkbox
                          checked={selectedNames.has(group.name)}
                          onChange={(event) => setRowSelected(group.name, event.target.checked)}
                          disabled={selectionDisabled}
                          aria-label={`选择 ${group.name}`}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          onClick={() => setForm({ record: group })}
                          disabled={offline || bulkDeleting}
                        >
                          {group.name}
                        </button>
                      </td>
                      <td>
                        <Badge tone={group.mode === 'dynamic' ? 'violet' : 'cyan'}>
                          {group.mode === 'dynamic' ? '动态' : '静态'}
                        </Badge>
                      </td>
                      <td>
                        {group.mode === 'dynamic' ? (
                          <span className="mono" title={group.filter}>
                            {group.filter || '—'}
                          </span>
                        ) : (
                          <div className="chips">
                            {group.members.slice(0, 2).map((member) => (
                              <span className="mini-chip" key={member}>
                                {member}
                              </span>
                            ))}
                            {group.members.length > 2 ? (
                              <span className="more-count">+{group.members.length - 2}</span>
                            ) : null}
                            {group.members.length === 0 ? <span className="muted">—</span> : null}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="chips">
                          {group.tags.slice(0, 2).map((tag) => (
                            <span className="mini-chip" key={tag}>
                              {tag}
                            </span>
                          ))}
                          {group.tags.length > 2 ? (
                            <span className="more-count">+{group.tags.length - 2}</span>
                          ) : null}
                          {group.tags.length === 0 ? <span className="muted">—</span> : null}
                        </div>
                      </td>
                      <td>
                        <span className="cell-description" title={group.description}>
                          {group.description || '—'}
                        </span>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label="复制"
                            onClick={() => void duplicate(group)}
                            disabled={offline || bulkDeleting}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label="编辑"
                            onClick={() => setForm({ record: group })}
                            disabled={offline || bulkDeleting}
                          >
                            <Pencil size={16} />
                          </IconButton>
                          <IconButton
                            label="删除"
                            tone="danger"
                            onClick={() => void remove(group)}
                            disabled={offline || bulkDeleting}
                          >
                            <Trash2 size={16} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </div>

      {form ? (
        <AddressGroupForm
          key={form.record?.name ?? 'new'}
          record={form.record}
          onClose={() => setForm(null)}
        />
      ) : null}
    </div>
  )
}
