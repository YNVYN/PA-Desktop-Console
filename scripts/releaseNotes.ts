export interface ReleaseNotesInput {
  version: string
  nsisName: string
  nsisSha: string
  blockmapName: string
  portableZip: string
  portableZipSha: string
}

const REPO_URL = 'https://github.com/YNVYN/PA-Desktop-Console'

export function buildMainReleaseNotes(input: ReleaseNotesInput): string {
  return [
    `PA Desktop Console ${input.version} 由 GitHub Actions 在 windows-latest 上构建并自动发布。`,
    '',
    '## 升级提示',
    '- 0.0.6 / 0.0.7 用户请手动安装本版本一次；后续版本使用 NSIS 自动更新。',
    '- 从本版本起不再提供 MSI 安装包；请使用 NSIS 自动更新版或免安装版。',
    '- 安装 NSIS 版后，后续更新由 electron-updater 处理，并沿用当前安装目录。',
    '',
    '## Windows 下载',
    `- **自动更新版（NSIS）**：${input.nsisName}`,
    `- **免安装版**：${input.portableZip}（手动更新）`,
    `- 每个产物提供同名 .sha256；NSIS 另含 ${input.blockmapName} 与 latest.yml。`,
    '',
    '## SHA-256',
    `- ${input.nsisName}：${input.nsisSha}`,
    `- ${input.portableZip}：${input.portableZipSha}`,
    '',
    '## 说明',
    '- 自动更新：NSIS 安装版使用 electron-updater，支持应用内检查、下载、校验、安装并重启。',
    '- 免安装版：解压后运行 PA Desktop Console.exe；不参与应用内自动更新。',
    '- 发布包未做代码签名，Windows SmartScreen 可能提示未知发布者。',
    '- 经典模式当前已为全部 120 个 WebUI 映射页面提供专属页面或专属路由（含 3 个既有路由拦截），不再回退到通用 Schema 表单。',
    '- 经典模式重点页面的详情弹窗、页签、字段顺序与操作栏已按真实 WebUI 逐项对齐（Setup、接口、虚拟路由器、GP 门户/网关 Agent、证书、安全/策略/对象等）。',
    '- 经典 Monitor 日志支持 PAN-OS 原生查询语法、可视化过滤器、点击表格或详情字段自动填充查询栏，以及日志字段显示/隐藏；14 种日志类型由 WebUI 日志菜单提供。',
    '- 工具 → 快捷操作集中提供管理接口 IP、时区、系统默认区域、主备 DNS/NTP、6 类更新计划和内容库更新；应用和威胁库与病毒库按 PAN-OS 依赖执行两阶段更新，更新进度在应用内保留并在返回页面时继续显示。安装内容可能自动提交候选配置，页面会提示。',
    '- PAN-OS 版本兼容：登录后按设备系统版本隐藏已完成配置项中不支持的选项，当前支持 10.1、11.1、12.1、12.2；已接入 IPSec 传输模式、按规则持久 DIPP 与传输模式 Proxy ID 门控。',
    '- 原生界面与经典风格界面都通过 PAN-OS XML API 管理设备；原版 Web UI 入口位于「工具 → 原版 Web UI」，仍可在应用内打开并单独登录。',
    '- 原版 Web UI 支持登录页账号密码自动填充（凭据加密保存）和按设备持久缓存。',
    '- 原版 Web UI 顶栏新增“保存加密 Web UI 账号密码”勾选项；勾选后登录成功会加密保存并在下次自动填充，未勾选时不会保存。',
    '- 修复经典模式右上角扳手菜单在鼠标移向菜单项时消失的问题；原生侧栏多级目录缩进更清晰；原版 Web UI 加载转圈不再长时间停留。',
    '- 原生模式全部 117 个 WebUI 配置页已逐页重写为独立原生页面，不再复用或包装经典编辑器；更新调度与服务路由的选项、字段和交互已对齐真实 PAN-OS WebUI。',
    '- Objects/Policies 批量导入在经典与原生模式改为 CSV；Setup Management 卡片字段按 WebUI 去重，Setup > Interfaces 管理接口可编辑；Device > Licenses 提供只读许可证页面；经典模式顶部设备芯片可直接切换其他防火墙。',
    '- Device > Dynamic Updates 的“立即检查”会调用设备内容更新检查并显示结果或真实错误；“更新调度”按内容类型提供与 WebUI 一致的重复周期、操作、阈值和条件字段；服务路由配置支持管理接口/自定义模式、IPv4/IPv6/目标页签和源接口/地址编辑。',
    '- 原生模式左侧菜单提供一键收起全部导航选项。',
    '- 支持简体中文与 English；字段术语对齐 PAN-OS Web UI 官方语言包。',
    '- 原生界面按 Web UI 菜单逐页提供独立配置页：Policies 10、Objects 37、Network 36、Device 37 个配置页；共 117 个 Schema 生成页与 3 个专用对象页；数组配置页提供列表、多选批量删除与抽屉编辑。',
    '- 终端包含 SSH 登录与串口 Console 访问；串口配置默认收起、按需展开。支持多设备保存与左下角切换、恢复到运行配置、首页概览卡片与全部 120 个配置页快捷入口自定义、启动默认风格设置。',
    '- SSH 用户名和密码可在连接时选择加密保存；常用命令全局共享，保存于本机用户目录。',
    '- 本项目采用 GPL-3.0-only 许可；是第三方工具，不是 Palo Alto Networks 官方产品。',
    '',
    `完整说明与源码：${REPO_URL}`
  ].join('\n')
}
