import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Boxes,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Trash2
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { uniqueCopyName } from '../lib/copyName'
import { messageOf, unwrap } from '../lib/api'
import {
  Badge,
  Button,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  MultiSelect,
  Notice,
  PageHeader,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './SecurityProfileGroupsPage.css'

const DEVICE_NAME = 'localhost.localdomain'

type ProfileTypeKey =
  | 'virus'
  | 'spyware'
  | 'vulnerability'
  | 'url-filtering'
  | 'file-blocking'
  | 'wildfire-analysis'
  | 'data-filtering'
  | 'gtp'
  | 'sctp'

interface ProfileTypeDef {
  key: ProfileTypeKey
  label: string
  labelEn: string
  hint: string
  hintEn: string
  tone: 'blue' | 'green' | 'amber' | 'violet' | 'red' | 'neutral'
}

const PROFILE_TYPES: ProfileTypeDef[] = [
  { key: 'virus', label: '防病毒', labelEn: 'Antivirus', hint: '防病毒配置文件', hintEn: 'Antivirus profiles', tone: 'blue' },
  { key: 'spyware', label: '防间谍软件', labelEn: 'Anti-Spyware', hint: '防间谍软件配置文件', hintEn: 'Anti-Spyware profiles', tone: 'violet' },
  { key: 'vulnerability', label: '漏洞保护', labelEn: 'Vulnerability Protection', hint: '漏洞保护配置文件', hintEn: 'Vulnerability Protection profiles', tone: 'red' },
  { key: 'url-filtering', label: 'URL 过滤', labelEn: 'URL Filtering', hint: 'URL 过滤配置文件', hintEn: 'URL Filtering profiles', tone: 'green' },
  { key: 'file-blocking', label: '文件传送阻止', labelEn: 'File Blocking', hint: '文件传送阻止配置文件', hintEn: 'File Blocking profiles', tone: 'amber' },
  { key: 'wildfire-analysis', label: 'WildFire 分析', labelEn: 'WildFire Analysis', hint: 'WildFire 分析配置文件', hintEn: 'WildFire Analysis profiles', tone: 'amber' },
  { key: 'data-filtering', label: '数据过滤', labelEn: 'Data Filtering', hint: '数据过滤配置文件', hintEn: 'Data Filtering profiles', tone: 'violet' },
  { key: 'gtp', label: '移动网络保护', labelEn: 'Mobile Network Protection (GTP)', hint: 'GTP 配置文件', hintEn: 'GTP profiles', tone: 'neutral' },
  { key: 'sctp', label: 'SCTP 保护', labelEn: 'SCTP Protection', hint: 'SCTP 配置文件', hintEn: 'SCTP profiles', tone: 'neutral' }
]

const TYPE_BY_KEY: Record<ProfileTypeKey, ProfileTypeDef> = Object.fromEntries(
  PROFILE_TYPES.map((type) => [type.key, type])
) as Record<ProfileTypeKey, ProfileTypeDef>

interface GroupEditor {
  isNew: boolean
  originalName: string
  name: string
  members: Record<ProfileTypeKey, string[]>
  entry: XmlElement | null
}

function emptyMembers(): Record<ProfileTypeKey, string[]> {
  return Object.fromEntries(PROFILE_TYPES.map((type) => [type.key, []])) as unknown as Record<ProfileTypeKey, string[]>
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function readMembers(entry: XmlElement | null | undefined, key: ProfileTypeKey): string[] {
  const node = entry ? childOf(entry, key) : null
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readAllMembers(entry: XmlElement): Record<ProfileTypeKey, string[]> {
  const result = emptyMembers()
  for (const type of PROFILE_TYPES) result[type.key] = readMembers(entry, type.key)
  return result
}

function totalMembers(members: Record<ProfileTypeKey, string[]>): number {
  return PROFILE_TYPES.reduce((total, type) => total + members[type.key].length, 0)
}

function applyEditor(editor: GroupEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  for (const type of PROFILE_TYPES) {
    removeChildren(entry, type.key)
    const values = editor.members[type.key]
    if (values.length === 0) continue
    const node = emptyElement(type.key)
    for (const value of values) {
      const member = emptyElement('member')
      member.text = value
      node.children.push(member)
    }
    entry.children.push(node)
  }
  return entry
}

export function SecurityProfileGroupsPage(): JSX.Element {
  const { session, offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const groupBaseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profile-group`
  const groupSteps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'profile-group' }
    ],
    [vsys]
  )
  const [groups, setGroups] = useState<XmlElement[]>([])
  const [available, setAvailable] = useState<Record<ProfileTypeKey, string[]>>(() => emptyMembers())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<GroupEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  const typeLabel = (type: ProfileTypeDef): string => (isEnglish ? type.labelEn : type.label)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const requests = [
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: groupBaseXPath })),
          ...PROFILE_TYPES.map((type) =>
            unwrap(
              window.pa.executeRawApi({
                action: 'get',
                xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/${type.key}`
              })
            )
          )
        ]
        const settled = await Promise.allSettled(requests)
        if (cancelled) return
        const groupResult = settled[0]
        if (groupResult.status === 'rejected') throw groupResult.reason
        const groupValue = groupResult.value as { raw: string }
        const groupNode = parseConfigResponse(groupValue.raw, groupSteps)
        setGroups(
          (groupNode?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )

        const availableNext = emptyMembers()
        const failures: string[] = []
        PROFILE_TYPES.forEach((type, index) => {
          const result = settled[index + 1]
          if (result.status === 'rejected') {
            const reason = result.reason
            if (!isMissingNodeError(reason)) failures.push(`${type.key}: ${messageOf(reason)}`)
            return
          }
          const value = result.value as { raw: string }
          const steps: PathStep[] = [
            { key: 'devices' },
            { key: 'entry', name: DEVICE_NAME },
            { key: 'vsys' },
            { key: 'entry', name: vsys },
            { key: 'profiles' },
            { key: type.key }
          ]
          const node = parseConfigResponse(value.raw, steps)
          availableNext[type.key] = (node?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((child) => child.attributes.name)
            .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        })
        setAvailable(availableNext)
        if (failures.length > 0) setError(failures.join('; '))
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setGroups([])
        setAvailable(emptyMembers())
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [groupBaseXPath, groupSteps, reloadKey, vsys])

  const filteredGroups = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...groups].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const members = readAllMembers(entry)
      return [
        entry.attributes.name ?? '',
        ...PROFILE_TYPES.flatMap((type) => [type.label, type.labelEn, ...members[type.key]])
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    })
  }, [groups, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', members: emptyMembers(), entry: null })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      members: readAllMembers(entry),
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
  }

  const copyGroup = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      groups.map((item) => item.attributes.name ?? '').filter(Boolean),
      31
    )
    setEditor({
      isNew: true,
      originalName: '',
      name,
      members: readAllMembers(entry),
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<GroupEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const setTypeMembers = (key: ProfileTypeKey, values: string[]): void => {
    if (!editor) return
    updateEditor({ members: { ...editor.members, [key]: values } })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this security profile group will be lost on close.' : '当前安全配置文件组的修改尚未保存，关闭后会丢失。',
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
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a group name.' : '请输入组名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'Group name must be 1–31 letters, numbers, dots, underscores or hyphens.' : '组名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && groups.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A group with this name already exists.' : '已存在同名配置文件组。')
      return
    }
    if (totalMembers(editor.members) === 0) {
      setFormError(isEnglish ? 'Select at least one security profile for this group.' : '请至少为一个类型选择一个安全配置文件加入此组。')
      return
    }
    for (const type of PROFILE_TYPES) {
      const allowed = new Set([...(available[type.key] ?? []), ...(editor.isNew ? [] : readMembers(editor.entry, type.key))])
      if (editor.members[type.key].some((member) => !allowed.has(member))) {
        setFormError(isEnglish ? `One selected ${type.labelEn} profile is no longer available.` : `所选${type.label}配置文件中有已不存在的项目，请重新选择。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: groupBaseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${groupBaseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Profile group “${name}” created (not yet committed).` : `已创建安全配置文件组“${name}”（尚未提交）。`
          : isEnglish ? `Profile group “${name}” saved (not yet committed).` : `已保存安全配置文件组“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeGroup = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete Security Profile Group' : '删除安全配置文件组',
      message: isEnglish ? `Delete profile group “${name}”?` : `确定删除安全配置文件组“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security rules referencing this group must be updated separately.']
        : ['删除会写入候选配置，提交后生效。', '引用此组的安全策略需要另行调整。'],
      confirmLabel: isEnglish ? 'Delete Group' : '删除配置文件组',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${groupBaseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `Profile group “${name}” deleted (not yet committed).` : `已删除安全配置文件组“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const groupsWithMember = PROFILE_TYPES.filter((type) => (available[type.key] ?? []).length > 0)

  return (
    <div className="page security-profile-groups-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Security Profiles > Profile Groups' : '对象 > 安全配置文件 > 安全配置文件组'}
        title={isEnglish ? 'Security Profile Groups' : '安全配置文件组'}
        description={isEnglish ? 'Bundle existing security profiles from multiple types into reusable groups.' : '把多种类型已存在的安全配置文件组合成一个可复用的安全配置文件组，供安全策略直接引用。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：配置文件组编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load profile groups: ' : '安全配置文件组读取失败：'}
          {error}
          <button type="button" className="text-link security-profile-group-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel security-profile-group-panel">
        <div className="panel-toolbar security-profile-group-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search groups or profile members...' : '搜索配置文件组名称或配置文件成员...'}
          />
          <div className="toolbar-meta security-profile-group-toolbar-meta">
            <span>{isEnglish ? `${filteredGroups.length} group(s)` : `共 ${filteredGroups.length} 个配置文件组`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Profile Group' : '新建配置文件组'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredGroups.length === 0 ? (
          <EmptyState
            icon={<Boxes size={26} />}
            title={query ? (isEnglish ? 'No matching profile groups' : '没有匹配的配置文件组') : (isEnglish ? 'No profile groups yet' : '还没有安全配置文件组')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a group and choose existing profiles by type; profiles of other types can be added later.'
                  : '新建组时按类型勾选已有配置文件即可；尚未创建的配置文件类型不会出现在候选中。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Profile Group' : '新建配置文件组'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table security-profile-group-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Group Name' : '组名称'}</th>
                  <th>{isEnglish ? 'Included Profiles' : '包含的配置文件'}</th>
                  <th>{isEnglish ? 'Total' : '总成员数'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredGroups.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const members = readAllMembers(entry)
                  const total = totalMembers(members)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="security-profile-group-name">
                          <span className="security-profile-group-icon"><Layers size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        {total > 0 ? (
                          <div className="security-profile-group-badges">
                            {PROFILE_TYPES.filter((type) => members[type.key].length > 0).map((type) => (
                              <Badge key={type.key} tone={type.tone}>
                                {typeLabel(type)} · {members[type.key].length}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="muted">{isEnglish ? 'No profiles' : '未包含配置文件'}</span>
                        )}
                      </td>
                      <td><span className="security-profile-group-count">{total}</span></td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyGroup(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeGroup(entry)} disabled={offline || loading}>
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
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish ? 'Add Security Profile Group' : '新建安全配置文件组'
              : isEnglish ? `Edit “${editor.name}”` : `编辑安全配置文件组“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={780}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="security-profile-group-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Profile Group' : '保存配置文件组'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="security-profile-group-editor">
            <section className="security-profile-group-section">
              <div className="security-profile-group-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本设置'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Group Name' : '组名称'}
                required
                hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters. Use a name that describes the scope, for example OUTBOUND-SECURITY.' : '支持字母、数字、点、下划线和短横线，最多 31 个字符；建议使用能说明用途的名称，例如 OUTBOUND-SECURITY。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={31}
                  placeholder={isEnglish ? 'for example OUTBOUND-SECURITY' : '例如 OUTBOUND-SECURITY'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
            </section>

            <section className="security-profile-group-section">
              <div className="security-profile-group-section-head">
                <div>
                  <h3>{isEnglish ? 'Profile Members' : '配置文件成员'}</h3>
                  <p>
                    {isEnglish
                      ? 'Select one or more existing profiles for each type. Types with no configured profiles are disabled.'
                      : '按类型从设备已有配置文件中选择一个或多个加入组；设备上尚未创建的类型不可选。'}
                  </p>
                </div>
              </div>
              <div className="security-profile-group-type-list">
                {PROFILE_TYPES.map((type) => {
                  const existing = editor.isNew ? [] : readMembers(editor.entry, type.key)
                  const options = Array.from(new Set([...(available[type.key] ?? []), ...existing])).sort((left, right) =>
                    left.localeCompare(right, undefined, { numeric: true })
                  )
                  const disabled = options.length === 0
                  return (
                    <div className={`security-profile-group-type-row ${disabled ? 'is-disabled' : ''}`} key={type.key}>
                      <div className="security-profile-group-type-label">
                        <Badge tone={type.tone}>{typeLabel(type)}</Badge>
                        <small>
                          {disabled
                            ? isEnglish ? `No ${type.hintEn} on this device` : `设备上尚无${type.hint}`
                            : isEnglish ? `${options.length} available` : `可选 ${options.length} 个`}
                        </small>
                      </div>
                      <div className="security-profile-group-type-picker">
                        <MultiSelect
                          value={editor.members[type.key]}
                          onChange={(values) => setTypeMembers(type.key, values)}
                          options={options}
                          placeholder={
                            disabled
                              ? isEnglish ? 'None available' : '暂无可选配置文件'
                              : isEnglish ? `Select ${type.hintEn}` : `选择${type.hint}`
                          }
                          disabled={disabled}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
              {groupsWithMember.length === 0 ? (
                <div className="security-profile-group-empty-note">
                  {isEnglish
                    ? 'No security profiles exist on this device yet. Create profiles under Security Profiles first, then return to build a group.'
                    : '当前设备尚未创建任何安全配置文件。请先在「对象 > 安全配置文件」中创建配置文件，再回到这里组合成组。'}
                </div>
              ) : null}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="security-profile-group-editor-note">
              {isEnglish ? 'Only profile types with existing profiles can be selected; group members are written as references and are not duplicated.' : '仅可选择设备上已存在的配置文件；组内保存的是引用关系，不会复制配置文件内容。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
