import type { JSX } from 'react'
import { Smartphone } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement } from '../lib/configSchema'
import { Field, Notice, TextInput } from '../components/ui'
import type {
  MiscFieldConfig,
  MiscProfileEditor,
  MiscProfileRow,
  ServerProfileColumn,
  ServerProfileExportData
} from './ServerProfilesShared'
import {
  MiscFieldEditor,
  ServerProfileListPage,
  applyMiscValues,
  defaultMiscValues,
  readMiscValues,
  validateMiscFieldLengths
} from './ServerProfilesShared'

const BASE = '/config/shared/server-profile/mfa-server-profile'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'server-profile' }, { key: 'mfa-server-profile' }]

const FIELDS: MiscFieldConfig[] = [
  {
    key: 'mfa-cert-profile',
    labelEn: 'Certificate Profile',
    labelZh: '证书配置文件',
    maxLength: 63
  },
  {
    key: 'mfa-vendor-type',
    labelEn: 'MFA Vendor',
    labelZh: 'MFA 供应商',
    maxLength: 63
  }
]

function readRow(entry: XmlElement): MiscProfileRow {
  const name = entry.attributes.name ?? ''
  const values = readMiscValues(entry, FIELDS)
  return {
    key: name,
    name,
    entry,
    searchText: [name, ...Object.values(values), 'shared', '共享'].join(' '),
    values
  }
}

function toEditor(row: MiscProfileRow): MiscProfileEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    values: readMiscValues(row.entry, FIELDS),
    entry: cloneElement(row.entry)
  }
}

function createEditor(): MiscProfileEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    values: defaultMiscValues(FIELDS),
    entry: null
  }
}

function applyMfaProfile(editor: MiscProfileEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  applyMiscValues(entry, FIELDS, editor.values)
  return entry
}

function validateMfa(editor: MiscProfileEditor, existingNames: string[], isEnglish: boolean): string {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Name is required.' : '名称为必填项。'
  if (name.length > 63) {
    return isEnglish ? 'Name must be at most 63 characters.' : '名称最多 63 个字符。'
  }
  if (editor.isNew && existingNames.some((item) => item === name)) {
    return isEnglish ? `An entry named “${name}” already exists.` : `已存在名为“${name}”的条目。`
  }
  return validateMiscFieldLengths(FIELDS, editor.values, isEnglish)
}

function exportMfaCsv(rows: MiscProfileRow[], isEnglish: boolean): ServerProfileExportData {
  return {
    headers: isEnglish
      ? ['Name', 'LOCATION', 'CERTIFICATE PROFILE', 'MFA VENDOR']
      : ['名称', '位置', '证书配置文件', 'MFA 供应商'],
    rows: rows.map((row) => [
      row.name,
      isEnglish ? 'Shared' : '共享',
      row.values['mfa-cert-profile'] || '—',
      row.values['mfa-vendor-type'] || '—'
    ])
  }
}

const COLUMNS: Array<ServerProfileColumn<MiscProfileRow>> = [
  {
    key: 'location',
    labelEn: 'Location',
    labelZh: '位置',
    width: '12%',
    render: (_row, isEnglish) => (isEnglish ? 'Shared' : '共享')
  },
  {
    key: 'certificateProfile',
    labelEn: 'Certificate Profile',
    labelZh: '证书配置文件',
    width: '30%',
    render: (row) => row.values['mfa-cert-profile'] || '—'
  },
  {
    key: 'mfaVendor',
    labelEn: 'MFA Vendor',
    labelZh: 'MFA 供应商',
    width: '32%',
    render: (row) => row.values['mfa-vendor-type'] || '—'
  }
]

export function MfaServerProfilesPage(): JSX.Element {
  return (
    <ServerProfileListPage<MiscProfileRow, MiscProfileEditor>
      eyebrowEn="Device > Server Profiles"
      eyebrowZh="设备 > 服务器配置文件"
      titleEn="Multi Factor Authentication Server Profiles"
      titleZh="多重身份验证服务器配置文件"
      descriptionEn="Configure multi-factor authentication server profiles with certificate profile and MFA vendor."
      descriptionZh="配置多重身份验证服务器配置文件，包括证书配置文件与 MFA 供应商。"
      baseXPath={BASE}
      steps={STEPS}
      nounEn="MFA server profile"
      nounZh="MFA 服务器配置文件"
      entityTitleEn="MFA Server Profile"
      entityTitleZh="MFA 服务器配置文件"
      emptyIcon={<Smartphone size={26} />}
      columns={COLUMNS}
      readRow={readRow}
      createEditor={createEditor}
      editEditor={toEditor}
      cloneMode="immediate"
      maxNameLength={63}
      validate={validateMfa}
      apply={applyMfaProfile}
      exportCsv={exportMfaCsv}
      csvFilename="mfa-server-profile.csv"
      searchPlaceholderEn="Search MFA server profiles..."
      searchPlaceholderZh="搜索 MFA 服务器配置文件..."
      emptyDescriptionEn="Add an MFA server profile with its certificate profile and vendor type."
      emptyDescriptionZh="添加包含证书配置文件与供应商类型的 MFA 服务器配置文件。"
      editorWidth={720}
      nameColumnWidth="24%"
      renderEditor={({ editor, update, isEnglish, disabled }) => (
        <div className="form-stack">
          <Notice tone="info">
            {isEnglish
              ? 'The MFA Server Settings name/value table is preserved but is not editable in this page yet.'
              : 'MFA 服务器设置的名称/值表格会原样保留，但当前页面暂不支持逐项编辑。'}
          </Notice>
          <Field
            label={isEnglish ? 'Name' : '名称'}
            required
            hint={isEnglish ? 'Up to 63 characters.' : '最多 63 个字符。'}
          >
            <TextInput
              value={editor.name}
              disabled={disabled || !editor.isNew}
              maxLength={63}
              spellCheck={false}
              autoComplete="off"
              autoFocus={editor.isNew}
              onChange={(event) => update({ name: event.target.value })}
            />
          </Field>
          <MiscFieldEditor
            fields={FIELDS}
            values={editor.values}
            isEnglish={isEnglish}
            disabled={disabled}
            onChange={(key, value) =>
              update({ values: { ...editor.values, [key]: value } })
            }
          />
        </div>
      )}
    />
  )
}
