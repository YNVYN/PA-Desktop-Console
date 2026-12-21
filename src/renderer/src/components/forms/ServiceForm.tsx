import type { FormEvent, JSX } from 'react'
import { useState } from 'react'
import type { ServiceObject } from '@shared/types'
import { useApp } from '../../lib/app-context'
import { messageOf } from '../../lib/api'
import { Button, Drawer, Field, MultiSelect, Notice, TextInput, Textarea } from '../ui'

interface ServiceFormProps {
  record?: ServiceObject
  onClose: () => void
}

export function ServiceForm({ record, onClose }: ServiceFormProps): JSX.Element {
  const { snapshot, createRecord, updateRecord, notify } = useApp()
  const isEdit = Boolean(record)
  const [name, setName] = useState(record?.name ?? '')
  const [protocol, setProtocol] = useState<'tcp' | 'udp'>(record?.protocol ?? 'tcp')
  const [port, setPort] = useState(record?.port ?? '')
  const [sourcePort, setSourcePort] = useState(record?.sourcePort ?? 'any')
  const [description, setDescription] = useState(record?.description ?? '')
  const [tags, setTags] = useState<string[]>(record?.tags ?? [])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('请输入服务对象名称')
      return
    }
    if (!port.trim()) {
      setError('请输入目的端口')
      return
    }
    setSaving(true)
    try {
      const payload: ServiceObject = {
        name: name.trim(),
        protocol,
        port: port.trim(),
        sourcePort: sourcePort.trim() || 'any',
        description: description.trim(),
        tags
      }
      if (isEdit && record) {
        await updateRecord('services', record.name, payload)
        notify(`已更新服务对象“${payload.name}”`, 'success')
      } else {
        await createRecord('services', payload)
        notify(`已创建服务对象“${payload.name}”`, 'success')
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
      title={isEdit ? '编辑服务对象' : '新建服务对象'}
      eyebrow="对象 / 服务"
      description="自定义 TCP 或 UDP 服务。端口支持单个端口、范围和逗号分隔的多个端口。"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" type="submit" form="service-form" loading={saving}>
            保存
          </Button>
        </>
      }
    >
      <form id="service-form" className="form-stack" onSubmit={(event) => void submit(event)}>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Field label="名称" required hint={isEdit ? '名称创建后不可修改。' : '例如 app-https-8443。'}>
          <TextInput
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="输入唯一名称"
            disabled={isEdit || saving}
            autoFocus={!isEdit}
            spellCheck={false}
          />
        </Field>
        <Field label="协议" required>
          <div className="segmented">
            <button
              type="button"
              className={protocol === 'tcp' ? 'is-active' : ''}
              onClick={() => setProtocol('tcp')}
              disabled={saving}
            >
              TCP
            </button>
            <button
              type="button"
              className={protocol === 'udp' ? 'is-active' : ''}
              onClick={() => setProtocol('udp')}
              disabled={saving}
            >
              UDP
            </button>
          </div>
        </Field>
        <div className="form-grid-2">
          <Field label="目的端口" required hint="例如 443、8000-8080 或 80,443。">
            <TextInput
              value={port}
              onChange={(event) => setPort(event.target.value)}
              placeholder="443"
              disabled={saving}
              spellCheck={false}
            />
          </Field>
          <Field label="源端口" hint="默认 any；可填端口范围。">
            <TextInput
              value={sourcePort}
              onChange={(event) => setSourcePort(event.target.value)}
              placeholder="any"
              disabled={saving}
              spellCheck={false}
            />
          </Field>
        </div>
        <Field label="描述">
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="可选，说明此服务的用途"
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
