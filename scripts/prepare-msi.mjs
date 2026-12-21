import fs from 'node:fs'
import path from 'node:path'

/**
 * Electron-builder's MSI template is English-only and hard-codes a few phrases.
 * Localize it before packaging: the WiX UI extension already ships zh-cn
 * resources (selected with `additionalLightArgs: ["-cultures:zh-cn"]`), while
 * these template strings need to be replaced directly.
 */
const templatePath = path.resolve(
  'node_modules/app-builder-lib/templates/msi/template.xml'
)
if (!fs.existsSync(templatePath)) {
  throw new Error(`MSI template not found: ${templatePath}`)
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
replaceOnce(
  'Value="Run ${productName}"',
  'Value="运行 ${productName}"',
  'finish-page run checkbox'
)

if (changed) {
  fs.writeFileSync(templatePath, template, 'utf8')
}
console.log('MSI template is ready (Simplified Chinese, assisted install with directory selection).')
