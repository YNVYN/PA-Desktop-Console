import fs from 'node:fs'
import path from 'node:path'

/**
 * Electron-builder's MSI template ships an English WixUI_InstallDir wizard.
 * Replace it with a branded single-page Simplified Chinese install flow:
 * one screen for choosing the install directory, one completion screen, and
 * the standard progress/error/maintenance dialogs. Also localize the strings
 * that remain outside WixUI's localized resources.
 */
const templatePath = path.resolve(
  'node_modules/app-builder-lib/templates/msi/template.xml'
)
if (!fs.existsSync(templatePath)) {
  throw new Error(`MSI template not found: ${templatePath}`)
}
const modernUiPath = path.resolve('scripts/msi-modern-ui.xml')
if (!fs.existsSync(modernUiPath)) {
  throw new Error(`Modern MSI UI source not found: ${modernUiPath}`)
}
const wixPath = (file) => {
  const absolute = path.resolve(file)
  return process.platform === 'win32'
    ? absolute
    : `Z:${absolute.replace(/\//g, '\\')}`
}
let template = fs.readFileSync(templatePath, 'utf8')
let changed = false

function replaceOnce(from, to, label) {
  if (template.includes(to)) return
  if (!template.includes(from)) {
    throw new Error(`MSI template changed; expected ${label} (${from}) was not found`)
  }
  template = template.replace(from, to)
  changed = true
}

replaceOnce('Language="1033"', 'Language="2052"', 'en-US product language')
replaceOnce('Codepage="65001"', 'Codepage="936"', 'Simplified Chinese MSI codepage')
replaceOnce(
  'Message="Windows 7 and above is required"',
  'Message="需要 Windows 7 或更高版本"',
  'Windows version message'
)
replaceOnce(
  `DowngradeErrorMessage='A newer version of "[ProductName]" is already installed.'`,
  `DowngradeErrorMessage='已安装更高版本的 [ProductName]。'`,
  'downgrade warning'
)

if (!template.includes('PDCModernUI')) {
  const uiSource = fs.readFileSync(modernUiPath, 'utf8')
  const productMarker = '===PRODUCT==='
  const fragmentMarker = '===FRAGMENT==='
  const productStart = uiSource.indexOf(productMarker)
  const fragmentStart = uiSource.indexOf(fragmentMarker)
  if (productStart < 0 || fragmentStart < 0) {
    throw new Error('scripts/msi-modern-ui.xml is missing a section marker')
  }
  const productUi = uiSource.slice(productStart + productMarker.length, fragmentStart).trim()
  let fragmentUi = uiSource.slice(fragmentStart + fragmentMarker.length).trim()
  fragmentUi = fragmentUi
    .replace('__INSTALL_BACKDROP__', wixPath('build/msi/install-backdrop.bmp'))
    .replace('__EXIT_BACKDROP__', wixPath('build/msi/exit-backdrop.bmp'))
    .replace('__FOLDER_PICKER_DLL__', wixPath('build/msi/PdcFolderPicker.dll'))
    .replace(/__PRODUCT_NAME__/g, '${productName}')

  const blockStartMarker = '      {{ if (isRunAfterFinish) { }}\n        <Property Id="WIXUI_EXITDIALOGOPTIONALCHECKBOX"'
  const blockEndMarker = '    <Directory Id="TARGETDIR" Name="SourceDir">'
  const start = template.indexOf(blockStartMarker)
  const end = template.indexOf(blockEndMarker, start)
  if (start < 0 || end < 0) {
    throw new Error('MSI template changed; could not locate the assisted UI block')
  }
  template = template.slice(0, start) + productUi + '\n{{ } -}}\n\n' + template.slice(end)
  const closing = '</Wix>'
  const closingIndex = template.lastIndexOf(closing)
  if (closingIndex < 0) throw new Error('MSI template is missing the closing Wix tag')
  template = template.slice(0, closingIndex) + '\n' + fragmentUi + '\n' + template.slice(closingIndex)
  changed = true
}

if (changed) {
  fs.writeFileSync(templatePath, template, 'utf8')
}
console.log('MSI template is ready (modern single-page Simplified Chinese install flow).')
