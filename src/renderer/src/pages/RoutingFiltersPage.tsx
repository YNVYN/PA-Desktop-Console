import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown, Pencil, Plus, RefreshCw, Route, Search, Trash2 } from 'lucide-react'
import type { XmlElement } from '../lib/configSchema'
import { cloneElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import type {
  AccessRowState,
  AsPathRowState,
  CommunityKind,
  CommunityRowState,
  FilterEditor,
  FilterKind,
  FilterRow,
  FilterScopeDef,
  PrefixRowState,
  RedistPairState,
  RmFieldDef,
  RmGroup,
  RmSubgroup,
  RouteMapEntryState
} from './routingFiltersModel'
import {
  BGP_ROUTE_MAP_FIELDS,
  PROTOCOL_LABELS,
  REDIST_DESTS,
  REDIST_SOURCES,
  ROUTE_ACTION_OPTIONS,
  SCOPES,
  TYPE_SELECT_OPTIONS,
  buildEntry,
  describeEntry,
  emptyEditor,
  isRouteMapKind,
  isTypeUnionKind,
  makeEditor,
  newAccessRow,
  newAsPathRow,
  newCommunityRow,
  newPrefixRow,
  newRouteMapEntry,
  nextSequence,
  redistFields,
  scopeOf,
  validateEditor
} from './routingFiltersModel'
import './RoutingFiltersPage.css'

const SUBGROUP_LABELS: Record<RmSubgroup, { en: string; zh: string }> = {
  general: { en: 'General', zh: '常规' },
  ipv4: { en: 'IPv4', zh: 'IPv4' },
  ipv6: { en: 'IPv6', zh: 'IPv6' }
}

function groupFields(fields: RmFieldDef[], group: RmGroup): Array<{ subgroup: RmSubgroup; fields: RmFieldDef[] }> {
  const map = new Map<RmSubgroup, RmFieldDef[]>()
  for (const field of fields) {
    if (field.group !== group) continue
    const bucket = map.get(field.subgroup) ?? []
    bucket.push(field)
    map.set(field.subgroup, bucket)
  }
  return [...map.entries()].map(([subgroup, grouped]) => ({ subgroup, fields: grouped }))
}

/* ------------------------------------------------------------------ */
/* Native tag input (free-form list values)                            */
/* ------------------------------------------------------------------ */

function TagInput({
  value,
  onChange,
  isEnglish,
  inputId,
  disabled = false
}: {
  value: string[]
  onChange: (value: string[]) => void
  isEnglish: boolean
  inputId?: string
  disabled?: boolean
}): JSX.Element {
  const [draft, setDraft] = useState('')
  const commit = (raw: string = draft): void => {
    if (disabled) return
    const parts = raw.split(',').map((item) => item.trim()).filter(Boolean)
    if (parts.length === 0) {
      setDraft('')
      return
    }
    onChange([...new Set([...value, ...parts])])
    setDraft('')
  }
  return (
    <div
      className={`rf-taginput ${disabled ? 'is-disabled' : ''}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          ;(event.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()
        }
      }}
    >
      {value.map((tag) => (
        <span key={tag} className="rf-tagchip">
          <span>{tag}</span>
          <button
            type="button"
            disabled={disabled}
            aria-label={isEnglish ? `Remove ${tag}` : `移除 ${tag}`}
            onClick={() => onChange(value.filter((item) => item !== tag))}
          >
            ×
          </button>
        </span>
      ))}
      <input
        id={inputId}
        className="rf-taginput-input"
        disabled={disabled}
        value={draft}
        spellCheck={false}
        placeholder={isEnglish ? 'Type and press Enter' : '输入后按回车'}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault()
            commit()
          } else if (event.key === 'Backspace' && draft === '' && value.length > 0) {
            onChange(value.slice(0, -1))
          }
        }}
        onBlur={() => commit()}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Route-map editors                                                   */
/* ------------------------------------------------------------------ */

function RouteMapEntryEditor({
  entry,
  fields,
  isEnglish,
  onChange
}: {
  entry: RouteMapEntryState
  fields: RmFieldDef[]
  isEnglish: boolean
  onChange: (patch: Partial<RouteMapEntryState>) => void
}): JSX.Element {
  const updateValue = (id: string, value: string): void => {
    onChange({ values: { ...entry.values, [id]: value } })
  }
  const updateList = (id: string, value: string[]): void => {
    onChange({ lists: { ...entry.lists, [id]: value } })
  }

  const renderField = (field: RmFieldDef): JSX.Element => {
    const label = isEnglish ? field.en : field.zh
    const id = `rf-rm-${field.id}`
    if (field.kind === 'bool') {
      return (
        <div className="rf-check-field" key={field.id}>
          <Checkbox
            id={id}
            checked={entry.values[field.id] === 'yes'}
            label={label}
            onChange={(event) => updateValue(field.id, event.target.checked ? 'yes' : 'no')}
          />
        </div>
      )
    }
    if (field.kind === 'list') {
      return (
        <Field key={field.id} label={label} className="rf-field-wide" htmlFor={id}>
          <TagInput value={entry.lists[field.id] ?? []} onChange={(value) => updateList(field.id, value)} isEnglish={isEnglish} inputId={id} />
        </Field>
      )
    }
    if (field.kind === 'enum') {
      return (
        <Field key={field.id} label={label} htmlFor={id}>
          <SelectInput id={id} value={entry.values[field.id] ?? ''} onChange={(event) => updateValue(field.id, event.target.value)}>
            <option value="">{isEnglish ? 'Default' : '默认'}</option>
            {(field.options ?? []).map((option) => (
              <option key={option.value} value={option.value}>
                {isEnglish ? option.en : option.zh}
              </option>
            ))}
          </SelectInput>
        </Field>
      )
    }
    return (
      <Field key={field.id} label={label} htmlFor={id}>
        <TextInput
          id={id}
          type={field.kind === 'int' ? 'number' : 'text'}
          inputMode={field.kind === 'int' ? 'numeric' : undefined}
          min={field.min}
          max={field.max}
          value={entry.values[field.id] ?? ''}
          maxLength={field.maxlen}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => updateValue(field.id, event.target.value)}
        />
      </Field>
    )
  }

  const renderGroup = (group: RmGroup, legend: string): JSX.Element | null => {
    const grouped = groupFields(fields, group)
    if (grouped.length === 0) return null
    return (
      <div className="rf-group">
        <div className="rf-group-title">{legend}</div>
        {grouped.map((section) => (
          <div key={section.subgroup} className="rf-subgroup">
            {section.subgroup !== 'general' ? (
              <div className="rf-subgroup-title">
                {isEnglish ? SUBGROUP_LABELS[section.subgroup].en : SUBGROUP_LABELS[section.subgroup].zh}
              </div>
            ) : null}
            <div className="rf-grid">{section.fields.map(renderField)}</div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="rf-rm-editor">
      <div className="rf-grid">
        <Field label={isEnglish ? 'Sequence' : '序号'} htmlFor="rf-rm-seq">
          <TextInput
            id="rf-rm-seq"
            value={entry.seq}
            inputMode="numeric"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => onChange({ seq: event.target.value })}
          />
        </Field>
        <Field label={isEnglish ? 'Action' : '操作'} htmlFor="rf-rm-action">
          <SelectInput
            id="rf-rm-action"
            value={entry.action}
            onChange={(event) => onChange({ action: event.target.value === 'permit' ? 'permit' : 'deny' })}
          >
            {ROUTE_ACTION_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {isEnglish ? option.en : option.zh}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field label={isEnglish ? 'Description' : '描述'} className="rf-field-wide" htmlFor="rf-rm-description">
          <TextInput
            id="rf-rm-description"
            value={entry.description}
            maxLength={1024}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => onChange({ description: event.target.value })}
          />
        </Field>
      </div>
      {renderGroup('match', isEnglish ? 'Match' : '匹配条件')}
      {renderGroup('set', isEnglish ? 'Action' : '设置')}
    </div>
  )
}

function RouteMapEntriesTable({
  entries,
  isEnglish,
  selectedIndex,
  onSelect,
  onRemove
}: {
  entries: RouteMapEntryState[]
  isEnglish: boolean
  selectedIndex: number | null
  onSelect: (index: number) => void
  onRemove: (index: number) => void
}): JSX.Element {
  return (
    <div className="table-wrap">
      <table className="data-table rf-row-table rf-rm-table">
        <thead>
          <tr>
            <th style={{ width: '110px' }}>{isEnglish ? 'Sequence' : '序号'}</th>
            <th style={{ width: '110px' }}>{isEnglish ? 'Action' : '操作'}</th>
            <th>{isEnglish ? 'Description' : '描述'}</th>
            <th style={{ width: '96px' }} aria-label={isEnglish ? 'Actions' : '操作'} />
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, index) => (
            <tr key={`${entry.seq}-${index}`} className={index === selectedIndex ? 'rf-row-selected' : undefined}>
              <td>{entry.seq || '—'}</td>
              <td>{entry.action === 'permit' ? (isEnglish ? 'Permit' : '允许') : (isEnglish ? 'Deny' : '拒绝')}</td>
              <td>{entry.description || '—'}</td>
              <td className="rf-row-action-cell">
                <div className="row-actions">
                  <IconButton label={isEnglish ? 'Edit' : '编辑'} onClick={() => onSelect(index)}>
                    <Pencil size={15} />
                  </IconButton>
                  <IconButton label={isEnglish ? 'Remove' : '移除'} tone="danger" onClick={() => onRemove(index)}>
                    <Trash2 size={15} />
                  </IconButton>
                </div>
              </td>
            </tr>
          ))}
          {entries.length === 0 ? (
            <tr>
              <td colSpan={4} className="rf-empty-cell">
                {isEnglish ? 'No route-map entries.' : '暂无路由映射条目。'}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}

function RedistPairsTable({
  pairs,
  isEnglish,
  selectedIndex,
  onSelect,
  onRemove
}: {
  pairs: RedistPairState[]
  isEnglish: boolean
  selectedIndex: number | null
  onSelect: (index: number) => void
  onRemove: (index: number) => void
}): JSX.Element {
  return (
    <div className="table-wrap">
      <table className="data-table rf-row-table rf-rm-table">
        <thead>
          <tr>
            <th>{isEnglish ? 'Source Protocol' : '源协议'}</th>
            <th>{isEnglish ? 'Destination Protocol' : '目标协议'}</th>
            <th style={{ width: '150px' }}>{isEnglish ? 'Route-Map Entries' : '路由映射条目'}</th>
            <th style={{ width: '96px' }} aria-label={isEnglish ? 'Actions' : '操作'} />
          </tr>
        </thead>
        <tbody>
          {pairs.map((pair, index) => (
            <tr key={`${pair.source}:${pair.dest}`} className={index === selectedIndex ? 'rf-row-selected' : undefined}>
              <td>{isEnglish ? PROTOCOL_LABELS[pair.source]?.en ?? pair.source : PROTOCOL_LABELS[pair.source]?.zh ?? pair.source}</td>
              <td>{isEnglish ? PROTOCOL_LABELS[pair.dest]?.en ?? pair.dest : PROTOCOL_LABELS[pair.dest]?.zh ?? pair.dest}</td>
              <td>{pair.entries.length}</td>
              <td className="rf-row-action-cell">
                <div className="row-actions">
                  <IconButton label={isEnglish ? 'Edit' : '编辑'} onClick={() => onSelect(index)}>
                    <Pencil size={15} />
                  </IconButton>
                  <IconButton label={isEnglish ? 'Remove' : '移除'} tone="danger" onClick={() => onRemove(index)}>
                    <Trash2 size={15} />
                  </IconButton>
                </div>
              </td>
            </tr>
          ))}
          {pairs.length === 0 ? (
            <tr>
              <td colSpan={4} className="rf-empty-cell">
                {isEnglish ? 'No redistribution route maps.' : '暂无重分发路由映射。'}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Simple row tables                                                   */
/* ------------------------------------------------------------------ */

function AccessRowsTable({
  rows,
  ipv6,
  isEnglish,
  onChange
}: {
  rows: AccessRowState[]
  ipv6: boolean
  isEnglish: boolean
  onChange: (rows: AccessRowState[]) => void
}): JSX.Element {
  const update = (index: number, patch: Partial<AccessRowState>): void => {
    onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)))
  }
  const remove = (index: number): void => onChange(rows.filter((_, rowIndex) => rowIndex !== index))
  const add = (): void => onChange([...rows, newAccessRow(rows)])
  return (
    <div className="rf-rows">
      <div className="table-wrap">
        <table className="data-table rf-row-table">
          <thead>
            <tr>
              <th style={{ width: '96px' }}>{isEnglish ? 'Sequence' : '序号'}</th>
              <th style={{ width: '110px' }}>{isEnglish ? 'Action' : '操作'}</th>
              <th>{isEnglish ? 'Source Address' : '源地址'}</th>
              {!ipv6 ? <th>{isEnglish ? 'Destination Address' : '目标地址'}</th> : null}
              <th style={{ width: '56px' }} aria-label={isEnglish ? 'Actions' : '操作'} />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row.seq}-${index}`}>
                <td>
                  <TextInput
                    className="rf-seq"
                    value={row.seq}
                    inputMode="numeric"
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Sequence' : '序号'}
                    onChange={(event) => update(index, { seq: event.target.value })}
                  />
                </td>
                <td>
                  <SelectInput value={row.action} aria-label={isEnglish ? 'Action' : '操作'} onChange={(event) => update(index, { action: event.target.value === 'permit' ? 'permit' : 'deny' })}>
                    <option value="deny">{isEnglish ? 'Deny' : '拒绝'}</option>
                    <option value="permit">{isEnglish ? 'Permit' : '允许'}</option>
                  </SelectInput>
                </td>
                <td>
                  <div className="rf-addr">
                    <SelectInput
                      value={row.sourceMode}
                      aria-label={isEnglish ? 'Source address type' : '源地址类型'}
                      onChange={(event) => update(index, { sourceMode: event.target.value === 'entry' ? 'entry' : 'any' })}
                    >
                      <option value="any">{isEnglish ? 'Any' : '任意'}</option>
                      <option value="entry">{isEnglish ? 'Address' : '地址'}</option>
                    </SelectInput>
                    {row.sourceMode === 'entry' ? (
                      <>
                        <TextInput
                          value={row.sourceAddresses}
                          placeholder={isEnglish ? 'Address' : '地址'}
                          spellCheck={false}
                          autoComplete="off"
                          aria-label={isEnglish ? 'Source address' : '源地址'}
                          onChange={(event) => update(index, { sourceAddresses: event.target.value })}
                        />
                        {ipv6 ? (
                          <Checkbox
                            checked={row.sourceExactMatch}
                            label={isEnglish ? 'Exact Match' : '精确匹配'}
                            onChange={(event) => update(index, { sourceExactMatch: event.target.checked })}
                          />
                        ) : (
                          <TextInput
                            value={row.sourceWildcards}
                            placeholder={isEnglish ? 'Wildcard' : '通配符'}
                            spellCheck={false}
                            autoComplete="off"
                            aria-label={isEnglish ? 'Source wildcard' : '源通配符'}
                            onChange={(event) => update(index, { sourceWildcards: event.target.value })}
                          />
                        )}
                      </>
                    ) : null}
                  </div>
                </td>
                {!ipv6 ? (
                  <td>
                    <div className="rf-addr">
                      <SelectInput
                        value={row.destinationMode}
                        aria-label={isEnglish ? 'Destination address type' : '目标地址类型'}
                        onChange={(event) => update(index, { destinationMode: event.target.value === 'entry' ? 'entry' : 'any' })}
                      >
                        <option value="any">{isEnglish ? 'Any' : '任意'}</option>
                        <option value="entry">{isEnglish ? 'Address' : '地址'}</option>
                      </SelectInput>
                      {row.destinationMode === 'entry' ? (
                        <>
                          <TextInput
                            value={row.destinationAddresses}
                            placeholder={isEnglish ? 'Address' : '地址'}
                            spellCheck={false}
                            autoComplete="off"
                            aria-label={isEnglish ? 'Destination address' : '目标地址'}
                            onChange={(event) => update(index, { destinationAddresses: event.target.value })}
                          />
                          <TextInput
                            value={row.destinationWildcards}
                            placeholder={isEnglish ? 'Wildcard' : '通配符'}
                            spellCheck={false}
                            autoComplete="off"
                            aria-label={isEnglish ? 'Destination wildcard' : '目标通配符'}
                            onChange={(event) => update(index, { destinationWildcards: event.target.value })}
                          />
                        </>
                      ) : null}
                    </div>
                  </td>
                ) : null}
                <td className="rf-row-action-cell">
                  <IconButton label={isEnglish ? 'Remove entry' : '移除条目'} tone="danger" onClick={() => remove(index)}>
                    <CircleMinus size={15} />
                  </IconButton>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={ipv6 ? 4 : 5} className="rf-empty-cell">
                  {isEnglish ? 'No entries.' : '暂无条目。'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="rf-row-actions">
        <Button variant="secondary" size="sm" icon={<CirclePlus size={13} />} onClick={add} disabled={rows.length >= 4096}>
          {isEnglish ? 'Add' : '添加'}
        </Button>
      </div>
    </div>
  )
}

function PrefixRowsTable({
  rows,
  ipv6,
  isEnglish,
  onChange
}: {
  rows: PrefixRowState[]
  ipv6: boolean
  isEnglish: boolean
  onChange: (rows: PrefixRowState[]) => void
}): JSX.Element {
  const update = (index: number, patch: Partial<PrefixRowState>): void => {
    onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)))
  }
  const remove = (index: number): void => onChange(rows.filter((_, rowIndex) => rowIndex !== index))
  const add = (): void => onChange([...rows, newPrefixRow(rows)])
  return (
    <div className="rf-rows">
      <div className="table-wrap">
        <table className="data-table rf-row-table">
          <thead>
            <tr>
              <th style={{ width: '96px' }}>{isEnglish ? 'Sequence' : '序号'}</th>
              <th style={{ width: '110px' }}>{isEnglish ? 'Action' : '操作'}</th>
              <th>{isEnglish ? 'Prefix' : '前缀'}</th>
              <th style={{ width: '56px' }} aria-label={isEnglish ? 'Actions' : '操作'} />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row.seq}-${index}`}>
                <td>
                  <TextInput
                    className="rf-seq"
                    value={row.seq}
                    inputMode="numeric"
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Sequence' : '序号'}
                    onChange={(event) => update(index, { seq: event.target.value })}
                  />
                </td>
                <td>
                  <SelectInput value={row.action} aria-label={isEnglish ? 'Action' : '操作'} onChange={(event) => update(index, { action: event.target.value === 'permit' ? 'permit' : 'deny' })}>
                    <option value="deny">{isEnglish ? 'Deny' : '拒绝'}</option>
                    <option value="permit">{isEnglish ? 'Permit' : '允许'}</option>
                  </SelectInput>
                </td>
                <td>
                  <div className="rf-addr">
                    <SelectInput
                      value={row.prefixMode}
                      aria-label={isEnglish ? 'Prefix type' : '前缀类型'}
                      onChange={(event) => update(index, { prefixMode: event.target.value === 'entry' ? 'entry' : 'any' })}
                    >
                      <option value="any">{isEnglish ? 'Any' : '任意'}</option>
                      <option value="entry">{isEnglish ? 'Address' : '地址'}</option>
                    </SelectInput>
                    {row.prefixMode === 'entry' ? (
                      <>
                        <TextInput
                          value={row.networks}
                          placeholder={isEnglish ? 'Prefix' : '前缀'}
                          spellCheck={false}
                          autoComplete="off"
                          aria-label={isEnglish ? 'Prefix' : '前缀'}
                          onChange={(event) => update(index, { networks: event.target.value })}
                        />
                        <TextInput
                          className="rf-mini"
                          value={row.gte}
                          inputMode="numeric"
                          placeholder={isEnglish ? 'Greater Than or Equal' : '大于等于'}
                          title={isEnglish ? 'Greater Than or Equal' : '大于等于'}
                          spellCheck={false}
                          autoComplete="off"
                          onChange={(event) => update(index, { gte: event.target.value })}
                        />
                        <TextInput
                          className="rf-mini"
                          value={row.lte}
                          inputMode="numeric"
                          placeholder={isEnglish ? 'Less Than or Equal' : '小于等于'}
                          title={isEnglish ? 'Less Than or Equal' : '小于等于'}
                          spellCheck={false}
                          autoComplete="off"
                          onChange={(event) => update(index, { lte: event.target.value })}
                        />
                      </>
                    ) : null}
                  </div>
                </td>
                <td className="rf-row-action-cell">
                  <IconButton label={isEnglish ? 'Remove entry' : '移除条目'} tone="danger" onClick={() => remove(index)}>
                    <CircleMinus size={15} />
                  </IconButton>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="rf-empty-cell">
                  {isEnglish ? 'No entries.' : '暂无条目。'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="rf-row-actions">
        <Button variant="secondary" size="sm" icon={<CirclePlus size={13} />} onClick={add} disabled={rows.length >= 4096}>
          {isEnglish ? 'Add' : '添加'}
        </Button>
      </div>
    </div>
  )
}

function AsPathRowsTable({
  rows,
  isEnglish,
  onChange
}: {
  rows: AsPathRowState[]
  isEnglish: boolean
  onChange: (rows: AsPathRowState[]) => void
}): JSX.Element {
  const update = (index: number, patch: Partial<AsPathRowState>): void => {
    onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)))
  }
  const remove = (index: number): void => onChange(rows.filter((_, rowIndex) => rowIndex !== index))
  const add = (): void => onChange([...rows, newAsPathRow(rows)])
  return (
    <div className="rf-rows">
      <div className="table-wrap">
        <table className="data-table rf-row-table">
          <thead>
            <tr>
              <th style={{ width: '96px' }}>{isEnglish ? 'Sequence' : '序号'}</th>
              <th style={{ width: '110px' }}>{isEnglish ? 'Action' : '操作'}</th>
              <th>{isEnglish ? 'AS Path Regex' : 'AS 路径正则'}</th>
              <th style={{ width: '56px' }} aria-label={isEnglish ? 'Actions' : '操作'} />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row.seq}-${index}`}>
                <td>
                  <TextInput
                    className="rf-seq"
                    value={row.seq}
                    inputMode="numeric"
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Sequence' : '序号'}
                    onChange={(event) => update(index, { seq: event.target.value })}
                  />
                </td>
                <td>
                  <SelectInput value={row.action} aria-label={isEnglish ? 'Action' : '操作'} onChange={(event) => update(index, { action: event.target.value === 'permit' ? 'permit' : 'deny' })}>
                    <option value="deny">{isEnglish ? 'Deny' : '拒绝'}</option>
                    <option value="permit">{isEnglish ? 'Permit' : '允许'}</option>
                  </SelectInput>
                </td>
                <td>
                  <TextInput
                    value={row.regex}
                    placeholder={isEnglish ? 'Regular expression' : '正则表达式'}
                    maxLength={512}
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'AS path regex' : 'AS 路径正则'}
                    onChange={(event) => update(index, { regex: event.target.value })}
                  />
                </td>
                <td className="rf-row-action-cell">
                  <IconButton label={isEnglish ? 'Remove entry' : '移除条目'} tone="danger" onClick={() => remove(index)}>
                    <CircleMinus size={15} />
                  </IconButton>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="rf-empty-cell">
                  {isEnglish ? 'No entries.' : '暂无条目。'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="rf-row-actions">
        <Button variant="secondary" size="sm" icon={<CirclePlus size={13} />} onClick={add} disabled={rows.length >= 64}>
          {isEnglish ? 'Add' : '添加'}
        </Button>
      </div>
    </div>
  )
}

function CommunityRowsTable({
  rows,
  kind,
  isEnglish,
  onChange
}: {
  rows: CommunityRowState[]
  kind: CommunityKind
  isEnglish: boolean
  onChange: (rows: CommunityRowState[]) => void
}): JSX.Element {
  const update = (index: number, patch: Partial<CommunityRowState>): void => {
    onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)))
  }
  const remove = (index: number): void => onChange(rows.filter((_, rowIndex) => rowIndex !== index))
  const add = (): void => onChange([...rows, newCommunityRow(rows)])
  const maxValues = kind === 'regular' ? 16 : 8
  const valueLabel = kind === 'regular'
    ? isEnglish ? 'Community' : '团体'
    : kind === 'large'
      ? isEnglish ? 'Large Community Regex' : '大型团体正则'
      : isEnglish ? 'Extended Community Regex' : '扩展团体正则'
  return (
    <div className="rf-rows">
      <div className="table-wrap">
        <table className="data-table rf-row-table">
          <thead>
            <tr>
              <th style={{ width: '96px' }}>{isEnglish ? 'Sequence' : '序号'}</th>
              <th style={{ width: '110px' }}>{isEnglish ? 'Action' : '操作'}</th>
              <th>{valueLabel}</th>
              <th style={{ width: '56px' }} aria-label={isEnglish ? 'Actions' : '操作'} />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row.seq}-${index}`}>
                <td>
                  <TextInput
                    className="rf-seq"
                    value={row.seq}
                    inputMode="numeric"
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Sequence' : '序号'}
                    onChange={(event) => update(index, { seq: event.target.value })}
                  />
                </td>
                <td>
                  <SelectInput value={row.action} aria-label={isEnglish ? 'Action' : '操作'} onChange={(event) => update(index, { action: event.target.value === 'permit' ? 'permit' : 'deny' })}>
                    <option value="deny">{isEnglish ? 'Deny' : '拒绝'}</option>
                    <option value="permit">{isEnglish ? 'Permit' : '允许'}</option>
                  </SelectInput>
                </td>
                <td>
                  <TagInput
                    value={row.values}
                    onChange={(value) => update(index, { values: value.slice(0, maxValues) })}
                    isEnglish={isEnglish}
                    inputId={`rf-community-${kind}-${index}`}
                  />
                </td>
                <td className="rf-row-action-cell">
                  <IconButton label={isEnglish ? 'Remove entry' : '移除条目'} tone="danger" onClick={() => remove(index)}>
                    <CircleMinus size={15} />
                  </IconButton>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="rf-empty-cell">
                  {isEnglish ? 'No entries.' : '暂无条目。'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="rf-row-actions">
        <Button variant="secondary" size="sm" icon={<CirclePlus size={13} />} onClick={add} disabled={rows.length >= 1024}>
          {isEnglish ? 'Add' : '添加'}
        </Button>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */

function RoutingFilterPanel({
  scope,
  isEnglish,
  offline
}: {
  scope: FilterScopeDef
  isEnglish: boolean
  offline: boolean
}): JSX.Element {
  const { notify, confirm } = useApp()
  const kind = scope.key
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<FilterEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [selectedRouteIndex, setSelectedRouteIndex] = useState<number | null>(null)
  const [selectedPairIndex, setSelectedPairIndex] = useState<number | null>(null)
  const [selectedRedistEntryIndex, setSelectedRedistEntryIndex] = useState<number | null>(null)
  const [newPairSource, setNewPairSource] = useState('bgp')
  const [newPairDest, setNewPairDest] = useState('ospf')
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const response = await window.pa.executeRawApi({ action: 'get', xpath: scope.xpath })
        if (cancelled) return
        if (!response.ok) {
          if (response.error.code === 'NOT_FOUND') setEntries([])
          else setError(response.error.message)
        } else {
          const node = parseConfigResponse(response.data.raw, scope.steps)
          setEntries((node?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)))
        }
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else {
          setError(messageOf(loadError))
          setEntries([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [reloadKey, scope])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return entries
      .map((entry) => describeEntry(kind, entry, isEnglish))
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
      .filter((row) => !needle || [row.name, row.description, row.typeLabel, row.sourceLabel, String(row.count)].join(' ').toLowerCase().includes(needle))
  }, [entries, isEnglish, kind, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])

  const resetSelection = (): void => {
    setSelectedRouteIndex(null)
    setSelectedPairIndex(null)
    setSelectedRedistEntryIndex(null)
    setNewPairSource('bgp')
    setNewPairDest('ospf')
  }

  const patchEditor = (updater: (current: FilterEditor) => FilterEditor): void => {
    setEditor((current) => (current ? updater(current) : current))
    setDirty(true)
    setFormError('')
  }

  const updateEditor = (patch: Partial<FilterEditor>): void => patchEditor((current) => ({ ...current, ...patch }))

  const setAccessRows = (ipv6: boolean, nextRows: AccessRowState[]): void => {
    patchEditor((current) => ({
      ...current,
      accessRows: ipv6 ? { ...current.accessRows, ipv6: nextRows } : { ...current.accessRows, ipv4: nextRows }
    }))
  }

  const setPrefixRows = (ipv6: boolean, nextRows: PrefixRowState[]): void => {
    patchEditor((current) => ({
      ...current,
      prefixRows: ipv6 ? { ...current.prefixRows, ipv6: nextRows } : { ...current.prefixRows, ipv4: nextRows }
    }))
  }

  const setCommunityRows = (communityKind: CommunityKind, nextRows: CommunityRowState[]): void => {
    patchEditor((current) => ({
      ...current,
      communityRows: { ...current.communityRows, [communityKind]: nextRows }
    }))
  }

  const openCreate = (): void => {
    resetSelection()
    setEditor(emptyEditor(kind))
    setDirty(false)
    setFormError('')
  }

  const openEditor = (next: FilterEditor): void => {
    resetSelection()
    setEditor(next)
    if (next.kind === 'route-map-redist' && next.pairs.length > 0) setSelectedPairIndex(0)
    setDirty(false)
    setFormError('')
  }

  const openEdit = (row: FilterRow): void => {
    openEditor(makeEditor(kind, row.entry, false))
  }

  const cloneRow = (row: FilterRow): void => {
    if (offline) return
    const clone = cloneElement(row.entry)
    clone.attributes.name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63)
    openEditor(makeEditor(kind, clone, true))
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this routing filter will be lost on close.' : '当前路由过滤器的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const validation = validateEditor(editor, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), isEnglish)
    if (validation) {
      setFormError(validation)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = buildEntry(editor)
      const name = editor.name.trim()
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: scope.xpath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${scope.xpath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `${scope.en} “${name}” created (not yet committed).` : `已创建${scope.zh}“${name}”（尚未提交）。`
        : isEnglish ? `${scope.en} “${name}” saved (not yet committed).` : `已保存${scope.zh}“${name}”（尚未提交）。`, 'success')
      setEditor(null)
      setDirty(false)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeRows = async (targetRows: FilterRow[]): Promise<void> => {
    if (offline || targetRows.length === 0) return
    const names = targetRows.map((row) => row.name)
    const label = isEnglish ? scope.en : scope.zh
    const ok = await confirm({
      title: isEnglish ? `Delete ${label}` : `删除${scope.zh}`,
      message: names.length === 1
        ? isEnglish ? `Delete “${names[0]}”?` : `确定删除“${names[0]}”吗？`
        : isEnglish ? `Delete ${names.length} selected ${label} entries?` : `确定删除选中的 ${names.length} 个${scope.zh}条目吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const name of names) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${scope.xpath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${names.length} entry or entries deleted (not yet committed).` : `已删除 ${names.length} 个条目（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const headers: string[] = [isEnglish ? 'Name' : '名称', isEnglish ? 'Description' : '描述']
    if (isTypeUnionKind(kind)) headers.push(isEnglish ? 'Type' : '类型')
    if (kind === 'route-map-redist') headers.push(isEnglish ? 'Source Protocol' : '源协议')
    headers.push(isEnglish ? 'Entries' : '条目')
    const lines = rows.map((row) => {
      const cells: string[] = [row.name, row.description]
      if (isTypeUnionKind(kind)) cells.push(row.typeLabel)
      if (kind === 'route-map-redist') cells.push(row.sourceLabel)
      cells.push(String(row.count))
      return cells.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')
    })
    const blob = new Blob([[headers.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${kind}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const addRouteEntry = (): void => {
    if (!editor) return
    const seq = nextSequence(editor.routeEntries.map((entry) => entry.seq))
    const entry = newRouteMapEntry(BGP_ROUTE_MAP_FIELDS, seq)
    const index = editor.routeEntries.length
    patchEditor((current) => ({ ...current, routeEntries: [...current.routeEntries, entry] }))
    setSelectedRouteIndex(index)
  }

  const updateRouteEntry = (index: number, patch: Partial<RouteMapEntryState>): void => {
    patchEditor((current) => ({
      ...current,
      routeEntries: current.routeEntries.map((entry, entryIndex) => (entryIndex === index ? { ...entry, ...patch } : entry))
    }))
  }

  const removeRouteEntry = (index: number): void => {
    patchEditor((current) => ({ ...current, routeEntries: current.routeEntries.filter((_, entryIndex) => entryIndex !== index) }))
    setSelectedRouteIndex((previous) => {
      if (previous === null) return null
      if (previous === index) return null
      return previous > index ? previous - 1 : previous
    })
  }

  const changeNewPairSource = (value: string): void => {
    setNewPairSource(value)
    const destinations = REDIST_DESTS[value] ?? []
    if (!destinations.includes(newPairDest)) setNewPairDest(destinations[0] ?? '')
  }

  const addPair = (): void => {
    if (!editor) return
    if (editor.pairs.some((pair) => pair.source === newPairSource && pair.dest === newPairDest)) {
      setFormError(isEnglish ? 'This source and destination protocol pair already exists.' : '该源协议与目标协议组合已存在。')
      return
    }
    const index = editor.pairs.length
    patchEditor((current) => ({ ...current, pairs: [...current.pairs, { source: newPairSource, dest: newPairDest, entries: [] }] }))
    setSelectedPairIndex(index)
    setSelectedRedistEntryIndex(null)
  }

  const selectPair = (index: number): void => {
    setSelectedPairIndex(index)
    setSelectedRedistEntryIndex(null)
  }

  const removePair = (index: number): void => {
    const wasSelected = selectedPairIndex === index
    patchEditor((current) => ({ ...current, pairs: current.pairs.filter((_, pairIndex) => pairIndex !== index) }))
    setSelectedPairIndex((previous) => {
      if (previous === null) return null
      if (previous === index) return null
      return previous > index ? previous - 1 : previous
    })
    if (wasSelected) setSelectedRedistEntryIndex(null)
  }

  const addPairEntry = (): void => {
    if (!editor || selectedPairIndex === null) return
    const pair = editor.pairs[selectedPairIndex]
    if (!pair) return
    const fields = redistFields(pair.source, pair.dest)
    const seq = nextSequence(pair.entries.map((entry) => entry.seq))
    const entry = newRouteMapEntry(fields, seq)
    const entryIndex = pair.entries.length
    patchEditor((current) => ({
      ...current,
      pairs: current.pairs.map((item, pairIndex) => (pairIndex === selectedPairIndex ? { ...item, entries: [...item.entries, entry] } : item))
    }))
    setSelectedRedistEntryIndex(entryIndex)
  }

  const updatePairEntry = (pairIndex: number, entryIndex: number, patch: Partial<RouteMapEntryState>): void => {
    patchEditor((current) => ({
      ...current,
      pairs: current.pairs.map((pair, currentPairIndex) => (currentPairIndex === pairIndex
        ? {
            ...pair,
            entries: pair.entries.map((entry, currentEntryIndex) => (currentEntryIndex === entryIndex ? { ...entry, ...patch } : entry))
          }
        : pair))
    }))
  }

  const removePairEntry = (entryIndex: number): void => {
    if (selectedPairIndex === null) return
    const pairIndex = selectedPairIndex
    patchEditor((current) => ({
      ...current,
      pairs: current.pairs.map((pair, currentPairIndex) => (currentPairIndex === pairIndex
        ? { ...pair, entries: pair.entries.filter((_, currentEntryIndex) => currentEntryIndex !== entryIndex) }
        : pair))
    }))
    setSelectedRedistEntryIndex((previous) => {
      if (previous === null) return null
      if (previous === entryIndex) return null
      return previous > entryIndex ? previous - 1 : previous
    })
  }

  const selectedRouteEntry = selectedRouteIndex !== null ? editor?.routeEntries[selectedRouteIndex] ?? null : null
  const selectedPair = selectedPairIndex !== null ? editor?.pairs[selectedPairIndex] ?? null : null
  const selectedPairEntry = selectedPair && selectedRedistEntryIndex !== null ? selectedPair.entries[selectedRedistEntryIndex] ?? null : null

  const allSelected = rows.length > 0 && rows.every((row) => selectedKeys.includes(row.name))
  const toggleAll = (): void => {
    const names = rows.map((row) => row.name)
    if (allSelected) setSelectedKeys((current) => current.filter((name) => !names.includes(name)))
    else setSelectedKeys((current) => [...new Set([...current, ...names])])
  }

  const renderEditorBody = (): JSX.Element | null => {
    if (!editor) return null
    const body: JSX.Element[] = []
    body.push(
      <section key="basic" className="rf-section">
        <div className="rf-section-head">
          <div className="rf-section-title">
            <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
          </div>
        </div>
        <div className="rf-grid">
          <Field
            label={isEnglish ? 'Name' : '名称'}
            required
            hint={isEnglish ? 'Up to 63 letters, numbers, ".", "_" and "-".' : '最多 63 个字符，仅支持字母、数字、点、下划线和连字符。'}
            htmlFor="rf-name"
          >
            <TextInput
              id="rf-name"
              value={editor.name}
              disabled={!editor.isNew}
              maxLength={63}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => updateEditor({ name: event.target.value })}
            />
          </Field>
          <Field label={isEnglish ? 'Description' : '描述'} className="rf-field-wide" htmlFor="rf-description">
            <TextInput
              id="rf-description"
              value={editor.description}
              maxLength={1024}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => updateEditor({ description: event.target.value })}
            />
          </Field>
        </div>
      </section>
    )
    if (isTypeUnionKind(editor.kind)) {
      body.push(
        <section key="type" className="rf-section">
          <div className="rf-grid">
            <Field label={isEnglish ? 'Type' : '类型'} htmlFor="rf-type">
              <SelectInput id="rf-type" value={editor.type} onChange={(event) => updateEditor({ type: event.target.value, typeTouched: true })}>
                {TYPE_SELECT_OPTIONS[editor.kind].map((option) => (
                  <option key={option.value} value={option.value}>
                    {isEnglish ? option.en : option.zh}
                  </option>
                ))}
              </SelectInput>
            </Field>
          </div>
          <p className="rf-form-note">
            {isEnglish
              ? 'Changing the type replaces the entries of the other type when saved.'
              : '切换类型后保存时，另一种类型已有的条目会被替换。'}
          </p>
        </section>
      )
    }

    if (editor.kind === 'access-list') {
      const ipv6 = editor.type === 'ipv6'
      body.push(
        <section key="entries" className="rf-section">
          <div className="rf-section-head">
            <div className="rf-section-title">
              <h3>{isEnglish ? `Entries (${ipv6 ? 'IPv6' : 'IPv4'})` : `条目（${ipv6 ? 'IPv6' : 'IPv4'}）`}</h3>
            </div>
          </div>
          <AccessRowsTable
            rows={ipv6 ? editor.accessRows.ipv6 : editor.accessRows.ipv4}
            ipv6={ipv6}
            isEnglish={isEnglish}
            onChange={(nextRows) => setAccessRows(ipv6, nextRows)}
          />
        </section>
      )
    } else if (editor.kind === 'prefix-list') {
      const ipv6 = editor.type === 'ipv6'
      body.push(
        <section key="entries" className="rf-section">
          <div className="rf-section-head">
            <div className="rf-section-title">
              <h3>{isEnglish ? `Entries (${ipv6 ? 'IPv6' : 'IPv4'})` : `条目（${ipv6 ? 'IPv6' : 'IPv4'}）`}</h3>
            </div>
          </div>
          <PrefixRowsTable
            rows={ipv6 ? editor.prefixRows.ipv6 : editor.prefixRows.ipv4}
            ipv6={ipv6}
            isEnglish={isEnglish}
            onChange={(nextRows) => setPrefixRows(ipv6, nextRows)}
          />
        </section>
      )
    } else if (editor.kind === 'as-path') {
      body.push(
        <section key="entries" className="rf-section">
          <div className="rf-section-head">
            <div className="rf-section-title">
              <h3>{isEnglish ? 'AS Path Entries' : 'AS 路径条目'}</h3>
            </div>
          </div>
          <AsPathRowsTable rows={editor.asPathRows} isEnglish={isEnglish} onChange={(nextRows) => updateEditor({ asPathRows: nextRows })} />
        </section>
      )
    } else if (editor.kind === 'community') {
      const communityKind: CommunityKind = editor.type === 'large' ? 'large' : editor.type === 'extended' ? 'extended' : 'regular'
      body.push(
        <section key="entries" className="rf-section">
          <div className="rf-section-head">
            <div className="rf-section-title">
              <h3>{isEnglish ? 'Community Entries' : '团体条目'}</h3>
            </div>
          </div>
          <CommunityRowsTable
            rows={editor.communityRows[communityKind]}
            kind={communityKind}
            isEnglish={isEnglish}
            onChange={(nextRows) => setCommunityRows(communityKind, nextRows)}
          />
        </section>
      )
    } else if (editor.kind === 'route-map-bgp') {
      body.push(
        <section key="bgp-entries" className="rf-section">
          <div className="rf-section-head">
            <div className="rf-section-title">
              <h3>{isEnglish ? 'Route-Map Entries' : '路由映射条目'}</h3>
              <Badge tone="blue">{editor.routeEntries.length}</Badge>
            </div>
            <Button variant="secondary" size="sm" icon={<CirclePlus size={13} />} onClick={addRouteEntry}>
              {isEnglish ? 'Add Route Map' : '添加路由映射'}
            </Button>
          </div>
          <RouteMapEntriesTable
            entries={editor.routeEntries}
            isEnglish={isEnglish}
            selectedIndex={selectedRouteIndex}
            onSelect={setSelectedRouteIndex}
            onRemove={removeRouteEntry}
          />
          {selectedRouteEntry ? (
            <div className="rf-subsection">
              <div className="rf-section-head">
                <div className="rf-section-title">
                  <h3>{isEnglish ? `Route-Map Entry ${selectedRouteEntry.seq}` : `路由映射条目 ${selectedRouteEntry.seq}`}</h3>
                </div>
              </div>
              <RouteMapEntryEditor
                entry={selectedRouteEntry}
                fields={BGP_ROUTE_MAP_FIELDS}
                isEnglish={isEnglish}
                onChange={(patch) => { if (selectedRouteIndex !== null) updateRouteEntry(selectedRouteIndex, patch) }}
              />
            </div>
          ) : null}
        </section>
      )
    } else if (editor.kind === 'route-map-redist') {
      body.push(
        <section key="redist-pairs" className="rf-section">
          <div className="rf-section-head">
            <div className="rf-section-title">
              <h3>{isEnglish ? 'Redistribution Route Maps' : '重分发路由映射'}</h3>
            </div>
          </div>
          <div className="rf-add-form">
            <Field label={isEnglish ? 'Source Protocol' : '源协议'} htmlFor="rf-new-pair-source">
              <SelectInput id="rf-new-pair-source" value={newPairSource} onChange={(event) => changeNewPairSource(event.target.value)}>
                {REDIST_SOURCES.map((source) => (
                  <option key={source} value={source}>
                    {isEnglish ? PROTOCOL_LABELS[source].en : PROTOCOL_LABELS[source].zh}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label={isEnglish ? 'Destination Protocol' : '目标协议'} htmlFor="rf-new-pair-dest">
              <SelectInput id="rf-new-pair-dest" value={newPairDest} onChange={(event) => setNewPairDest(event.target.value)}>
                {(REDIST_DESTS[newPairSource] ?? []).map((dest) => (
                  <option key={dest} value={dest}>
                    {isEnglish ? PROTOCOL_LABELS[dest].en : PROTOCOL_LABELS[dest].zh}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <div className="rf-add-form-action">
              <Button variant="secondary" icon={<CirclePlus size={13} />} onClick={addPair}>
                {isEnglish ? 'Add Pair' : '添加组合'}
              </Button>
            </div>
          </div>
          <RedistPairsTable
            pairs={editor.pairs}
            isEnglish={isEnglish}
            selectedIndex={selectedPairIndex}
            onSelect={selectPair}
            onRemove={removePair}
          />
        </section>
      )
      if (selectedPair) {
        const sourceLabel = isEnglish ? PROTOCOL_LABELS[selectedPair.source]?.en ?? selectedPair.source : PROTOCOL_LABELS[selectedPair.source]?.zh ?? selectedPair.source
        const destLabel = isEnglish ? PROTOCOL_LABELS[selectedPair.dest]?.en ?? selectedPair.dest : PROTOCOL_LABELS[selectedPair.dest]?.zh ?? selectedPair.dest
        body.push(
          <section key="redist-entries" className="rf-section">
            <div className="rf-section-head">
              <div className="rf-section-title">
                <h3>{sourceLabel} → {destLabel}</h3>
                <Badge tone="blue">{selectedPair.entries.length}</Badge>
              </div>
              <Button variant="secondary" size="sm" icon={<CirclePlus size={13} />} onClick={addPairEntry}>
                {isEnglish ? 'Add Route Map' : '添加路由映射'}
              </Button>
            </div>
            <RouteMapEntriesTable
              entries={selectedPair.entries}
              isEnglish={isEnglish}
              selectedIndex={selectedRedistEntryIndex}
              onSelect={setSelectedRedistEntryIndex}
              onRemove={removePairEntry}
            />
            {selectedPairEntry ? (
              <div className="rf-subsection">
                <div className="rf-section-head">
                  <div className="rf-section-title">
                    <h3>{isEnglish ? `Route-Map Entry ${selectedPairEntry.seq}` : `路由映射条目 ${selectedPairEntry.seq}`}</h3>
                  </div>
                </div>
                <RouteMapEntryEditor
                  entry={selectedPairEntry}
                  fields={redistFields(selectedPair.source, selectedPair.dest)}
                  isEnglish={isEnglish}
                  onChange={(patch) => { if (selectedPairIndex !== null && selectedRedistEntryIndex !== null) updatePairEntry(selectedPairIndex, selectedRedistEntryIndex, patch) }}
                />
              </div>
            ) : null}
          </section>
        )
      }
    }
    return <>{body}</>
  }

  const listLabel = isEnglish ? scope.en : scope.zh
  const typeColumn = isTypeUnionKind(kind)
  const redistColumn = kind === 'route-map-redist'
  const countLabel = isRouteMapKind(kind)
    ? isEnglish ? 'Route-Map Entries' : '路由映射条目'
    : isEnglish ? 'Entries' : '条目'

  return (
    <section className="panel rf-panel">
      <div className="panel-toolbar rf-toolbar">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={isEnglish ? `Search ${listLabel.toLowerCase()}...` : `搜索${listLabel}...`}
        />
        <div className="toolbar-meta rf-toolbar-meta">
          <span>{isEnglish ? `${rows.length} item(s)` : `共 ${rows.length} 条`}</span>
          <Button variant="secondary" icon={<RefreshCw size={14} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
          <Button variant="secondary" icon={<FileDown size={14} />} onClick={exportCsv} disabled={rows.length === 0}>
            {isEnglish ? 'Export CSV' : '导出 CSV'}
          </Button>
          <Button
            variant="secondary"
            icon={<Trash2 size={14} />}
            onClick={() => void removeRows(selectedRows)}
            disabled={offline || selectedRows.length === 0}
          >
            {isEnglish ? `Delete (${selectedRows.length})` : `删除（${selectedRows.length}）`}
          </Button>
          <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline || loading}>
            {isEnglish ? 'Add' : '添加'}
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rf-notice-wrap">
          <Notice tone="danger">
            {isEnglish ? 'Failed to load routing filters: ' : '路由过滤器读取失败：'}
            {error}
            <button type="button" className="text-link rf-retry" onClick={reload}>
              {isEnglish ? 'Retry' : '重试'}
            </button>
          </Notice>
        </div>
      ) : null}

      {loading ? (
        <SkeletonRows rows={5} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={query ? <Search size={24} /> : <Route size={24} />}
          title={query
            ? isEnglish ? 'No matching entries' : '没有匹配的条目'
            : isEnglish ? `No ${listLabel.toLowerCase()} yet` : `还没有${scope.zh}`}
          description={query
            ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
            : isEnglish ? 'Add an entry to configure routing filters for this family.' : '添加条目以配置该类型的路由过滤器。'}
          action={query ? (
            <Button variant="secondary" onClick={() => setQuery('')}>
              {isEnglish ? 'Clear Search' : '清除搜索'}
            </Button>
          ) : (
            <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
              {isEnglish ? 'Add' : '添加'}
            </Button>
          )}
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table rf-table">
            <thead>
              <tr>
                <th style={{ width: '42px' }}>
                  <Checkbox
                    checked={allSelected}
                    aria-label={isEnglish ? 'Select all' : '全选'}
                    onChange={toggleAll}
                  />
                </th>
                <th style={{ width: '22%' }}>{isEnglish ? 'Name' : '名称'}</th>
                <th>{isEnglish ? 'Description' : '描述'}</th>
                {typeColumn ? <th style={{ width: '12%' }}>{isEnglish ? 'Type' : '类型'}</th> : null}
                {redistColumn ? <th style={{ width: '15%' }}>{isEnglish ? 'Source Protocol' : '源协议'}</th> : null}
                <th style={{ width: '11%' }}>{countLabel}</th>
                <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const selected = selectedKeys.includes(row.name)
                return (
                  <tr key={row.name} className={selected ? 'rf-row-selected' : undefined}>
                    <td>
                      <Checkbox
                        checked={selected}
                        aria-label={isEnglish ? `Select ${row.name}` : `选择 ${row.name}`}
                        onChange={(event) => {
                          if (event.target.checked) setSelectedKeys((current) => [...new Set([...current, row.name])])
                          else setSelectedKeys((current) => current.filter((name) => name !== row.name))
                        }}
                      />
                    </td>
                    <td>
                      <button type="button" className="link-cell" title={row.name} onClick={() => openEdit(row)} disabled={loading}>
                        {row.name}
                      </button>
                    </td>
                    <td>
                      <span className="cell-description" title={row.description}>
                        {row.description || '—'}
                      </span>
                    </td>
                    {typeColumn ? (
                      <td>
                        {row.typeLabel ? <Badge tone="blue">{row.typeLabel}</Badge> : '—'}
                      </td>
                    ) : null}
                    {redistColumn ? (
                      <td>
                        {row.sourceLabel ? <Badge tone="green">{row.sourceLabel}</Badge> : '—'}
                      </td>
                    ) : null}
                    <td>
                      <Badge tone="neutral">{row.count}</Badge>
                    </td>
                    <td className="col-actions">
                      <div className="row-actions">
                        <IconButton
                          label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                          disabled={offline || loading}
                          onClick={() => cloneRow(row)}
                        >
                          <Copy size={15} />
                        </IconButton>
                        <IconButton
                          label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                          disabled={loading}
                          onClick={() => openEdit(row)}
                        >
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton
                          label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                          tone="danger"
                          disabled={offline || loading}
                          onClick={() => void removeRows([row])}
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
      )}

      <Drawer
        open={editor !== null}
        eyebrow={isEnglish ? 'Routing Filters' : '路由过滤器'}
        title={
          editor
            ? editor.isNew
              ? isEnglish ? `Add ${scope.en}` : `新建${scope.zh}`
              : isEnglish ? `Edit “${editor.name}”` : `编辑“${editor.name}”`
            : ''
        }
        description={isEnglish
          ? 'Changes are written to the candidate configuration and take effect after commit.'
          : '保存后写入候选配置，提交后生效。'}
        width={editor && isRouteMapKind(editor.kind) ? 1120 : 960}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="rf-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || offline || !editor.name.trim()}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="rf-editor">
            {offline ? <Notice tone="warning">{isEnglish ? 'Offline: saving is disabled.' : '当前离线：保存已禁用。'}</Notice> : null}
            {renderEditorBody()}
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="rf-editor-note">
              {isEnglish
                ? 'Unknown fields on existing entries are preserved when editing; only the candidate configuration is changed.'
                : '编辑已有条目时会保留未展示的字段；仅修改候选配置，不会自动提交。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export function RoutingFiltersPage(_props?: { pageId?: string }): JSX.Element {
  const { language, offline, session } = useApp()
  const isEnglish = language === 'en'
  const [active, setActive] = useState<FilterKind>('access-list')
  const activeScope = scopeOf(active)
  return (
    <div className="page routing-filters-page" data-session={session.label || session.host}>
      <PageHeader
        eyebrow={isEnglish ? 'Network > Routing > Routing Profiles > Filters' : '网络 > 路由 > 路由配置文件 > 过滤器'}
        title={isEnglish ? 'Routing Filters' : '路由过滤器'}
        description={isEnglish
          ? 'Configure access lists, prefix lists, AS path lists, community lists, BGP route maps and redistribution route maps.'
          : '配置访问列表、前缀列表、AS 路径列表、团体列表、BGP 路由映射与重分发路由映射。'}
        actions={<Badge tone="blue">Web UI</Badge>}
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</Notice> : null}

      <div className="webui-scope-tabs rf-tabs" role="tablist" aria-label={isEnglish ? 'Routing filter families' : '路由过滤器类型'}>
        {SCOPES.map((scope) => {
          const isActive = scope.key === active
          return (
            <button
              key={scope.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`webui-scope-tab ${isActive ? 'is-active' : ''}`}
              onClick={() => setActive(scope.key)}
            >
              <span>{isEnglish ? scope.en : scope.zh}</span>
              {isActive ? <span className="rf-tab-mark">•</span> : null}
            </button>
          )
        })}
      </div>

      <div className="rf-scope" role="tabpanel" aria-label={isEnglish ? activeScope.en : activeScope.zh}>
        <RoutingFilterPanel key={active} scope={activeScope} isEnglish={isEnglish} offline={offline} />
      </div>
    </div>
  )
}
