# PA Console

面向 Windows 的 Palo Alto Networks PAN-OS 防火墙桌面管理客户端。原生界面直接调用 **PAN-OS 官方 XML API**，提供本地缓存、弱网容错和常用对象/策略的直接操作；需要完整设备页面时，可在同一窗口内切换到**设备原版 Web UI**。

> 本项目是第三方工具，不是 Palo Alto Networks 官方产品。界面中使用的 PAN-OS 登录页素材与品牌标识仅用于管理场景，相关权利归 Palo Alto Networks 所有。

[![CI](https://github.com/YNVYN/PA-Desktop-Console/actions/workflows/ci.yml/badge.svg)](https://github.com/YNVYN/PA-Desktop-Console/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/YNVYN/PA-Desktop-Console)](https://github.com/YNVYN/PA-Desktop-Console/releases/latest)
[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)

![设备概览](docs/screenshots/dashboard.png)

## 两种界面模式

| 模式 | 实现 | 适合 |
| --- | --- | --- |
| **原生 PA Console 界面** | 直接调用 XML API，数据集级缓存，常用对象/策略表单化，提供 API 工作台 | 日常快速操作、弱网、离线查看 |
| **原版 Web UI 模式** | 在当前窗口内嵌设备自带的 Web UI（`WebContentsView`） | 需要设备版本的全部页面和表单 |

顶部栏的 **Web UI** 按钮用于切换；Web UI 模式中顶部的 **返回原生界面** 按钮返回原生界面。两种界面共享同一设备连接配置，但登录凭据是分开的：

- 原生界面支持“管理员账号 + 密码”和 **API Key** 两种登录方式。
- Web UI 模式由设备页面自己处理登录，必须使用设备 Web 管理账号；已有 API Key 不能直接作为 Web UI 会话使用。首次打开或会话过期时，在该模式中登录即可。
- Web UI 会话仅保存在内存中，退出应用后失效；切换界面时不会丢失当前页面状态。

Web UI 模式的内容由设备自身提供，因此页面布局和功能与设备当前版本完全一致；它仍受原 Web UI 的性能影响。慢链路场景建议继续使用原生界面。

## 功能

### 登录与设备配置

- 支持管理员账号 + 密码登录（`type=keygen` 生成 API Key）。
- 支持直接使用已有的 **API Key** 登录，不需要密码。
- API Key 默认使用 Electron `safeStorage`（Windows 上为 DPAPI）加密保存。
- 支持保存多个设备配置，下次启动自动尝试使用已保存密钥连接；连接失败时回退到密码或 API Key 重新登录。
- 支持配置请求超时（5–120 秒）和失败重试次数（0–5）。

### 弱网与丢包兜底

- **读取重试**：系统信息、配置读取、任务轮询遇到可恢复的连接失败时，按指数退避自动重试。
- **幂等写入重试**：整条 `edit`、`delete`、`move` 采用可安全重试的请求策略。
- **创建结果核对**：`set` 遇到连接中断时不会盲目重复创建，而是先读取设备对象并比对；确认不存在后才重试。已创建但响应丢失时会核对成功，不会留下重复对象。
- **提交任务恢复**：提交请求响应丢失时会通过任务列表与新任务比对恢复任务 ID；提交过程中网络中断会持续轮询直到恢复或超时，不会因为一次丢包丢失正在运行的任务。
- **自动重连**：进入离线后按 5、10、20、30、60 秒退避自动重连；成功后自动刷新数据。重连复用当前会话内存中的 API 密钥，不要求用户勾选“保存加密 API 密钥”。
- **缓存兜底**：离线时保留本地缓存供查看，写操作要求设备可达，避免离线状态下产生未确认的配置修改。

### 原生界面

- **设备概览**：型号、PAN-OS 版本、运行时间、管理 IP、CPU/内存、应用与威胁库版本等。
- **对象管理（增删改查）**：地址、地址组（静态/动态）、服务、服务组、标签。
- **安全策略（增删改查 + 排序）**：区域、地址、用户、应用、服务、URL 类别、动作、日志转发、时间计划、启停、地址取反。
- **NAT 策略（增删改查 + 排序）**：源/目的区域与地址、服务、出接口、源/目的转换，支持创建、修改、删除和排序。
- **提交配置**：提交全部候选配置，展示实时任务 ID、进度、详情和警告；提交成功后清理本地待提交记录。
- **操作记录**：记录通过本客户端发起的创建、修改、删除、移动、提交和 API 工作台写入。
- **本地缓存**：数据集级缓存、分页和本地搜索；设置页显示各数据集缓存时间并支持清除。
- **API 工作台**：直接调用 XML API，覆盖未在原生界面提供表单的配置节点（见下）。

### API 工作台

原生界面的“API 工作台”用于访问完整 PAN-OS XML API，不依赖预先制作的表单：

| 能力 | XML API |
| --- | --- |
| 读取配置 | `action=get` / `action=show`，可读候选配置或运行配置 |
| 补全 | `action=complete` |
| 新建/合并 | `action=set` |
| 替换/修正 | `action=edit` |
| 删除 | `action=delete` |
| 移动/重命名/克隆 | `action=move` / `rename` / `clone` |
| 运行命令 | `type=op&cmd=...` |
| 提交与任务 | 提交在“提交变更”页面；任务列表可用运行命令或 Web UI 模式查看 |

工作台提供常用 XPath 模板、原始 XML 响应展示和复制；写入与运行命令前会要求确认，并明确提示绕过表单校验的风险。写入只修改候选配置，提交仍需到“提交变更”页面执行。

### SSH 终端与常用命令

- 原生界面内提供交互式 SSH 终端，默认连接当前设备地址的 22 端口；可填写其他 SSH 端口。
- 支持使用 PAN-OS 管理员用户名/密码登录，支持 password 和 keyboard-interactive 认证。
- 首次连接会要求确认并记录 SSH 主机密钥指纹；后续密钥变化会被拒绝，并给出更新提示。
- 连接成功后自动执行 `set cli pager off`，避免 `show` 长输出停在分页提示。
- 支持按名称保存常用命令（最多 500 条），点击即可发送到当前会话；支持搜索、编辑和删除。
- 常用命令以明文保存于本机用户目录，不要写入密码或密钥。离开 SSH 页面或退出登录会断开当前 SSH 会话。
- SSH 密码只在连接时使用，不写入磁盘；API Key 登录后也可以使用设备管理账号连接 SSH。

### 完整设备页面

原生界面不逐一重写 PAN-OS 的数百个设备页面（接口、路由、证书、HA、日志设置等）。需要这些页面时切换到 **原版 Web UI 模式**，即可获得与设备当前版本一致的全部页面和表单。

## 界面预览

以下截图使用演示数据。

| 登录（API Key） | 安全策略 |
| --- | --- |
| ![登录](docs/screenshots/login.png) | ![安全策略](docs/screenshots/policies.png) |

| 新建安全策略 | NAT 策略 |
| --- | --- |
| ![新建安全策略](docs/screenshots/rule-form.png) | ![NAT 策略](docs/screenshots/nat.png) |

| 提交变更 | 设置（弱网选项） |
| --- | --- |
| ![提交变更](docs/screenshots/commit.png) | ![设置](docs/screenshots/settings.png) |

| SSH 终端 | API 工作台 |
| --- | --- |
| ![SSH 终端](docs/screenshots/ssh.png) | ![API 工作台](docs/screenshots/api-console.png) |

## 下载与运行（Windows）

1. 从 [GitHub Releases](https://github.com/YNVYN/PA-Desktop-Console/releases/latest) 下载最新版本的 Windows x64 免安装 zip。
2. 校验 SHA-256（发布说明中提供），解压到任意目录后运行 **PA Console.exe**。
3. 启动后可用管理员账号和密码登录，或切换到 **API Key** 标签直接粘贴已有密钥。
4. 默认不校验 TLS 证书，用于连接 PAN-OS 默认自签名证书。生产环境应为防火墙安装受信任证书，然后在登录页开启“校验 TLS 证书”。
5. “保存加密 API 密钥”默认开启。下次启动会自动尝试连接。

注意：

- zip 为免安装版本，不写注册表，也不依赖系统级安装；安装包资源中包含 GPLv3 许可证文本。
- 发布包未做商业代码签名，Windows SmartScreen 可能提示“未知发布者”。
- 不支持自动更新；请从 Releases 手动下载新版本。
- Web UI 模式需要在设备自带页面中单独登录。该模式不会保存 Web UI 会话到磁盘。
- 当前发布包在 Linux 环境交叉构建，桌面端端到端测试使用 Linux Electron 运行时完成；Windows 实机启动验证请以对应 Release 的说明为准。

## 安全模型

- 渲染进程启用 `nodeIntegration: false`、`contextIsolation: true`、`sandbox: true`，只通过预加载脚本暴露受控 IPC。
- 生产渲染页启用严格 CSP，渲染进程不能直接发起网络请求；原生界面的 API 请求都在主进程完成。
- 密码不写入磁盘；API Key 使用 `safeStorage` 加密。若系统无法安全存储，只保留在当前会话。
- API Key 通过请求体传递，不在 URL 中拼接。
- Web UI 模式使用独立的内存会话分区，只允许导航到当前设备地址；外部链接交给系统浏览器。
- SSH 连接使用设备密码或 keyboard-interactive 认证；首次记录主机密钥指纹，之后校验指纹。SSH 密码不写入磁盘，常用命令明文保存在用户目录。
- SSH 终端集成 xterm.js（MIT），SSH 协议由 ssh2（MIT）实现。
- 不包含遥测、云端同步或第三方统计。
- API 工作台会把用户输入的 XML 原样发送给设备。它不会执行自动提交，但可以绕过原生表单的字段校验；请只对受信任的设备使用。

## 从源码构建

环境要求：

- Node.js >= 22.12
- npm
- Windows 为生成 Windows 安装包的推荐平台；Linux 也可以交叉构建免安装目录

```bash
npm ci
npm run typecheck
npm test
npm run dev          # 开发模式
npm run build        # 构建 main / preload / renderer 到 out/
npm run pack:win     # 生成 release/win-unpacked（免安装目录）
npm run build:win    # 生成 Windows NSIS 安装包
```

当前 Release 中的 `win-x64` 免安装 zip 由 `release/win-unpacked` 压缩得到。`build:win` 使用 `electron-builder` 的 NSIS 目标；Linux 交叉构建时 NSIS 的最终压缩步骤较慢，Windows 上构建更稳定。`package.json` 中的 `build.electronDownload.mirror` 指向 npmmirror，如网络环境不同可改为官方源。

持续集成使用 [`.github/workflows/ci.yml`](.github/workflows/ci.yml)：在 Ubuntu 和 Windows、Node.js 22 上执行 `npm ci`、类型检查、单元测试和构建。

### 目录结构

```text
.
├─ src/
│  ├─ main/                  Electron 主进程
│  │  ├─ index.ts            窗口、菜单、单实例、生命周期
│  │  ├─ ipc.ts              IPC 路由与输入校验
│  │  ├─ service.ts          会话、缓存、CRUD、提交、API 工作台
│  │  ├─ panosClient.ts      XML API 客户端、重试与响应分类
│  │  ├─ panosMappers.ts     XML ↔ 数据模型、未知字段保留
│  │  ├─ webUi.ts            内嵌原版 Web UI 的会话与视图管理
│  │  ├─ sshManager.ts       SSH 会话、主机指纹、PTY 与输出转发
│  │  ├─ validation.ts       输入校验
│  │  └─ store.ts            配置、密钥、缓存、活动记录
│  ├─ preload/               contextBridge 安全桥接
│  ├─ renderer/              React 19 + TypeScript 界面
│  └─ shared/                共享类型与 IPC 桥接接口
├─ tests/                    单元测试（Node test runner）
├─ scripts/integration.ts     真实设备集成测试
├─ scripts/run-tests.mjs      跨平台单元测试入口
├─ build/                    应用图标
├─ docs/screenshots/         界面预览（演示数据）
└─ .github/workflows/ci.yml  持续集成
```

## PAN-OS XML API 对接

本项目使用 XML API，而不是 REST API。已在 **PAN-OS 11.1.4（PA-VM，单 vsys `vsys1`）** 上验证基本管理流程。

官方文档：

- [XML API Request Types and Actions](https://docs.paloaltonetworks.com/ngfw/api/pan-os-xml-api-request-types-and-actions)
- [Configuration API](https://docs.paloaltonetworks.com/ngfw/api/pan-os-xml-api-request-types-and-actions/configuration-api)
- [Commit API](https://docs.paloaltonetworks.com/ngfw/api/pan-os-xml-api-request-types-and-actions/commit)

所有请求发送到：

```text
POST https://<firewall>:<port>/api/
Content-Type: application/x-www-form-urlencoded
```

| 客户端操作 | API 请求 |
| --- | --- |
| 密码登录生成密钥 | `type=keygen&user=<user>&password=<password>` |
| API Key 登录 | 直接使用已有 `key=<api-key>` 调用后续接口 |
| 读取系统信息 | `type=op&cmd=<show><system><info/></system></show>` |
| 读取/显示配置 | `type=config&action=get|show&xpath=...`，可加 `running=yes` |
| 新建/替换/删除/移动/重命名/克隆 | `type=config` 对应 `set/edit/delete/move/rename/clone` |
| 补全候选值 | `type=config&action=complete&xpath=...` |
| 提交 | `type=commit&cmd=<commit><description>...</description></commit>` |
| 查询任务 | `type=op&cmd=<show><jobs><id>...</id></jobs></show>` |
| 任务列表 | `type=op&cmd=<show><jobs><all/></jobs></show>` |

实现细节：

- 更新对象时先读取当前 entry，保留未管理字段后再整条回写；显示属性（`admin`、`dirtyId`、`time`、`uuid`）在回写前移除。
- HTTP 连接启用 keep-alive；读取和幂等写入会按配置重试。非幂等创建使用读取核对兜底，提交任务使用任务列表核对和持续轮询。
- 错误分类为 `AUTH / VALIDATION / CONFLICT / NOT_FOUND / NETWORK / TLS / TIMEOUT / API` 等，并显示在界面中。
- HTTP 5xx、连接重置、超时属于可恢复传输错误；证书校验失败不会被误判为可重试的网络错误。

## 本地数据

数据位于 Electron 的 `userData` 目录（Windows 一般为 `%APPDATA%\pa-console`，实际以运行时为准）：

- `profiles.json`：设备连接信息、活动设备 ID、超时与重试配置。
- `secrets.json`：API Key 的加密密文。
- `cache-<profileId>.json`：快照、数据集更新时间和待提交记录。
- `activity.json`：最近的本客户端操作记录。
- `ssh-commands.json`：SSH 常用命令（明文，不含密码）。
- `ssh-known-hosts.json`：已确认的 SSH 主机密钥指纹。

密码不写入磁盘。测试与开发环境显式设置 `PA_CONSOLE_ALLOW_PLAINTEXT_SECRETS=1` 时会退化为本地明文存储用于自动化测试；正式使用不要设置该变量。

## 测试与验证

### 单元测试

```bash
npm test
```

覆盖 XML 构建/解析、未知节点保留、元数据清理、字段校验、目标地址解析，以及传输错误分类（连接重置不能误判为 TLS 证书错误）。

### 集成测试

```bash
PA_TEST_HOST=192.0.2.10 \
PA_TEST_USER=admin \
PA_TEST_PASSWORD='your-password' \
PA_TEST_TLS_VERIFY=0 \
npm run test:integration
```

脚本会在真实设备上创建唯一前缀的测试对象、验证 CRUD/移动/清理，并在 `finally` 中按依赖顺序删除；不会自动提交。默认示例地址使用文档保留网段，请替换为你的设备地址。

### 当前验证范围

- 已验证 API Key 登录、密码登录、保存密钥后自动重连、请求超时和重试设置持久化。
- 已验证 API 工作台的配置读取，以及 `set` 新对象、`delete` 清理。
- 已验证 SSH 密码登录、首次主机密钥指纹确认、关闭 CLI 分页、交互终端输出、常用命令保存和发送。
- 已验证内嵌原版 Web UI 能够在窗口中加载设备登录页，以及原生/Web UI 模式来回切换。
- 已通过丢包 TCP 代理验证连接重置后的读取重试、离线缓存兜底和自动重连。
- 已通过人为切断创建响应，验证设备已实际创建对象时客户端能够核对并报告成功。
- 桌面端端到端使用 Linux Electron 运行时；Windows 包为交叉构建，未在 Windows 实机上启动验证。

## 已知限制

- 原生界面只针对常用对象和策略制作了表单；其它设备配置请使用 **API 工作台**（原始 XML）或 **原版 Web UI 模式**。
- Web UI 模式由设备自身处理登录和会话；API Key 登录后仍需要 Web 管理账号，且该模式受原 Web UI 性能影响。
- 原生界面面向单台本地防火墙；Panorama、设备组、多 vsys 的完整管理界面未实现（单设备单 vsys 已验证）。Web UI 模式会显示设备当前版本能展示的内容。
- NAT 表单要求设备已有安全区域和出接口；原生界面不管理区域和接口配置，可在 API 工作台或 Web UI 模式中管理。
- SSH 终端当前只支持用户名/密码认证，不支持私钥、代理转发、SFTP 或多会话标签；SSH 主机指纹采用首次信任（TOFU）模型。
- 提交为全量候选配置提交，不支持部分提交（partial commit）、回滚、预览差异或配置锁定/解锁。
- 提交到 PAN-OS 11.1.4 时可能出现 API KeyGen 使用可弃用算法的警告；这是设备侧的安全加固建议。
- Windows 发布包未签名，没有自动更新。
- 不同 PAN-OS 版本的配置节点可能存在差异；请先在测试设备验证。

## 许可与声明

- 本项目以 **GNU General Public License v3.0 only（GPL-3.0-only）** 发布，完整许可条款见 [LICENSE](LICENSE)。
- “Palo Alto Networks”“PAN-OS”及相关标识和界面素材属于 Palo Alto Networks。GPLv3 不授予商标权；本项目不是官方产品，也不代表 Palo Alto Networks 的立场或支持。
- 第三方依赖（包括 Electron、React、ssh2、xterm.js 等）分别遵循其自身许可，详见 `package-lock.json` 与各依赖包中的许可文件。
- 使用本工具产生的一切配置变更由操作者负责。请在变更前备份配置，并遵守组织的变更管理与安全策略。
