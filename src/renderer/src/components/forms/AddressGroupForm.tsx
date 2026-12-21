import type { FormEvent, JSX } from 'react'
import { useState } from 'react'
import type { AddressGroup } from '@shared/types'
import { useApp } from '../../lib/app-context'
import { messageOf } from '../../lib/api'
import { Button, Drawer, Field, MultiSelect, Notice, Textarea, TextInput } from '../ui'

interface AddressGroupFormProps {
  record?: AddressGroup
  onClose: () => void
}

export function AddressGroupForm({ record, onClose }: AddressGroupFormProps): JSX.Element {
  const { snapshot, createRecord, updateRecord, notify } = useApp()
  const isEdit = Boolean(record)
  const [name, setName] = useState(record?.name ?? '')
  const [mode, setMode] = useState<'static' | 'dynamic'>(record?.mode ?? 'static')
  const [members, setMembers] = useState<string[]>(record?.members ?? [])
  const [filter, setFilter] = useState(record?.filter ?? '')
  const [description, setDescription] = useState(record?.description ?? '')
  const [tags, setTags] = useState<string[]>(record?.tags ?? [])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('请输入地址组名称')
      return
    }
    if (mode === 'dynamic' && !filter.trim()) {
      setError('动态地址组必须填写过滤器表达式')
      return
    }
    if (mode === 'static' && members.length === 0) {
      setError('静态地址组至少需要选择一个地址对象')
      return
    }
    setSaving(true)
    try {
      const payload: AddressGroup = {
        name: name.trim(),
        mode,
        members: mode === 'static' ? members : [],
        filter: mode === 'dynamic' ? filter.trim() : '',
        description: description.trim(),
        tags
      }
      if (isEdit && record) {
        await updateRecord('addressGroups', record.name, payload)
        notify(`已更新地址组“${payload.name}”`, 'success')
      } else {
        await createRecord('addressGroups', payload)
        notify(`已创建地址组“${payload.name}”`, 'success')
      }
      onClose()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open
      title={isEdit ? '编辑地址组' : '新建地址组'}
      eyebrow="对象 / 地址组"
      description="静态地址组由地址对象组成；动态地址组根据过滤器自动匹配。"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" type="submit" form="address-group-form" loading={saving}>
            保存
          </Button>
        </>
      }
    >
      <form id="address-group-form" className="form-stack" onSubmit={(event) => void submit(event)}>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Field label="名称" required hint={isEdit ? '名称创建后不可修改。' : '例如 web-servers、office-subnets。'}>
          <TextInput
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="输入唯一名称"
            disabled={isEdit || saving}
            autoFocus={!isEdit}
            spellCheck={false}
          />
        </Field>

        <Field label="类型" required>
          <div className="segmented">
            <button
              type="button"
              className={mode === 'static' ? 'is-active' : ''}
              onClick={() => setMode('static')}
              disabled={saving}
            >
              静态地址组
            </button>
            <button
              type="button"
              className={mode === 'dynamic' ? 'is-active' : ''}
              onClick={() => setMode('dynamic')}
              disabled={saving}
            >
              动态地址组
            </button>
          </div>
        </Field>

        {mode === 'static' ? (
          <Field label="成员" required hint="只能选择已存在的地址对象。">
            <MultiSelect
              value={members}
              onChange={setMembers}
              options={snapshot.addresses.map((item) => item.name)}
              placeholder="选择地址对象..."
              disabled={saving}
              emptyText="还没有地址对象，可先创建地址对象。"
            />
          </Field>
        ) : (
          <Field label="过滤器表达式" required hint="例如 'web' and 'prod'，按标签或属性筛选动态地址。">
            <TextInput
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="'web' and 'prod'"
              disabled={saving}
              spellCheck={false}
            />
          </Field>
        )}

        <Field label="描述">
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="可选，说明此地址组的用途"
            rows={3}
            disabled={saving}
          />
        </Field>
        <Field label="标签" hint="只能使用已在防火墙上定义的标签。">
          <MultiSelect
            value={tags}
            onChange={setTags}
            options={snapshot.tags}
            placeholder="选择标签..."
            disabled={saving}
            emptyText="防火墙尚未定义标签，可在“标签”页面创建。"
          />
        </Field>
      </form>
    </Drawer>
  )
}
