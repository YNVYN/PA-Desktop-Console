import type { FormEvent, JSX } from 'react'
import { useState } from 'react'
import type { ServiceGroup } from '@shared/types'
import { useApp } from '../../lib/app-context'
import { messageOf } from '../../lib/api'
import { COMMON_SERVICES } from '../../lib/constants'
import { Button, Drawer, Field, MultiSelect, Notice, TextInput } from '../ui'

interface ServiceGroupFormProps {
  record?: ServiceGroup
  onClose: () => void
}

export function ServiceGroupForm({ record, onClose }: ServiceGroupFormProps): JSX.Element {
  const { snapshot, createRecord, updateRecord, notify } = useApp()
  const isEdit = Boolean(record)
  const [name, setName] = useState(record?.name ?? '')
  const [members, setMembers] = useState<string[]>(record?.members ?? [])
  const [tags, setTags] = useState<string[]>(record?.tags ?? [])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const options = Array.from(
    new Set([
      ...snapshot.services.map((item) => item.name),
      ...COMMON_SERVICES.filter((item) => item !== 'any' && item !== 'application-default')
    ])
  )

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('请输入服务组名称')
      return
    }
    if (members.length === 0) {
      setError('服务组至少需要一个成员')
      return
    }
    setSaving(true)
    try {
      const payload: ServiceGroup = {
        name: name.trim(),
        members,
        tags
      }
      if (isEdit && record) {
        await updateRecord('serviceGroups', record.name, payload)
        notify(`已更新服务组“${payload.name}”`, 'success')
      } else {
        await createRecord('serviceGroups', payload)
        notify(`已创建服务组“${payload.name}”`, 'success')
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
      title={isEdit ? '编辑服务组' : '新建服务组'}
      eyebrow="对象 / 服务组"
      description="服务组可组合多个自定义服务或预定义服务。"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" type="submit" form="service-group-form" loading={saving}>
            保存
          </Button>
        </>
      }
    >
      <form id="service-group-form" className="form-stack" onSubmit={(event) => void submit(event)}>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Field label="名称" required hint={isEdit ? '名称创建后不可修改。' : '例如 web-services。'}>
          <TextInput
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="输入唯一名称"
            disabled={isEdit || saving}
            autoFocus={!isEdit}
            spellCheck={false}
          />
        </Field>
        <Field
          label="成员"
          required
          hint="可从自定义服务和常用预定义服务中选择；也可以输入其他预定义服务名称后按 Enter。"
        >
          <MultiSelect
            value={members}
            onChange={setMembers}
            options={options}
            allowCustom
            placeholder="选择或输入服务名称..."
            disabled={saving}
            emptyText="还没有可用的服务对象。"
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
