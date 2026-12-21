# PA Console

<img src="build/icon.png" width="88" alt="PA Console icon" />

面向 Windows 的 Palo Alto Networks PAN-OS 防火墙桌面管理客户端。原生界面基于 **PAN-OS 官方 XML API**，提供常用对象与策略的直接操作、完整 API 工作台、日志查询、SSH 终端、网络代理、应用自动更新，以及可选的经典 Web UI 风格界面。

> 第三方工具，非 Palo Alto Networks 官方产品。PAN-OS 登录页素材与品牌标识仅用于管理场景。

[![CI](https://github.com/YNVYN/PA-Desktop-Console/actions/workflows/ci.yml/badge.svg)](https://github.com/YNVYN/PA-Desktop-Console/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/YNVYN/PA-Desktop-Console)](https://github.com/YNVYN/PA-Desktop-Console/releases/latest)
[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)

## 三种界面模式

| 模式 | 实现 | 适用场景 |
| --- | --- | --- |
| **PA Console** | 原生 React 界面，直接调用 XML API，使用本地缓存 | 日常管理、弱网、批量导航 |
| **经典风格** | 同样由 XML API 驱动，复刻 PAN-OS Web UI 的顶部导航、侧栏、工具栏和配色 | 习惯原版 Web UI 布局的用户 |
| **原版 Web UI** | 在应用窗口内嵌设备自带的 Web UI | 需要设备版本的全部页面与表单 |

- 原生界面支持“管理员账号 + 密码”和 **API Key** 两种登录方式。
- 经典风格通过顶部 `PA Console 风格` 返回原生界面；“原版 Web UI”仍保留独立入口。
- 原版 Web UI 由设备页面处理登录，API Key 不直接作为 Web UI 会话；首次使用或会话过期时在页面内登录即可。Web UI 会话仅保存在内存中。
- 顶部提供模式切换；经典风格底部、PA Console 设置页和登录页均提供语言切换。

## 语言支持

- **简体中文** 与 **English**，可在登录页、PA Console 设置页和经典风格底部 `Language` 对话框中切换。
- 字段名称、菜单术语和常用操作优先采用 PAN-OS Web UI 官方语言包中的英文术语与中文字段（如 Security Policy、Address、Zones、Interfaces、Virtual Routers、Static Routes、Commit、Logs 等）。
- 应用自有说明文案按商业软件风格保持简短；动态标题与参数在英文模式下同步本地化。
- 语言偏好保存在本机 `pa.language`，重启后保留。

## 功能

### 原生侧栏分类

原生侧栏参照 PAN-OS Web UI 的顺序与术语组织，支持折叠大类与子类：

- **仪表盘**：设备概览。
- **监视器**：ACC、日志查询。
- **策略**：安全策略、NAT 策略。
- **对象**：地址、地址组、应用程序、应用程序组、服务、服务组、标记、外部动态列表。
- **网络**：接口（以太网、回环、隧道）、安全域、路由（虚拟路由器、静态路由）。
- **设备**：设备设置。
- **工具**：SSH 终端、API 工作台、API 工具。
- **PA Console**：提交变更、操作记录、PA Console 设置（应用自有功能单独归类）。
- **全部配置**：按 WebUI 配置 schema 自动生成的原生表单，覆盖全部非隐藏配置节点与字段。

### 原生界面

- **设备概览**：型号、PAN-OS 版本、运行时间、管理地址、CPU/内存、应用与威胁库版本、待提交变更。
- **对象管理**：地址、地址组（静态/动态）、服务、服务组、标签；支持搜索、分页、新建、编辑、删除。
- **安全策略 / NAT 策略**：完整表单、校验、创建、编辑、删除与顺序调整。
- **扩展配置区块**：应用程序、应用程序组、外部动态列表、区域、以太网接口（L2/L3）、回环接口、隧道接口、虚拟路由器、静态路由；保存到候选配置，统一由 Commit 生效。
- **设备设置**：主机名、DNS 域名、时区、登录横幅、主/备 DNS、主/备 NTP；保留未知字段。
- **日志查询**：系统、流量、威胁、配置、URL、WildFire、HIP Match、GlobalProtect、数据过滤、关联事件（含详情/类别）、User-ID、认证、GTP、外部、IP 标签、解密日志；支持查询条件、条数、`skip` 与 `dir`。
- **提交**：完整提交、强制提交（`force`）与部分提交（`action=partial`，支持排除共享对象、排除设备与网络配置及按管理员提交）。
- **操作记录**：记录本客户端发起的写操作与提交。
- **SSH 终端**：全页交互终端；支持右键复制、粘贴、全选、清屏与 Ctrl+C；支持主机密钥确认与变更拦截、连接后自动关闭 CLI 分页。
- **SSH 凭据**：用户名与密码可选择在本机加密保存（Electron `safeStorage`，Windows 为 DPAPI）；未保存时仅用于当前会话。
- **常用命令**：保存在全局 `ssh-commands.json`，所有设备共享；在设置页维护，SSH 终端顶部可直接发送。
- **本地缓存与弱网**：数据集缓存、离线查看、读取与幂等写入重试、创建结果核对、提交任务恢复、自动重连。

### 全部配置（Schema 表单）

- 原生侧栏的 **全部配置 → 配置选项** 页面由 PAN-OS WebUI 配置 schema 自动生成，而不是只手写常用表单。
- 提供设备设置、网络、虚拟系统、共享配置、管理配置五个上下文，并可继续逐级进入所有非隐藏节点。
- 完整覆盖对象、策略、接口、路由、DHCP、DNS 代理、证书、管理员、HA、日志转发等配置域；支持：
  - `sequence` 对象表单、`array` 条目列表（新增/删除/进入）、成员列表、`choice` 分支与 `union` 字段；
  - 布尔、枚举、范围整数、文本与 IP/地址等输入类型，以及默认值/范围/格式提示；
  - 字段搜索、返回上级、面包屑与未保存修改保护。
- 读取时只加载当前节点，写入时重新读取并合并本次修改；保留未显示、未知字段及未编辑的敏感字段。
- 密码、密钥、哈希等敏感字段不回显原值；留空保持不变，仅写入新输入值。
- 写入只进入候选配置，不自动提交；所有写操作都有确认提示。
- 预置 schema 为 WebUI 导出的完整结构快照（PA-VM / 11.1.4）；要求全部配置域时以该 schema 覆盖为准。

### 网络代理

- 支持 **HTTP、HTTPS 与 SOCKS5** 代理，可填写主机、端口、用户名和密码。
- 按用途独立启用：**API 请求、SSH 连接、Web UI、应用更新**；可只让其中一项走代理。
- 支持 TLS 代理证书校验开关；代理密码使用系统安全存储（Windows DPAPI）加密保存，界面不回显。
- 修改后立即应用到当前 API 连接；SSH 与 Web UI 的新连接使用新配置。

### 应用更新

- 通过 **GitHub Releases** 检查最新稳定版（[PA-Desktop-Console](https://github.com/YNVYN/PA-Desktop-Console)）。
- 默认开启自动检查更新：启动后检查，并每 6 小时检查一次；可在设置中关闭自动检查，仍可手动检查。
- 发现新版本后自动下载 Windows MSI，安装前由用户确认“安装并重启”。
- 更新器同时支持在新的原生表单之外独立工作；关闭自动检查后仍可手动检查。
- 下载使用 **Range 分段并发连接（最多 4 路）**，服务器不支持范围请求时自动回退单连接下载。
- 下载完成后校验发布附带的 **SHA-256**，校验失败不会启动安装。
- 更新检查和下载可单独选择是否走代理；版本比较、资产选择与校验逻辑有单元测试覆盖。

### API 工作台与 API 工具

| 能力 | 请求 / 参数 |
| --- | --- |
| 读取配置 | `type=config&action=get` / `show`，可读取候选或运行配置（`running=yes`） |
| 补全候选值 | `action=complete` |
| 写配置 | `action=set` / `edit` / `delete` / `move` / `rename` / `clone` |
| 高级配置动作 | `action=override`、`multi-move`、`multi-clone` |
| 运行命令 | `type=op&cmd=...` |
| User-ID | `type=user-id` 发送 `<uid-message>`，支持可选 `vsys` |
| 报告 | `type=report`，支持 `dynamic`、`predefined`、`custom`，可选 `period` / `starttime` / `endtime` / `topn`，自动等待异步任务 |
| 版本 | `type=version` |
| 文件导入 / 导出 | `type=import` / `type=export`，支持自定义官方 `category` 与附加参数；接受/生成二进制文件，异步导出自动轮询 |
| 日志 | `type=log`，支持全部日志类型与异步任务 |
| 提交 | 固定提交动作与部分提交参数见“提交”页 |

- 全部请求都在主进程通过 HTTPS 发往 `/api/`，API Key 不进入 URL。
- 配置类写入先进入候选配置，仍需 Commit 才会生效。
- `type=keygen` 在密码登录时使用；Panorama 专用的 Commit-All 与批量设备管理不在单机客户端范围内。
- 完整覆盖矩阵见 [docs/COVERAGE.md](docs/COVERAGE.md)。

## 下载与安装

发布包由 GitHub Actions 在 `windows-latest` 上自动构建，不使用本地上传。

从 [GitHub Releases](https://github.com/YNVYN/PA-Desktop-Console/releases/latest) 下载：

- **MSI 安装包**：`PA-Console-<version>-win-x64.msi`
  - 简体中文安装界面；可自定义安装目录。
  - 按所有用户安装（需要管理员权限），创建桌面与开始菜单快捷方式。
- **免安装版**：`PA-Console-<version>-win-x64-portable.zip`，解压后运行 `PA Console.exe`。
- 每个产物均提供同名 `.sha256` 文件。

体积优化：发布包仅保留 Electron 的 `zh-CN` 与 `en-US` 语言资源，Windows 便携包使用最高压缩级别重新打包；相较早期版本可减少语言资源占用（完整安装仍需 Electron 运行时）。

说明：

- 发布包未做代码签名，Windows SmartScreen 可能提示“未知发布者”。
- 支持应用内检查更新与自动下载安装程序（见“应用更新”）。
- 首次连接默认不校验自签名证书；生产环境应为设备安装受信任证书后开启证书校验。
- 详情与校验值见对应 Release Notes。

## 安全模型

- 渲染进程启用 `nodeIntegration: false`、`contextIsolation: true`、`sandbox: true`，仅通过预加载脚本暴露受控 IPC。
- 生产渲染页启用严格 CSP，渲染进程不直接访问网络；API 请求均在主进程完成。
- 管理员登录密码不写入磁盘；API Key、可选 SSH 凭据与可选代理密码使用 Electron `safeStorage` 加密后保存在当前用户目录。
- 常用命令以明文保存，界面中提示不要写入敏感信息。
- 原版 Web UI 使用独立内存会话，仅允许导航到当前设备地址，并按配置进入代理。
- 更新仅从 GitHub Releases 获取，下载后校验发布附带的 SHA-256；CI 与发布工作流在打包前运行敏感信息扫描。
- API 工作台会原样发送 XML，可能绕过原生表单校验；写入后需单独 Commit。
- 不包含遥测、广告或第三方统计。

## 开发与构建

要求 Node.js 22（建议 22.12+）与 npm。

```bash
npm ci
npm run typecheck
npm test
npm run dev          # 开发模式
npm run build        # 构建 main / preload / renderer 到 out/
npm run pack:win     # 生成 release/win-unpacked
npm run build:win    # 生成 Windows MSI 安装包（自动应用中文模板）
npm run prepare:msi  # 仅准备简体中文 MSI 模板
npm run check:secrets # 上传前敏感信息扫描
```

- 持续集成：`.github/workflows/ci.yml`，执行敏感信息扫描、类型检查、单元测试与构建，并在 Windows 上验证简体中文 MSI 可成功生成。
- 发布：推送 `v*` 标签会触发 `.github/workflows/release.yml`，在该工作流中审计敏感信息、测试、构建中文 MSI 与免安装 zip，并用 Actions 自带的 `GITHUB_TOKEN` 创建/更新 GitHub Release。
- 本地构建 Windows 安装包建议在 Windows 上进行；Linux 可完成类型检查、测试和 Web 资源构建。

### 目录结构

```text
.
├─ src/
│  ├─ main/                  Electron 主进程
│  │  ├─ index.ts            窗口、菜单、单实例、生命周期
│  │  ├─ ipc.ts              IPC 路由与输入校验
│  │  ├─ service.ts          会话、缓存、CRUD、提交、API 工具
│  │  ├─ panosClient.ts      XML API 客户端、文件传输与重试
│  │  ├─ proxy.ts            HTTP/HTTPS/SOCKS5 代理隧道与 Agent
│  │  ├─ updater.ts          GitHub Releases 更新、校验与并发分段下载
│  │  ├─ updateUtils.ts      版本比较与更新资产选择
│  │  ├─ panosMappers.ts     XML ↔ 数据模型、未知字段保留
│  │  ├─ extraConfig.ts      扩展配置区块、设备设置与日志
│  │  ├─ webUi.ts            内嵌原版 Web UI（含会话代理）
│  │  ├─ sshManager.ts       SSH 会话、主机指纹、PTY 与代理隧道
│  │  ├─ store.ts            配置、密钥、代理、缓存、命令与活动记录
│  │  └─ validation.ts       输入校验
│  ├─ preload/               contextBridge 安全桥接
│  ├─ renderer/              React 19 + TypeScript 界面
│  │  ├─ components/         PanosShell、SSH 终端、代理/更新卡片、表单等
│  │  ├─ pages/              对象、策略、全部配置（Schema）、日志、API 工具等页面
│  │  ├─ assets/panos-schema.json WebUI 配置 schema 快照
│  │  └─ lib/locales/en.json 英文本地化目录
│  └─ shared/                共享类型、IPC 桥接、配置区块元数据
├─ tests/                    单元测试
├─ scripts/                  测试入口、敏感信息扫描、MSI 模板准备与集成脚本
├─ build/                    应用图标（PNG / ICO）
├─ docs/                     功能覆盖矩阵
└─ .github/workflows/        CI 与 Release 工作流
```

## 版本与许可

- 当前版本：`0.0.3`。
- 采用 [GPL-3.0-only](LICENSE) 许可。
- 变更记录见 [CHANGELOG.md](CHANGELOG.md)，安全问题报告方式见 [SECURITY.md](SECURITY.md)。
