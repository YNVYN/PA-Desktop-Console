import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import type { ServiceObject } from '@shared/types'
import { Copy, Pencil, Plus, Search, Server, Trash2 } from 'lucide-react'
import { ServiceForm } from '../components/forms/ServiceForm'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { referenceList, serviceUsage } from '../lib/references'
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

function matches(service: ServiceObject, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [service.name, service.protocol, service.port, service.description, ...service.tags]
    .join(' ')
    .toLowerCase()
    .includes(needle)
}

export function ServicesPage(): JSX.Element {
  const { snapshot, updatedAt, refreshing, offline, createRecord, deleteRecord, notify, confirm } = useApp()
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<{ record?: ServiceObject } | null>(null)

  const filtered = useMemo(
    () => snapshot.services.filter((item) => matches(item, query)),
    [snapshot.services, query]
  )
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filtered, query)
  const loading = refreshing && !updatedAt.services && snapshot.services.length === 0

  const duplicate = async (service: ServiceObject): Promise<void> => {
    if (offline) return
    const name = uniqueCopyName(service.name, snapshot.services.map((item) => item.name), 63)
    try {
      await createRecord('services', { ...service, name })
      notify(`已复制服务对象“${service.name}”为“${name}”`, 'success')
    } catch (err) {
      notify(`复制失败：${messageOf(err)}`, 'error')
    }
  }

  const remove = async (service: ServiceObject): Promise<void> => {
    const usage = serviceUsage(snapshot, service.name)
    const ok = await confirm({
      title: '删除服务对象',
      message: `确定删除“${service.name}”吗？`,
      details: ['删除会立即写入防火墙候选配置，提交后生效。', ...referenceList(usage)],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await deleteRecord('services', service.name)
      notify(`已删除服务对象“${service.name}”`, 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="对象"
        title="服务"
        description="定义 TCP/UDP 服务端口，可供策略与服务组引用。"
        actions={
          <Button
            variant="primary"
            icon={<Plus size={17} />}
            onClick={() => setForm({})}
            disabled={offline}
          >
            新建服务对象
          </Button>
        }
      />

      <div className="panel">
        <div className="panel-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder="搜索名称、端口、描述..." />
          <div className="toolbar-meta">
            {query ? <Badge tone="blue">筛选出 {total} 条</Badge> : <span>共 {snapshot.services.length} 条</span>}
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={6} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Server size={24} />}
            title={query ? '没有匹配的服务对象' : '还没有服务对象'}
            description={query ? '请尝试调整搜索关键词。' : '创建自定义服务，避免使用过于宽泛的端口范围。'}
            action={
              query ? (
                <Button onClick={() => setQuery('')}>清除搜索</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm({})} disabled={offline}>
                  新建服务对象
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
                    <th style={{ width: '24%' }}>名称</th>
                    <th style={{ width: '8%' }}>协议</th>
                    <th style={{ width: '18%' }}>目的端口</th>
                    <th style={{ width: '10%' }}>源端口</th>
                    <th style={{ width: '14%' }}>标签</th>
                    <th>描述</th>
                    <th className="col-actions">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((service) => (
                    <tr key={service.name}>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          onClick={() => setForm({ record: service })}
                          disabled={offline}
                        >
                          {service.name}
                        </button>
                      </td>
                      <td>
                        <Badge tone={service.protocol === 'tcp' ? 'blue' : 'green'}>
                          {service.protocol.toUpperCase()}
                        </Badge>
                      </td>
                      <td>
                        <span className="mono">{service.port}</span>
                      </td>
                      <td className="muted">{service.sourcePort}</td>
                      <td>
                        <div className="chips">
                          {service.tags.slice(0, 2).map((tag) => (
                            <span className="mini-chip" key={tag}>
                              {tag}
                            </span>
                          ))}
                          {service.tags.length > 2 ? (
                            <span className="more-count">+{service.tags.length - 2}</span>
                          ) : null}
                          {service.tags.length === 0 ? <span className="muted">—</span> : null}
                        </div>
                      </td>
                      <td>
                        <span className="cell-description" title={service.description}>
                          {service.description || '—'}
                        </span>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label="复制"
                            onClick={() => void duplicate(service)}
                            disabled={offline}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label="编辑"
                            onClick={() => setForm({ record: service })}
                            disabled={offline}
                          >
                            <Pencil size={16} />
                          </IconButton>
                          <IconButton
                            label="删除"
                            tone="danger"
                            onClick={() => void remove(service)}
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
        <ServiceForm
          key={form.record?.name ?? 'new'}
          record={form.record}
          onClose={() => setForm(null)}
        />
      ) : null}
    </div>
  )
}
