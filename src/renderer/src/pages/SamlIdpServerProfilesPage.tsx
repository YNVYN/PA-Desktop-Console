import type { JSX } from 'react'
import { ShieldCheck } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement } from '../lib/configSchema'
import { Field, TextInput } from '../components/ui'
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

const BASE = '/config/shared/server-profile/saml-idp'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'server-profile' }, { key: 'saml-idp' }]

const FIELDS: MiscFieldConfig[] = [
  {
    key: 'admin-use-only',
    labelEn: 'Administrator Use Only',
    labelZh: '仅管理员使用',
    type: 'checkbox',
    defaultChecked: false
  },
  {
    key: 'entity-id',
    labelEn: 'Identity Provider ID',
    labelZh: '身份提供商 ID',
    maxLength: 1024
  },
  {
    key: 'certificate',
    labelEn: 'Identity Provider Certificate',
    labelZh: '身份提供商证书',
    maxLength: 255,
    helpEn: 'Select the certificate that IDP uses to sign SAML messages',
    helpZh: '选择 IdP 用于签名 SAML 消息的证书'
  },
  {
    key: 'sso-url',
    labelEn: 'Identity Provider SSO URL',
    labelZh: '身份提供商 SSO URL',
    maxLength: 1024
  },
  {
    key: 'slo-url',
    labelEn: 'Identity Provider SLO URL',
    labelZh: '身份提供商 SLO URL',
    maxLength: 1024
  },
  {
    key: 'sso-bindings',
    labelEn: 'SAML HTTP Binding for SSO Requests to IDP',
    labelZh: '发往 IdP 的 SSO 请求 SAML HTTP 绑定',
    type: 'select',
    options: ['post', 'redirect'],
    defaultValue: 'post'
  },
  {
    key: 'slo-bindings',
    labelEn: 'SAML HTTP Binding for SLO Requests to IDP',
    labelZh: '发往 IdP 的 SLO 请求 SAML HTTP 绑定',
    type: 'select',
    options: ['post', 'redirect'],
    defaultValue: 'post'
  },
  {
    key: 'validate-idp-certificate',
    labelEn: 'Validate Identity Provider Certificate',
    labelZh: '验证身份提供商证书',
    type: 'checkbox',
    defaultChecked: true
  },
  {
    key: 'want-auth-requests-signed',
    labelEn: 'Sign SAML Message to IDP',
    labelZh: '对发往 IdP 的 SAML 消息签名',
    type: 'checkbox',
    defaultChecked: true
  },
  {
    key: 'max-clock-skew',
    labelEn: 'Maximum Clock Skew (seconds)',
    labelZh: '最大时钟偏移（秒）',
    defaultValue: '60',
    maxLength: 10,
    placeholder: '60'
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

function applySamlProfile(editor: MiscProfileEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  applyMiscValues(entry, FIELDS, editor.values)
  return entry
}

function validateSaml(editor: MiscProfileEditor, existingNames: string[], isEnglish: boolean): string {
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

function exportSamlCsv(rows: MiscProfileRow[], isEnglish: boolean): ServerProfileExportData {
  return {
    headers: isEnglish
      ? ['Name', 'LOCATION', 'IDENTITY PROVIDER', 'SSO SERVICE URL']
      : ['名称', '位置', '身份提供商', 'SSO 服务 URL'],
    rows: rows.map((row) => [
      row.name,
      isEnglish ? 'Shared' : '共享',
      row.values['entity-id'] || '—',
      row.values['sso-url'] || '—'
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
    key: 'identityProvider',
    labelEn: 'Identity Provider',
    labelZh: '身份提供商',
    width: '38%',
    render: (row) => row.values['entity-id'] || '—'
  },
  {
    key: 'ssoServiceUrl',
    labelEn: 'SSO Service URL',
    labelZh: 'SSO 服务 URL',
    width: '34%',
    render: (row) => row.values['sso-url'] || '—'
  }
]

export function SamlIdpServerProfilesPage(): JSX.Element {
  return (
    <ServerProfileListPage<MiscProfileRow, MiscProfileEditor>
      eyebrowEn="Device > Server Profiles"
      eyebrowZh="设备 > 服务器配置文件"
      titleEn="SAML Identity Provider Server Profiles"
      titleZh="SAML 身份提供商服务器配置文件"
      descriptionEn="Configure SAML identity provider server profiles including IdP ID, certificate, SSO/SLO URLs and bindings."
      descriptionZh="配置 SAML 身份提供商服务器配置文件，包括 IdP ID、证书、SSO/SLO URL 与绑定方式。"
      baseXPath={BASE}
      steps={STEPS}
      nounEn="SAML identity provider server profile"
      nounZh="SAML 身份提供商服务器配置文件"
      entityTitleEn="SAML Identity Provider Server Profile"
      entityTitleZh="SAML 身份提供商服务器配置文件"
      emptyIcon={<ShieldCheck size={26} />}
      columns={COLUMNS}
      readRow={readRow}
      createEditor={createEditor}
      editEditor={toEditor}
      cloneMode="immediate"
      maxNameLength={63}
      validate={validateSaml}
      apply={applySamlProfile}
      exportCsv={exportSamlCsv}
      csvFilename="saml-identity-provider.csv"
      searchPlaceholderEn="Search SAML identity provider profiles..."
      searchPlaceholderZh="搜索 SAML 身份提供商配置文件..."
      emptyDescriptionEn="Add a SAML identity provider with its ID, certificate and SSO/SLO endpoints."
      emptyDescriptionZh="添加包含 ID、证书与 SSO/SLO 端点的 SAML 身份提供商。"
      editorWidth={800}
      nameColumnWidth="24%"
      renderEditor={({ editor, update, isEnglish, disabled }) => (
        <div className="form-stack">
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
