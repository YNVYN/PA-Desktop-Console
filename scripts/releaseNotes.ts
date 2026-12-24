export interface ReleaseNotesInput {
  version: string
  nsisName: string
  nsisSha: string
  blockmapName: string
  portableZip: string
  portableZipSha: string
  msiName: string
  msiSha: string
}

const REPO_URL = 'https://github.com/YNVYN/PA-Desktop-Console'

export function buildMainReleaseNotes(input: ReleaseNotesInput): string {
  const manualTag = `manual-v${input.version}`
  return [
    `PA Desktop Console ${input.version} 由 GitHub Actions 在 windows-latest 上构建并自动发布。`,
    '',
    '## 升级提示',
    '- 0.0.6 / 0.0.7 的内置更新器无法可靠启动 MSI 安装程序；请手动安装本版本一次。',
    '- 从 0.0.8 起，自动更新版使用 NSIS + electron-updater；MSI 作为手动安装包单独发布。',
    '- 安装 NSIS 版后，后续更新由 electron-updater 处理，并沿用当前安装目录。',
    '',
    '## Windows 下载',
    `- **自动更新版（NSIS）**：${input.nsisName}`,
    `- **手动安装版（MSI）**：[${manualTag}](${REPO_URL}/releases/tag/${manualTag})（单独的 pre-release；不在本 Release 资产中）`,
    `- **免安装版**：${input.portableZip}（手动更新）`,
    `- 每个产物提供同名 .sha256；NSIS 另含 ${input.blockmapName} 与 latest.yml。`,
    '',
    '## SHA-256',
    `- ${input.nsisName}：${input.nsisSha}`,
    `- ${input.msiName}：${input.msiSha}`,
    `- ${input.portableZip}：${input.portableZipSha}`,
    '',
    '## 说明',
    '- 自动更新：NSIS 安装版使用 electron-updater，支持应用内检查、下载、校验、安装并重启。',
    '- MSI 手动版：使用 Windows 原生文件夹选择器；不参与应用内自动更新。',
    '- 免安装版：解压后运行 PA Desktop Console.exe；不参与应用内自动更新。',
    '- 发布包未做代码签名，Windows SmartScreen 可能提示未知发布者。',
    '- 经典模式当前提供 67 个专属页面；其余 53 个 config 页面使用 schema 通用表单。',
    '- PAN-OS 版本兼容：登录后按设备系统版本隐藏已完成配置项中不支持的选项，当前支持 10.1、11.1、12.1、12.2；已接入 IPSec 传输模式、按规则持久 DIPP 与传输模式 Proxy ID 门控。',
    '- 原生界面与经典风格界面都通过 PAN-OS XML API 管理设备；原版 Web UI 入口位于「工具 → 终端」下方，仍可在应用内打开并单独登录。',
    '- 支持简体中文与 English；字段术语对齐 PAN-OS Web UI 官方语言包。',
    '- 原生界面按 Web UI 菜单逐页提供独立配置页：Policies 10、Objects 37、Network 36、Device 37 个配置页；共 117 个 Schema 生成页与 3 个专用对象页；数组配置页提供列表、多选批量删除与抽屉编辑。',
    '- 终端包含 SSH 登录与串口 Console 访问；串口配置默认收起、按需展开。支持多设备保存与左下角切换、恢复到运行配置、首页概览卡片与全部 120 个配置页快捷入口自定义、启动默认风格设置。',
    '- SSH 用户名和密码可在连接时选择加密保存；常用命令全局共享，保存于本机用户目录。',
    '- 本项目采用 GPL-3.0-only 许可；是第三方工具，不是 Palo Alto Networks 官方产品。',
    '',
    `完整说明与源码：${REPO_URL}`
  ].join('\n')
}

export function buildMsiReleaseNotes(input: ReleaseNotesInput): string {
  return [
    `PA Desktop Console ${input.version} MSI（手动安装包）`,
    '',
    '## 下载',
    `- ${input.msiName}`,
    `- SHA-256：${input.msiSha}`,
    '',
    '## 说明',
    '- 这是手动安装版，不参与应用内自动更新；自动更新请使用主 Release 的 NSIS 安装包。',
    '- MSI 使用 Windows 原生文件夹选择器；按所有用户安装。',
    '- 0.0.6 / 0.0.7 用户可手动安装本 MSI，或安装主 Release 的 NSIS 安装包。',
    '- 发布包未做代码签名，Windows SmartScreen 可能提示未知发布者。',
    '',
    `完整说明与源码：${REPO_URL}`
  ].join('\n')
}
