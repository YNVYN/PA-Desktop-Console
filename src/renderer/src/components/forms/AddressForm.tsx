import type { FormEvent, JSX } from 'react'
import { useState } from 'react'
import type { AddressObject, AddressType } from '@shared/types'
import { useApp } from '../../lib/app-context'
import { messageOf } from '../../lib/api'
import { ADDRESS_TYPE_HINTS, ADDRESS_TYPE_LABELS, ADDRESS_TYPE_PLACEHOLDERS } from '../../lib/constants'
import { Drawer, Field, MultiSelect, Notice, SelectInput, TextInput, Textarea, Button } from '../ui'

interface AddressFormProps {
  record?: AddressObject
  onClose: () => void
}

export function AddressForm({ record, onClose }: AddressFormProps): JSX.Element {
  const { snapshot, createRecord, updateRecord, notify } = useApp()
  const isEdit = Boolean(record)
  const [name, setName] = useState(record?.name ?? '')
  const [type, setType] = useState<AddressType>(record?.type ?? 'ip-netmask')
  const [value, setValue] = useState(record?.value ?? '')
  const [description, setDescription] = useState(record?.description ?? '')
  const [tags, setTags] = useState<string[]>(record?.tags ?? [])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('请输入地址对象名称')
      return
    }
    if (!value.trim()) {
      setError('请输入地址值')
      return
    }
    setSaving(true)
    try {
      const payload: AddressObject = {
        name: name.trim(),
        type,
        value: value.trim(),
        description: description.trim(),
        tags
      }
      if (isEdit && record) {
        await updateRecord('addresses', record.name, payload)
        notify(`已更新地址对象“${payload.name}”`, 'success')
      } else {
        await createRecord('addresses', payload)
        notify(`已创建地址对象“${payload.name}”`, 'success')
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
      title={isEdit ? '编辑地址对象' : '新建地址对象'}
      eyebrow="对象 / 地址"
      description="地址对象会保存到候选配置，提交后才会在防火墙生效。"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" type="submit" form="address-form" loading={saving}>
            保存
          </Button>
        </>
      }
    >
      <form id="address-form" className="form-stack" onSubmit={(event) => void submit(event)}>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Field label="名称" required hint={isEdit ? '名称创建后不可修改。' : '例如 web-server、office-network。'}>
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
          <SelectInput value={type} onChange={(event) => setType(event.target.value as AddressType)} disabled={saving}>
            {(Object.keys(ADDRESS_TYPE_LABELS) as AddressType[]).map((key) => (
              <option key={key} value={key}>
                {ADDRESS_TYPE_LABELS[key]}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field label="地址值" required hint={ADDRESS_TYPE_HINTS[type]}>
          <TextInput
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={ADDRESS_TYPE_PLACEHOLDERS[type]}
            disabled={saving}
            spellCheck={false}
          />
        </Field>
        <Field label="描述">
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="可选，说明此地址的用途"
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
