import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SshCommandSnippet } from '@shared/types'
import {
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Save,
  Search,
  Terminal,
  Trash2,
  X
} from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  Button,
  Field,
  IconButton,
  SearchInput,
  Textarea,
  TextInput
} from './ui'

/**
 * SSH snippets are intentionally global: the same set is shared by every
 * device profile, so switching firewalls does not require re-entering them.
 */
export function SshCommandsCard(): JSX.Element {
  const { notify, confirm } = useApp()
  const [commands, setCommands] = useState<SshCommandSnippet[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editorLabel, setEditorLabel] = useState('')
  const [editorCommand, setEditorCommand] = useState('')
  const [saving, setSaving] = useState(false)

  const loadCommands = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      setCommands(await unwrap(window.pa.listSshCommands()))
    } catch (error) {
      notify(messageOf(error), 'error')
    } finally {
      setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    void loadCommands()
  }, [loadCommands])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return commands
    return commands.filter((item) =>
      `${item.label}\n${item.command}`.toLowerCase().includes(needle)
    )
  }, [commands, query])

  const startNew = (): void => {
    setEditingId(null)
    setEditorLabel('')
    setEditorCommand('')
    setEditorOpen(true)
  }

  const startEdit = (item: SshCommandSnippet): void => {
    setEditingId(item.id)
    setEditorLabel(item.label)
    setEditorCommand(item.command)
    setEditorOpen(true)
  }

  const cancelEdit = (): void => {
    setEditorOpen(false)
    setEditingId(null)
    setEditorLabel('')
    setEditorCommand('')
  }

  const save = async (): Promise<void> => {
    if (!editorLabel.trim() || !editorCommand.trim()) {
      notify('命令名称和命令内容不能为空', 'error')
      return
    }
    setSaving(true)
    try {
      await unwrap(
        window.pa.saveSshCommand({
          id: editingId ?? undefined,
          label: editorLabel,
          command: editorCommand
        })
      )
      cancelEdit()
      await loadCommands()
      notify('常用命令已保存，所有设备共用', 'success')
    } catch (error) {
      notify(messageOf(error), 'error')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (item: SshCommandSnippet): Promise<void> => {
    const ok = await confirm({
      title: '删除常用命令',
      message: `确定删除“${item.label}”吗？`,
      details: ['只删除本机保存的命令，不会影响任何防火墙配置。', '该命令会同时从所有设备的常用命令列表中移除。'],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.deleteSshCommand(item.id))
      await loadCommands()
      notify('常用命令已删除', 'success')
    } catch (error) {
      notify(messageOf(error), 'error')
    }
  }

  return (
    <section className="card settings-card settings-card-wide ssh-settings-card">
      <div className="card-heading">
        <div>
          <h3>SSH 常用命令</h3>
          <p>所有防火墙共享；保存在本机用户目录。</p>
        </div>
        <Terminal size={20} />
      </div>

      <div className="ssh-settings-toolbar">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="搜索名称或命令..."
          className="ssh-settings-search"
        />
        <Button
          variant="primary"
          icon={<Plus size={16} />}
          onClick={startNew}
          disabled={editorOpen}
        >
          新建常用命令
        </Button>
      </div>

      {editorOpen ? (
        <div className="ssh-settings-editor">
          <div className="form-grid-2">
            <Field label="名称" hint="最多 80 个字符。">
              <TextInput
                value={editorLabel}
                onChange={(event) => setEditorLabel(event.target.value)}
                placeholder="例如：查看运行配置"
                maxLength={80}
                spellCheck={false}
              />
            </Field>
            <Field label="命令" hint="多行；每行发送时依次执行，最多 4096 个字符。">
              <Textarea
                value={editorCommand}
                onChange={(event) => setEditorCommand(event.target.value)}
                placeholder="例如：show running security-policy"
                rows={3}
                maxLength={4096}
                spellCheck={false}
                className="mono-area"
              />
            </Field>
          </div>
          <div className="ssh-settings-editor-actions">
            <Button
              variant="primary"
              icon={<Save size={16} />}
              loading={saving}
              onClick={() => void save()}
            >
              保存命令
            </Button>
            <Button variant="ghost" icon={<X size={16} />} onClick={cancelEdit}>
              取消
            </Button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="ssh-settings-empty">
          <Loader2 size={16} className="spin" /> 正在读取常用命令...
        </div>
      ) : filtered.length === 0 ? (
        <div className="ssh-settings-empty">
          {commands.length === 0 ? <Terminal size={24} /> : <Search size={24} />}
          <strong>{commands.length === 0 ? '还没有常用命令' : '没有匹配的命令'}</strong>
          <span>
            {commands.length === 0
              ? "可在 SSH 终端顶部“常用命令”中直接发送。"
              : '请尝试更换搜索关键词。'}
          </span>
        </div>
      ) : (
        <div className="ssh-settings-list">
          {filtered.map((item) => (
            <article className="ssh-settings-command" key={item.id}>
              <div className="ssh-settings-command-text">
                <strong title={item.label}>{item.label}</strong>
                <code title={item.command}>{item.command}</code>
              </div>
              <div className="ssh-settings-command-actions">
                <IconButton label="编辑命令" onClick={() => startEdit(item)}>
                  <Pencil size={15} />
                </IconButton>
                <IconButton label="删除命令" tone="danger" onClick={() => void remove(item)}>
                  <Trash2 size={15} />
                </IconButton>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="ssh-settings-note">
        <CheckCircle2 size={14} />
        <span>
          命令明文保存，请勿包含敏感信息；SSH 密码单独加密。</span>
      </div>
    </section>
  )
}
