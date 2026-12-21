import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import type { AddressObject } from '@shared/types'
import { Map, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { AddressForm } from '../components/forms/AddressForm'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import { ADDRESS_TYPE_LABELS } from '../lib/constants'
import { addressUsage, referenceList } from '../lib/references'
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

function matches(object: AddressObject, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [object.name, object.value, object.description, object.type, ...object.tags]
    .join(' ')
    .toLowerCase()
    .includes(needle)
}

export function AddressesPage(): JSX.Element {
  const { snapshot, updatedAt, refreshing, offline, deleteRecord, notify, confirm } = useApp()
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<{ record?: AddressObject } | null>(null)

  const filtered = useMemo(
    () => snapshot.addresses.filter((item) => matches(item, query)),
    [snapshot.addresses, query]
  )
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filtered, query)

  const loading = refreshing && !updatedAt.addresses && snapshot.addresses.length === 0

  const remove = async (object: AddressObject): Promise<void> => {
    const usage = addressUsage(snapshot, object.name)
    const ok = await confirm({
      title: '删除地址对象',
      message: `确定删除“${object.name}”吗？`,
      details: [
        '删除会立即写入防火墙候选配置，提交后生效。',
        ...referenceList(usage)
      ],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await deleteRecord('addresses', object.name)
      notify(`已删除地址对象“${object.name}”`, 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="对象"
        title="地址对象"
        description="管理 IP 地址、IP 范围、IP 通配符与 FQDN 对象。所有修改先进入候选配置。"
        actions={
          <Button
            variant="primary"
            icon={<Plus size={17} />}
            onClick={() => setForm({})}
            disabled={offline}
            title={offline ? '离线状态下无法修改配置' : undefined}
          >
            新建地址对象
          </Button>
        }
      />

      <div className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索名称、地址、描述或标签..."
          />
          <div className="toolbar-meta">
            {query ? <Badge tone="blue">筛选出 {total} 条</Badge> : <span>共 {snapshot.addresses.length} 条</span>}
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={7} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Map size={24} />}
            title={query ? '没有匹配的地址对象' : '还没有地址对象'}
            description={
              query
                ? '请尝试调整搜索关键词。'
                : '地址对象可以在安全策略、NAT 策略和地址组中复用。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>清除搜索</Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={() => setForm({})}
                  disabled={offline}
                >
                  新建地址对象
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '22%' }}>名称</th>
                    <th style={{ width: '12%' }}>类型</th>
                    <th style={{ width: '22%' }}>地址值</th>
                    <th style={{ width: '16%' }}>标签</th>
                    <th>描述</th>
                    <th className="col-actions">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((object) => (
                    <tr key={object.name}>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          onClick={() => setForm({ record: object })}
                          disabled={offline}
                        >
                          {object.name}
                        </button>
                      </td>
                      <td>
                        <Badge tone="neutral">{ADDRESS_TYPE_LABELS[object.type]}</Badge>
                      </td>
                      <td>
                        <span className="mono">{object.value}</span>
                      </td>
                      <td>
                        <div className="chips">
                          {object.tags.slice(0, 2).map((tag) => (
                            <span className="mini-chip" key={tag}>
                              {tag}
                            </span>
                          ))}
                          {object.tags.length > 2 ? (
                            <span className="more-count">+{object.tags.length - 2}</span>
                          ) : null}
                          {object.tags.length === 0 ? <span className="muted">—</span> : null}
                        </div>
                      </td>
                      <td>
                        <span className="cell-description" title={object.description}>
                          {object.description || '—'}
                        </span>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label="编辑"
                            onClick={() => setForm({ record: object })}
                            disabled={offline}
                          >
                            <Pencil size={16} />
                          </IconButton>
                          <IconButton
                            label="删除"
                            tone="danger"
                            onClick={() => void remove(object)}
                            disabled={offline}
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
        <AddressForm
          key={form.record?.name ?? 'new'}
          record={form.record}
          onClose={() => setForm(null)}
        />
      ) : null}
    </div>
  )
}
