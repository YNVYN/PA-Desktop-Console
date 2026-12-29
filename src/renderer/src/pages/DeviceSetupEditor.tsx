import type { JSX } from 'react'
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { SchemaNode, XmlElement } from '../lib/configSchema'
import {
  arrayKind,
  attrOf,
  attrString,
  cloneElement,
  constraintHintText,
  emptyElement,
  entryNameAttr,
  entrySupportsName,
  getArrayEntrySchema,
  getArrayMemberSchema,
  getChoiceBranches,
  isArraySchema,
  isAttributeField,
  isChoiceSchema,
  isLeafSchema,
  isRequiredNode,
  isSensitiveLeaf,
  isSequenceSchema,
  isUnionSchema,
  localizeSchemaText,
  localizedFieldHelpText,
  localizedFieldLabel,
  resolveSchemaPath,
  schemaChildList,
  stripSensitiveValues
} from '../lib/configSchema'
import { messageOf } from '../lib/api'
import { useApp } from '../lib/app-context'
import {
  Button,
  Checkbox,
  Drawer,
  Field,
  IconButton,
  Notice,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import type { SetupCardData, SetupSaveResult, SetupScope } from './DeviceSetupData'
import { fetchScopeRootForSave, loadSetupSchemaRoot, saveScope } from './DeviceSetupData'
import type { SetupFieldPath, SetupFieldSegment } from './DeviceSetupXml'
import {
  applyChoiceSelectionAt,
  ensureAtPath,
  enumLabel,
  enumOptions,
  findAtPath,
  maxLengthOf,
  pathKey,
  removeAtPath,
  setupFieldId,
  updateLeafAtPath,
  xmlChild,
  xmlEqual
} from './DeviceSetupXml'
import { DeviceCertificatePanel } from './DeviceSetupPanels'

export interface SetupScopeEditorHandle {
  save: () => Promise<SetupSaveResult>
  getDirty: () => boolean
}

interface SetupScopeEditorProps {
  scope: SetupScope
  isEnglish: boolean
  disabled?: boolean
  onDirtyChange?: (dirty: boolean) => void
}

/* -------------------------------------------------------------------------- */
/* Native scope editor                                                        */
/* -------------------------------------------------------------------------- */

export const SetupScopeEditor = forwardRef<SetupScopeEditorHandle, SetupScopeEditorProps>(
  function SetupScopeEditor(
    { scope, isEnglish, disabled = false, onDirtyChange },
    ref
  ): JSX.Element {
    const { offline } = useApp()
    const locked = offline || disabled
    const idBase = useId().replace(/[^A-Za-z0-9_-]/g, '') || 'setup-editor'
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState('')
    const [loadVersion, setLoadVersion] = useState(0)
    const [revision, setRevision] = useState(0)
    const [rootSchema, setRootSchema] = useState<SchemaNode | null>(null)
    const [entryNames, setEntryNames] = useState<Record<string, string>>({})

    const draftRef = useRef<XmlElement | null>(null)
    const baselineRef = useRef<XmlElement | null>(null)
    const stepsKey = useMemo(() => JSON.stringify(scope.steps), [scope.steps])

    useEffect(() => {
      let cancelled = false
      setLoading(true)
      setLoadError('')
      if (offline) {
        draftRef.current = null
        baselineRef.current = null
        setRootSchema(null)
        setEntryNames({})
        setLoading(false)
        return () => {
          cancelled = true
        }
      }
      void (async () => {
        try {
          const library = await loadSetupSchemaRoot()
          const node = resolveSchemaPath(library, scope.steps)
          if (!node) {
            throw new Error(
              isEnglish
                ? 'This Setup scope is not available in the local schema.'
                : '本地 schema 中没有此 Setup 作用域。'
            )
          }
          const tree = await fetchScopeRootForSave(scope)
          if (cancelled) return
          stripSensitiveValues(tree, node)
          draftRef.current = tree
          baselineRef.current = cloneElement(tree)
          setRootSchema(node)
          setEntryNames({})
          setRevision((value) => value + 1)
        } catch (error) {
          if (cancelled) return
          draftRef.current = null
          baselineRef.current = null
          setRootSchema(null)
          setLoadError(messageOf(error))
          setLoading(false)
        } finally {
          if (!cancelled) setLoading(false)
        }
      })()
      return () => {
        cancelled = true
      }
      // scope identity is captured by schema and stepsKey; reload on retry/offline change.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scope.schema, stepsKey, loadVersion, offline])

    const draft = draftRef.current
    const baseline = baselineRef.current
    const dirty = Boolean(draft && baseline && !xmlEqual(baseline, draft))

    useEffect(() => {
      onDirtyChange?.(dirty)
    }, [dirty, onDirtyChange])

    const mutate = useCallback(
      (mutator: (root: XmlElement) => void): void => {
        if (locked) return
        const root = draftRef.current
        if (!root) return
        mutator(root)
        // The draft is held in a ref; bump a state value so React re-renders.
        setRevision((value) => value + 1)
      },
      [locked]
    )

    const updateLeaf = useCallback(
      (path: SetupFieldPath, value: string, sensitive: boolean): void => {
        mutate((root) => {
          updateLeafAtPath(root, baselineRef.current, path, value, sensitive)
        })
      },
      [mutate]
    )

    const updateEntryName = useCallback((key: string, value: string): void => {
      setEntryNames((previous) => ({ ...previous, [key]: value }))
    }, [])

    const save = useCallback(async (): Promise<SetupSaveResult> => {
      const schema = rootSchema
      const baselineTree = baselineRef.current
      const draftTree = draftRef.current
      if (!schema || !baselineTree || !draftTree) {
        return {
          status: 'error',
          message: isEnglish ? 'The Setup form is not loaded yet.' : 'Setup 表单尚未加载完成。'
        }
      }
      if (offline) {
        return {
          status: 'error',
          message: isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。'
        }
      }
      if (xmlEqual(baselineTree, draftTree)) return { status: 'clean' }
      try {
        const result = await saveScope(scope, schema, baselineTree, draftTree)
        if (result.status === 'saved') {
          // The saved draft is the new baseline for subsequent edits in this dialog.
          baselineRef.current = cloneElement(draftTree)
          setRevision((value) => value + 1)
        }
        return result
      } catch (error) {
        return { status: 'error', message: messageOf(error) }
      }
    }, [isEnglish, offline, rootSchema, scope])

    const getDirty = useCallback((): boolean => {
      const baselineTree = baselineRef.current
      const draftTree = draftRef.current
      return Boolean(baselineTree && draftTree && !xmlEqual(baselineTree, draftTree))
    }, [])

    useImperativeHandle(ref, () => ({ save, getDirty }), [save, getDirty])

    function renderLeafField(
      key: string,
      node: SchemaNode,
      xml: XmlElement | null,
      path: SetupFieldPath
    ): JSX.Element {
      const attr = attrOf(node)
      const label = localizedFieldLabel(node, key)
      const help = [localizedFieldHelpText(node), constraintHintText(attr)]
        .filter(Boolean)
        .join(' · ') || undefined
      const sensitive = isSensitiveLeaf(key, attr)
      const required = isRequiredNode(node)
      const type = attrString(attr, 'type') ?? ''
      const value = xml?.text ?? ''
      const defaultText = attrString(attr, 'default')
      const id = setupFieldId(idBase, path, 'field')
      const maxLength = maxLengthOf(attr)
      const placeholder =
        defaultText !== undefined
          ? (isEnglish ? `Default: ${defaultText}` : `默认：${defaultText}`)
          : undefined
      const hint = [
        help,
        sensitive
          ? (isEnglish
              ? 'Sensitive values are never echoed. Leave blank to keep the existing value.'
              : '敏感值不回显，留空保持不变。')
          : ''
      ]
        .filter(Boolean)
        .join(' · ') || undefined
      const update = (next: string): void => updateLeaf(path, next, sensitive)

      let control: JSX.Element
      const options = type === 'enum' ? enumOptions(attr) : []
      if (sensitive) {
        control = (
          <TextInput
            id={id}
            type="password"
            value={value}
            maxLength={maxLength}
            autoComplete="new-password"
            spellCheck={false}
            disabled={locked}
            placeholder={isEnglish ? 'Hidden; leave blank to keep' : '敏感值已隐藏，留空保持不变'}
            aria-label={label}
            onChange={(event) => update(event.target.value)}
          />
        )
      } else if (type === 'bool') {
        const checked =
          value !== ''
            ? ['yes', 'true', '1'].includes(value.toLowerCase())
            : defaultText === 'yes'
        control = (
          <Checkbox
            id={id}
            checked={checked}
            disabled={locked}
            aria-label={label}
            onChange={(event) => update(event.target.checked ? 'yes' : 'no')}
          />
        )
      } else if (type === 'enum' && options.length > 0) {
        const hasCurrent = value === '' || options.some((option) => option.value === value)
        const unsetLabel =
          defaultText !== undefined
            ? (isEnglish
                ? `Unset (default ${enumLabel(attr, defaultText)})`
                : `未设置（默认 ${enumLabel(attr, defaultText)}）`)
            : (isEnglish ? 'Unset' : '未设置')
        control = (
          <SelectInput
            id={id}
            value={value}
            disabled={locked}
            aria-label={label}
            onChange={(event) => update(event.target.value)}
          >
            <option value="">{unsetLabel}</option>
            {options.map((option) => (
              <option key={option.value} value={option.value} title={option.help ?? option.value}>
                {option.help ? localizeSchemaText(option.help) : option.value}
              </option>
            ))}
            {!hasCurrent ? <option value={value}>{value}</option> : null}
          </SelectInput>
        )
      } else if (type === 'rangedint' || type === 'float') {
        control = (
          <TextInput
            id={id}
            type="number"
            value={value}
            min={attrString(attr, 'min')}
            max={attrString(attr, 'max')}
            step={type === 'float' ? 'any' : 1}
            inputMode={type === 'rangedint' ? 'numeric' : 'decimal'}
            placeholder={placeholder}
            disabled={locked}
            aria-label={label}
            onChange={(event) => update(event.target.value)}
          />
        )
      } else {
        control = (
          <TextInput
            id={id}
            type="text"
            value={value}
            maxLength={maxLength}
            placeholder={placeholder}
            spellCheck={false}
            autoComplete="off"
            disabled={locked}
            aria-label={label}
            onChange={(event) => update(event.target.value)}
          />
        )
      }

      return (
        <Field
          key={`leaf-${pathKey(path)}`}
          label={label}
          hint={hint}
          required={required}
          htmlFor={id}
          className={`ds-edit-field${sensitive ? ' is-sensitive' : ''}`}
        >
          {control}
        </Field>
      )
    }

    function renderBranchContent(
      branch: { key: string; node: SchemaNode },
      parentXml: XmlElement | null,
      parentPath: SetupFieldPath,
      depth: number
    ): JSX.Element | null {
      const branchXml = xmlChild(parentXml, branch.key)
      const branchPath: SetupFieldPath = [...parentPath, { tag: branch.key }]
      if (isLeafSchema(branch.node)) {
        return renderLeafField(branch.key, branch.node, branchXml, branchPath)
      }
      if (isArraySchema(branch.node)) {
        return renderArrayField(branch.key, branch.node, branchXml, branchPath, depth + 1)
      }
      if (isUnionSchema(branch.node)) {
        return renderUnionField(branch.key, branch.node, branchXml, branchPath, depth + 1)
      }
      if (isChoiceSchema(branch.node)) {
        return renderChoice(branch.node, parentXml, parentPath, depth + 1, getChoiceBranches(branch.node))
      }
      const children = renderChildren(branch.node, branchXml, branchPath, depth + 1)
      if (children.length === 0) return null
      return <div className="ds-edit-branch">{children}</div>
    }

    function renderChoice(
      choiceNode: SchemaNode,
      parentXml: XmlElement | null,
      parentPath: SetupFieldPath,
      depth: number,
      branches: Array<{ key: string; node: SchemaNode }>
    ): JSX.Element | null {
      if (branches.length === 0) return null
      const attr = attrOf(choiceNode)
      const rawLabel = localizedFieldLabel(choiceNode, 'choice')
      const label =
        rawLabel === 'choice'
          ? attrString(attr, 'name') ?? (isEnglish ? 'Selection' : '选择分支')
          : rawLabel
      const help = localizedFieldHelpText(choiceNode)
      const existing = branches.find((branch) => xmlChild(parentXml, branch.key))
      const defaultKey = attrString(attr, 'default')
      const defaultBranch = defaultKey
        ? branches.find((branch) => branch.key === defaultKey)
        : undefined
      const selectedKey = existing?.key ?? defaultBranch?.key ?? ''
      const effective = existing ?? defaultBranch
      const id = setupFieldId(idBase, parentPath, 'choice')
      const change = (nextKey: string): void => {
        mutate((root) => {
          applyChoiceSelectionAt(root, parentPath, branches.map((branch) => branch.key), nextKey === '' ? null : nextKey)
        })
      }
      return (
        <div className="ds-edit-choice" key={`choice-${pathKey(parentPath)}`}>
          <Field label={label} hint={help} htmlFor={id}>
            <SelectInput
              id={id}
              value={selectedKey}
              disabled={locked}
              aria-label={label}
              onChange={(event) => change(event.target.value)}
            >
              {!defaultBranch ? <option value="">{isEnglish ? 'Unset' : '未设置'}</option> : null}
              {branches.map((branch) => (
                <option key={branch.key} value={branch.key}>
                  {localizedFieldLabel(branch.node, branch.key)}
                </option>
              ))}
            </SelectInput>
          </Field>
          {effective ? renderBranchContent(effective, parentXml, parentPath, depth) : null}
        </div>
      )
    }

    function renderUnionField(
      key: string,
      node: SchemaNode,
      xml: XmlElement | null,
      path: SetupFieldPath,
      depth: number
    ): JSX.Element | null {
      const branches = getChoiceBranches(node)
      if (branches.length === 0) return null
      const attr = attrOf(node)
      const label = localizedFieldLabel(node, key)
      const help = localizedFieldHelpText(node)
      const required = isRequiredNode(node)
      const existing = branches.find((branch) => xmlChild(xml, branch.key))
      const defaultKey = attrString(attr, 'default')
      const defaultBranch = defaultKey
        ? branches.find((branch) => branch.key === defaultKey)
        : undefined
      const selectedKey = existing?.key ?? defaultBranch?.key ?? ''
      const effective = existing ?? defaultBranch
      const id = setupFieldId(idBase, path, 'union')
      const change = (nextKey: string): void => {
        mutate((root) => {
          applyChoiceSelectionAt(root, path, branches.map((branch) => branch.key), nextKey === '' ? null : nextKey)
        })
      }
      return (
        <fieldset className="ds-edit-group ds-edit-union" key={`union-${pathKey(path)}`}>
          <legend>
            {label}
            {required ? <span className="required-mark">*</span> : null}
          </legend>
          {help ? <p className="ds-edit-group-help">{help}</p> : null}
          <Field label={isEnglish ? 'Type' : '类型'} htmlFor={id}>
            <SelectInput
              id={id}
              value={selectedKey}
              disabled={locked}
              aria-label={label}
              onChange={(event) => change(event.target.value)}
            >
              {!defaultBranch ? <option value="">{isEnglish ? 'Unset' : '未设置'}</option> : null}
              {branches.map((branch) => (
                <option key={branch.key} value={branch.key}>
                  {localizedFieldLabel(branch.node, branch.key)}
                </option>
              ))}
            </SelectInput>
          </Field>
          {effective ? renderBranchContent(effective, xml, path, depth) : null}
        </fieldset>
      )
    }

    function renderSequenceField(
      key: string,
      node: SchemaNode,
      xml: XmlElement | null,
      path: SetupFieldPath,
      depth: number
    ): JSX.Element | null {
      const children = renderChildren(node, xml, path, depth + 1)
      if (children.length === 0) return null
      const label = localizedFieldLabel(node, key)
      const help = localizedFieldHelpText(node)
      const required = isRequiredNode(node)
      return (
        <fieldset className="ds-edit-group" key={`sequence-${pathKey(path)}`}>
          <legend>
            {label}
            {required ? <span className="required-mark">*</span> : null}
          </legend>
          {help ? <p className="ds-edit-group-help">{help}</p> : null}
          {children}
        </fieldset>
      )
    }

    function renderArrayField(
      key: string,
      node: SchemaNode,
      xml: XmlElement | null,
      path: SetupFieldPath,
      depth: number
    ): JSX.Element | null {
      const kind = arrayKind(node)
      const entrySchema = kind === 'entry' ? getArrayEntrySchema(node) : null
      const memberSchema = kind === 'member' ? getArrayMemberSchema(node) : null
      const label = localizedFieldLabel(node, key)
      const help = localizedFieldHelpText(node)
      const required = isRequiredNode(node)
      const namedEntries = entrySchema ? entrySupportsName(entrySchema) : false
      const entryTag = kind === 'member' ? 'member' : 'entry'
      const entries = (xml?.children ?? []).filter((child) => child.tag === entryTag)
      const arrayKey = pathKey(path)
      const newValue = entryNames[arrayKey] ?? ''
      const trimmed = newValue.trim()
      const nameAttr = entrySchema ? entryNameAttr(entrySchema) : undefined
      const nameHelp = nameAttr ? attrString(nameAttr, 'help-string') : undefined
      const nameMaxLength = nameAttr ? maxLengthOf(nameAttr) : undefined
      const namePlaceholder = nameHelp
        ? localizeSchemaText(nameHelp)
        : (isEnglish ? 'Name' : '名称')
      const duplicate =
        namedEntries && entries.some((entry) => (entry.attributes.name ?? '') === trimmed)
      const requiresTypedValue = namedEntries || kind === 'member'
      const addDisabled = locked || (requiresTypedValue && (trimmed === '' || duplicate))
      const addLabel = isEnglish ? 'Add' : '添加'
      const deleteLabel = isEnglish ? 'Remove' : '移除'
      const noEntriesLabel = isEnglish ? 'No entries.' : '暂无条目。'

      if (kind === 'none') {
        return (
          <fieldset className="ds-edit-group" key={`array-${arrayKey}`}>
            <legend>{label}</legend>
            {help ? <p className="ds-edit-group-help">{help}</p> : null}
            <div className="ds-edit-array-empty">
              {isEnglish
                ? 'This list has no editable entry structure in the schema.'
                : '该列表在 schema 中没有可编辑的条目结构。'}
            </div>
          </fieldset>
        )
      }

      const addValue = (): void => {
        if (addDisabled) return
        mutate((root) => {
          const arrayElement = ensureAtPath(root, path)
          if (kind === 'entry') {
            if (namedEntries) {
              arrayElement.children.push(emptyElement('entry', { name: trimmed }))
            } else {
              arrayElement.children.push(emptyElement('entry'))
            }
          } else {
            arrayElement.children.push({ ...emptyElement('member'), text: trimmed })
          }
        })
        if (requiresTypedValue) updateEntryName(arrayKey, '')
      }

      return (
        <fieldset className="ds-edit-array" key={`array-${arrayKey}`}>
          <legend>
            {label}
            {required ? <span className="required-mark">*</span> : null}
          </legend>
          {help ? <p className="ds-edit-group-help">{help}</p> : null}
          {entries.length === 0 ? (
            <div className="ds-edit-array-empty">{noEntriesLabel}</div>
          ) : (
            <div className="ds-edit-array-list">
              {entries.map((entry, index) => {
                const hasName = entry.attributes.name !== undefined
                const segment: SetupFieldSegment =
                  kind === 'entry'
                    ? hasName
                      ? { tag: 'entry', name: entry.attributes.name }
                      : { tag: 'entry', index }
                    : { tag: 'member', index }
                const entryPath: SetupFieldPath = [...path, segment]
                const entryKey = pathKey(entryPath)
                const entryLabel = hasName
                  ? entry.attributes.name ?? ''
                  : kind === 'member'
                    ? (isEnglish ? `Member ${index + 1}` : `成员 ${index + 1}`)
                    : (isEnglish ? `Entry ${index + 1}` : `条目 ${index + 1}`)
                return (
                  <div className="ds-edit-array-entry" key={entryKey}>
                    <div className="ds-edit-array-head">
                      <span className="ds-edit-array-name" title={entryLabel}>
                        {entryLabel}
                      </span>
                      <IconButton
                        label={`${deleteLabel} ${entryLabel}`}
                        tone="danger"
                        disabled={locked}
                        onClick={() =>
                          mutate((root) => {
                            removeAtPath(root, entryPath)
                          })
                        }
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </IconButton>
                    </div>
                    {kind === 'entry' && entrySchema ? (
                      <div className="ds-edit-array-body">
                        {renderChildren(entrySchema, entry, entryPath, depth + 1)}
                      </div>
                    ) : null}
                    {kind === 'member' ? (
                      <div className="ds-edit-array-body">
                        <TextInput
                          type="text"
                          value={entry.text}
                          spellCheck={false}
                          autoComplete="off"
                          disabled={locked}
                          aria-label={
                            memberSchema
                              ? localizedFieldLabel(memberSchema, 'member')
                              : entryLabel
                          }
                          onChange={(event) => {
                            const next = event.target.value
                            mutate((root) => {
                              ensureAtPath(root, entryPath).text = next
                            })
                          }}
                          onBlur={() => {
                            if (locked) return
                            mutate((root) => {
                              const member = findAtPath(root, entryPath)
                              if (member && member.text === '') removeAtPath(root, entryPath)
                            })
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
          <div className="ds-edit-array-add">
            {requiresTypedValue ? (
              <TextInput
                type="text"
                value={newValue}
                placeholder={kind === 'member' ? (isEnglish ? 'New value' : '新值') : namePlaceholder}
                maxLength={nameMaxLength}
                spellCheck={false}
                autoComplete="off"
                disabled={locked}
                aria-label={
                  kind === 'member'
                    ? (isEnglish ? 'New member' : '新成员')
                    : namePlaceholder
                }
                onChange={(event) => updateEntryName(arrayKey, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  addValue()
                }}
              />
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              icon={<Plus size={14} aria-hidden="true" />}
              disabled={addDisabled}
              onClick={addValue}
            >
              {addLabel}
            </Button>
          </div>
          {duplicate ? (
            <Notice tone="warning">{isEnglish ? 'That name is already used.' : '该名称已存在。'}</Notice>
          ) : null}
        </fieldset>
      )
    }

    function renderChildren(
      container: SchemaNode,
      containerXml: XmlElement | null,
      containerPath: SetupFieldPath,
      depth: number,
      rootFilter?: { include: Set<string> | null; exclude: Set<string> }
    ): JSX.Element[] {
      const out: JSX.Element[] = []
      for (const { key, node } of schemaChildList(container)) {
        if (key.startsWith('@') || isAttributeField(key)) continue
        // Match the read-only card summaries: settings-level "disabled" flags
        // stay editable; entry-level flags are managed by the entry list.
        if (!rootFilter && key === 'disabled' && isLeafSchema(node) && attrString(attrOf(node), 'type') === 'bool') {
          continue
        }
        if (isChoiceSchema(node)) {
          let branches = getChoiceBranches(node)
          if (rootFilter) {
            branches = branches.filter((branch) =>
              rootFilter.include
                ? rootFilter.include.has(branch.key)
                : !rootFilter.exclude.has(branch.key)
            )
          }
          const rendered = renderChoice(node, containerXml, containerPath, depth, branches)
          if (rendered) out.push(rendered)
          continue
        }
        if (rootFilter) {
          if (rootFilter.include && !rootFilter.include.has(key)) continue
          if (!rootFilter.include && rootFilter.exclude.has(key)) continue
        }
        const childXml = xmlChild(containerXml, key)
        const childPath: SetupFieldPath = [...containerPath, { tag: key }]
        const rendered = renderNode(key, node, childXml, childPath, depth)
        if (rendered) out.push(rendered)
      }
      return out
    }

    function renderNode(
      key: string,
      node: SchemaNode,
      xml: XmlElement | null,
      path: SetupFieldPath,
      depth: number
    ): JSX.Element | null {
      if (isLeafSchema(node)) return renderLeafField(key, node, xml, path)
      if (isArraySchema(node)) return renderArrayField(key, node, xml, path, depth)
      if (isUnionSchema(node)) return renderUnionField(key, node, xml, path, depth)
      if (isSequenceSchema(node)) return renderSequenceField(key, node, xml, path, depth)
      if (isChoiceSchema(node)) {
        return renderChoice(node, xml, path, depth, getChoiceBranches(node))
      }
      return null
    }

    function renderScopeFields(): JSX.Element | null {
      const schema = rootSchema
      const tree = draftRef.current
      if (!schema || !tree) return null
      const rootKey = scope.steps[scope.steps.length - 1]?.key ?? 'entry'
      if (isArraySchema(schema)) {
        return renderArrayField(rootKey, schema, tree, [], 0)
      }
      if (isLeafSchema(schema)) {
        return renderLeafField(rootKey, schema, tree, [])
      }
      if (isUnionSchema(schema)) {
        return renderUnionField(rootKey, schema, tree, [], 0)
      }
      if (isChoiceSchema(schema)) {
        return renderChoice(schema, tree, [], 0, getChoiceBranches(schema))
      }
      const include = scope.includeRootChildren
        ? new Set(scope.includeRootChildren)
        : null
      const exclude = new Set(scope.excludeRootChildren ?? [])
      const children = renderChildren(schema, tree, [], 0, { include, exclude })
      if (children.length === 0) {
        return (
          <div className="ds-edit-empty">
            {isEnglish ? 'No editable fields are mapped for this scope.' : '此作用域没有映射的可编辑字段。'}
          </div>
        )
      }
      return <div className="ds-edit-fields">{children}</div>
    }

    if (loading) {
      return (
        <div className="ds-editor-state" role="status">
          <SkeletonRows rows={8} />
        </div>
      )
    }
    if (loadError) {
      return (
        <Notice tone="danger">
          <div className="ds-editor-error">
            <span>
              {isEnglish ? 'Failed to load: ' : '加载失败：'}
              {loadError}
            </span>
            <Button variant="secondary" size="sm" onClick={() => setLoadVersion((value) => value + 1)}>
              {isEnglish ? 'Retry' : '重试'}
            </Button>
          </div>
        </Notice>
      )
    }

    return (
      <div className="ds-editor" data-setup-scope={scope.schema} data-revision={revision}>
        {renderScopeFields()}
      </div>
    )
  }
)

/* -------------------------------------------------------------------------- */
/* Native card edit drawer                                                    */
/* -------------------------------------------------------------------------- */

export function SetupEditDrawer({
  card,
  isEnglish,
  onClose
}: {
  card: SetupCardData
  isEnglish: boolean
  onClose: () => void
}): JSX.Element {
  const { offline, confirm, notify } = useApp()
  const [dirtyByScope, setDirtyByScope] = useState<Record<number, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const editors = useRef<Array<SetupScopeEditorHandle | null>>([])

  const dirtyCallbacks = useMemo(
    () =>
      card.scopes.map((_, index) => (value: boolean) => {
        setDirtyByScope((previous) =>
          previous[index] === value ? previous : { ...previous, [index]: value }
        )
      }),
    [card.scopes]
  )

  const dirtyIndexes = card.scopes
    .map((_, index) => index)
    .filter((index) => Boolean(editors.current[index]) && dirtyByScope[index])
  const anyDirty = dirtyIndexes.length > 0

  const handleSave = async (): Promise<void> => {
    if (saving) return
    if (offline) {
      notify(isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。', 'error')
      return
    }
    if (!anyDirty) {
      notify(isEnglish ? 'No changes to save.' : '没有需要保存的修改。', 'info')
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Save to candidate configuration' : '保存到候选配置',
      message: isEnglish
        ? `Save changes to “${card.label}”?`
        : `确定保存“${card.label}”的修改吗？`,
      details: isEnglish
        ? [
            'Only the candidate configuration is written; it is not committed automatically.',
            'Unshown fields, unknown fields and untouched sensitive values are preserved.'
          ]
        : [
            '仅写入候选配置，不会自动提交。',
            '未显示字段、未知字段以及未编辑的敏感字段会保留。'
          ],
      confirmLabel: isEnglish ? 'Save' : '保存',
      danger: false
    })
    if (!ok) return
    setSaving(true)
    setSaveError('')
    const errors: string[] = []
    let saved = 0
    for (const index of dirtyIndexes) {
      const editor = editors.current[index]
      if (!editor) continue
      const result = await editor.save()
      if (result.status === 'saved') saved += 1
      else if (result.status === 'error') {
        errors.push(result.message ?? (isEnglish ? 'Save failed.' : '保存失败。'))
      }
    }
    setSaving(false)
    if (errors.length > 0) {
      const message = errors.join('；')
      setSaveError(message)
      notify((isEnglish ? 'Save failed: ' : '保存失败：') + message, 'error')
      return
    }
    if (saved > 0) {
      notify(
        isEnglish
          ? 'Changes written to the candidate configuration (not committed).'
          : '已写入候选配置（尚未提交）。',
        'success'
      )
      onClose()
      return
    }
    notify(isEnglish ? 'No changes to save.' : '没有需要保存的修改。', 'info')
  }

  const handleClose = async (): Promise<void> => {
    if (saving) return
    if (anyDirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'The changes in this dialog have not been saved and will be lost.'
          : '当前对话框中的修改尚未保存，关闭后将丢失。',
        confirmLabel: isEnglish ? 'Discard and close' : '放弃并关闭',
        danger: true
      })
      if (!ok) return
    }
    onClose()
  }

  const statusText = saving
    ? (isEnglish ? 'Saving…' : '正在保存…')
    : anyDirty
      ? (isEnglish ? 'Unsaved changes' : '有未保存的修改')
      : ''

  return (
    <Drawer
      open
      title={card.label}
      onClose={() => void handleClose()}
      width={960}
      footer={(
        <div className="ds-edit-footer">
          <span className="ds-edit-footer-status">{statusText}</span>
          <Button
            variant="primary"
            disabled={!anyDirty || saving || offline}
            onClick={() => void handleSave()}
          >
            {isEnglish ? 'Save' : '保存'}
          </Button>
          <Button variant="secondary" disabled={saving} onClick={() => void handleClose()}>
            {isEnglish ? 'Close' : '关闭'}
          </Button>
        </div>
      )}
    >
      <div className="ds-edit-body">
        {offline ? (
          <Notice tone="warning">
            {isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。'}
          </Notice>
        ) : null}
        {saveError ? <Notice tone="danger">{saveError}</Notice> : null}
        <Notice tone="info">
          {isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '修改将写入候选配置，提交后生效。'}
        </Notice>
        {card.scopes.length === 0 ? (
          <div className="ds-edit-empty">
            {card.note ??
              (isEnglish
                ? 'No editable fields are mapped for this card.'
                : '此卡片没有映射的可编辑字段。')}
          </div>
        ) : (
          card.scopes.map((scope, index) => {
            const scopeLabel = scope.displayLabel || scope.label || card.label
            // Sections that share the card title stay as one continuous form.
            const showTitle = scopeLabel !== card.label
            return (
              <section className="ds-edit-scope" key={`${scope.schema}:${index}`}>
                {showTitle ? <h4 className="ds-edit-scope-title">{scopeLabel}</h4> : null}
                {scope.custom === 'device-certificate' ? (
                  <DeviceCertificatePanel />
                ) : (
                  <SetupScopeEditor
                    ref={(instance) => {
                      editors.current[index] = instance
                    }}
                    scope={scope}
                    isEnglish={isEnglish}
                    disabled={saving}
                    onDirtyChange={dirtyCallbacks[index]}
                  />
                )}
              </section>
            )
          })
        )}
      </div>
    </Drawer>
  )
}
