# PA Desktop Console

<img src="build/icon.png" width="88" alt="PA Desktop Console icon" />

PA Desktop Console（PDC）是面向 Windows 的 Palo Alto Networks PAN-OS 防火墙桌面管理客户端，使用应用提供的透明底圆角图标。原生界面基于 **PAN-OS 官方 XML API**，提供常用对象与策略的直接操作、完整 API 工作台、日志查询、终端（SSH / 串口）、网络代理、应用自动更新，以及可选的经典 Web UI 风格界面。

> 第三方工具，非 Palo Alto Networks 官方产品。应用图标为项目提供的原始徽标（透明背景、圆角显示），仅用于管理场景。

[![CI](https://github.com/YNVYN/PA-Desktop-Console/actions/workflows/ci.yml/badge.svg)](https://github.com/YNVYN/PA-Desktop-Console/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/YNVYN/PA-Desktop-Console)](https://github.com/YNVYN/PA-Desktop-Console/releases/latest)
[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)

## 三种界面模式

| 模式 | 实现 | 适用场景 |
| --- | --- | --- |
| **PA Desktop Console** | 原生 React 界面，直接调用 XML API，使用本地缓存 | 日常管理、弱网、批量导航 |
| **经典风格** | 同样由 XML API 驱动，复刻 PAN-OS Web UI 的顶部导航、侧栏、工具栏和配色 | 习惯原版 Web UI 布局的用户 |
| **原版 Web UI** | 在应用窗口内嵌设备自带的 Web UI | 需要设备版本的全部页面与表单 |

- 原生界面支持“管理员账号 + 密码”和 **API Key** 两种登录方式；账号密码用于换取 API Key，应用默认不保存管理员密码。若在登录页勾选“保存加密 Web UI 账号密码”，或在原版 Web UI 顶栏勾选同一选项后登录，该凭据将使用系统安全存储加密保存，仅用于原版 Web UI 登录页自动填充。
- 原生侧栏底部可切换经典风格、刷新与设备；“原版 Web UI”入口位于原生侧栏 `工具 → 原版 Web UI`。侧栏顶部提供“收起”按钮，可一键收起全部已展开的导航分组与子分组。
- 原版 Web UI 由设备页面处理登录；顶栏可勾选“保存加密 Web UI 账号密码”，勾选后登录成功会加密保存并在下次自动填充，未勾选时不会保存。Web UI 按设备使用持久缓存与会话，后续打开更快。
- 原生界面的顶栏已融入左侧栏：左侧栏通栏显示，底部集中放置风格切换、刷新、连接状态与设备切换；经典风格底部、PA Desktop Console 设置页和登录页均提供语言切换。
- 经典风格顶部的设备芯片可展开已保存防火墙列表，支持切换设备、添加设备与退出登录；切换后仍保持经典风格。

## 语言支持

- **简体中文** 与 **English**，可在登录页、PA Desktop Console 设置页和经典风格底部 `Language` 对话框中切换。
- 字段名称、菜单术语和常用操作优先采用 PAN-OS Web UI 官方语言包中的英文术语与中文字段（如 Security Policy、Address、Zones、Interfaces、Virtual Routers、Static Routes、Commit、Logs 等）。
- 应用自有说明文案按商业软件风格保持简短；动态标题与参数在英文模式下同步本地化。
- 语言偏好保存在本机 `pa.language`，重启后保留。

## 功能

### 原生侧栏分类（按 WebUI 配置菜单逐页）

原生侧栏参照 PAN-OS Web UI 的 **Policies / Objects / Network / Device** 菜单与术语组织，三层子分类可折叠；每个菜单叶页面都是独立原生页面，不再提供单一的“全部配置”入口。四类共 132 个 WebUI 菜单叶页面：其中 117 个配置页与 3 个既有精细对象页进入原生配置菜单；12 个运营/状态页原则上不纳入配置菜单，但 Device > Licenses 已作为只读页面加入 Device 菜单。

- **策略**：Security（含 Security 与 Default Rules 两个标签页）、NAT、QoS、Policy Based Forwarding、Decryption、Tunnel Inspection、Application Override、Authentication、DoS Protection、SD-WAN（10）。
- **对象**：Addresses、Address Groups、Regions、Dynamic User Groups、Applications、Application Groups、Application Filters、Services、Service Groups、Tags、Devices、GlobalProtect（HIP Objects / HIP Profiles）、External Dynamic Lists、Custom Objects（Data Patterns / Spyware / Vulnerability / URL Category）、Security Profiles（Antivirus / Anti-Spyware / Vulnerability Protection / URL Filtering / File Blocking / WildFire Analysis / Data Filtering / DoS Protection / Mobile Network Protection / SCTP Protection）、Security Profile Groups、Log Forwarding、Authentication、Decryption Profile、SD-WAN Link Management（4 类配置文件）、Schedules（37）。
- **网络**：Interfaces（以太网 / 聚合以太网 / VLAN / 回环 / 隧道 / SD-WAN 六个标签页）、Zones、VLANs、Virtual Wires、Virtual Routers、Routing（Logical Routers、Routing Profiles 下的 BGP / BFD / OSPF / OSPFv3 / RIPv2 / Filters / Multicast）、IPSec Tunnels、GRE Tunnels、DHCP、DNS Proxy、Proxy、GlobalProtect（Portals / Gateways / MDM / Clientless Apps / Clientless App Groups）、QoS、LLDP、Network Profiles（10 类）与 SD-WAN Interface Profile（36）。
- **设备**：Setup（34 个配置域）、High Availability、Password Profiles、Administrators、Admin Roles、Authentication Profile、Authentication Sequence、User Identification、IoT Security DHCP Server Log Ingestion、Data Redistribution、VM Information Sources、Certificate Management（7 页）、Response Pages、Log Settings、Server Profiles（12 页）、Local User Database（Users / User Groups）、Scheduled Log Export、Dynamic Updates、Master Key and Diagnostics、GlobalProtect Client、Plugins、Licenses、Support、Policy Recommendation 等（49）。
- **非配置/运营页**：Software、GlobalProtect Client、Plugins、VM-Series、OpenConfig、Support、Policy Recommendation（IoT / SaaS）、Config Audit、Device Quarantine、Troubleshooting 等仍可使用原版 Web UI 或对应 API 工具；Device > Licenses 已提供只读许可证页面。
- **工具**：快捷操作、终端（含 SSH 登录与串口 Console 访问）、原版 Web UI、API 工作台、API 工具。
- **PA Desktop Console**：提交变更、操作记录、PA Desktop Console 设置（应用自有功能单独归类）。
- **导航体验**：所有大类默认收起；收起时大类字号与菜单项一致，展开后切换为小号分组标题；原生风格每个菜单项使用独立图标，经典风格使用 WebUI 对应的原始菜单图标；多级目录按层级递增缩进，父级与子项的视觉层级清晰。

### 工具与快捷操作

- **快捷操作**：原生与经典风格的“工具”菜单均提供快捷操作页，集中查看和修改管理接口 IPv4/IPv6（速率、MTU、服务与允许 IP 仍在 Setup > Interfaces）、时区、系统默认区域、主备 DNS 与主备 NTP；页面同时列出动态更新的 6 类更新计划（紧凑卡片，点击打开专用编辑器）。内容库区可选择应用和威胁库与病毒库，按“检查 → 下载 → 安装”逐库执行；按 PAN-OS 依赖先处理应用和威胁库，病毒库为空时会先安装基础内容、再次检查病毒库后再下载安装。更新进度保存在当前应用进程内：离开页面后任务继续，返回快捷操作时可在顶部状态条和内容库卡片中看到当前步骤、作业与完成结果；退出应用后不会恢复轮询。安装内容更新可能自动提交候选配置，页面会在执行前明确提示；更新运行期间禁止切换/添加/移除设备或退出登录。

### 原生界面

- **设备概览**：型号、PAN-OS 版本、运行时间、管理地址、CPU/内存、应用与威胁库版本、待提交变更；概览卡片与快捷入口可在设置中自由选择；快捷入口覆盖全部 120 个可导航配置页面，支持搜索和多选。
- **对象与策略管理**：地址、地址组、服务组、服务、标签、安全策略、NAT、接口、安全域、虚拟路由器、计划及安全配置文件等高频对象提供专用图形化页面；所有可新增条目均支持复制，数组配置页统一提供搜索、分页、批量删除与编辑抽屉；Objects/Policies 页提供 CSV 批量导入与 CSV 示例。
- **策略与路由**：10 个策略页面各自独立，安全策略与默认规则分标签页；虚拟路由器支持接口成员、IPv4 静态路由快速添加与批量导入。
- **图形化配置**：核心高频对象使用专属图形化表单；经典模式与原生模式的 WebUI 映射页面均不再回退到通用 Schema/Scope 编辑器。原生模式已将全部 117 个 WebUI 配置页逐页重写为独立的原生 React 页面，统一使用原生控件，不再复用或包装经典编辑器；字段与新增名称均带本地化与格式校验。经典模式当前已为全部 120 个 WebUI 映射页面提供专属页面或专属路由（含 3 个既有路由拦截），不再回退到通用 Schema 表单页；页面详情、Setup 卡片摘要与齿轮编辑弹窗也不再使用通用 Schema/Scope 编辑器；经典列表页的底部操作栏固定在页面底部，各页面保留自己的操作项。本版本进一步按真实 WebUI 详情弹窗、页签、字段顺序与校验对齐了 Setup 卡片、接口、虚拟路由器、GP 门户/网关 Agent、证书、安全、NAT/QoS/PBF、策略与对象等详情，并修复了表单横向挤压问题。详细适配清单见 [docs/webui-graphical-pages.md](docs/webui-graphical-pages.md)，当前覆盖范围与已知差异见 [docs/classic-webui-status.md](docs/classic-webui-status.md)。
- **设备设置与接口**：Setup 的 Management 卡片字段按真实 WebUI 拆分为常规设置、设备证书、身份验证、策略规则库、记录和报告、SSH、计费服务器、Cloud Logging、Panorama、安全通信、横幅、密码复杂性与边缘服务，常规设置不再重复堆入接口、更新调度、策略或日志字段；Setup > Interfaces 的管理接口行可点击打开编辑，管理地址、IPv4/IPv6、允许 IP 与服务开关可配置。
- **多设备管理**：支持保存多个防火墙、快速切换设备与独立缓存，添加设备不会覆盖当前设备配置。
- **日志查询**：系统、流量、威胁、配置、URL、WildFire、HIP Match、GlobalProtect、数据过滤、关联事件（含详情/类别）、User-ID、认证、GTP、外部、IP 标签、解密、隧道检测日志；支持 PAN-OS 原生查询语法、查询条件、条数、`skip` 与 `dir`。经典 Monitor 日志页进一步提供可视化过滤器、点击字段填充和字段显示/隐藏。
- **提交**：完整提交、强制提交（`force`）与部分提交（`action=partial`，支持排除共享对象、排除设备与网络配置及按管理员提交）；提交页支持“恢复到运行配置”，确认后调用 `type=op` 的 `<revert><config/></revert>` 丢弃候选配置中未提交的更改，不改变运行配置。
- **操作记录**：记录本客户端发起的写操作与提交。
- **终端**：包含 SSH 登录与串口访问；SSH 支持右键复制、粘贴、全选、清屏与 Ctrl+C，支持主机密钥确认与变更拦截、连接后自动关闭 CLI 分页；串口通过 Web Serial 选择 COM 端口；串口配置默认收起，仅在展开“串口设置”时显示波特率、数据位、停止位、校验位与流控，连接后配置面板自动收起。
- **SSH 凭据**：用户名与密码可选择在本机加密保存（Electron `safeStorage`，Windows 为 DPAPI）；未保存时仅用于当前会话。
- **常用命令**：保存在全局 `ssh-commands.json`，所有设备共享；在设置页维护，终端顶部可直接发送。
- **本地缓存与弱网**：数据集缓存、离线查看、读取与幂等写入重试、创建结果核对、提交任务恢复、自动重连。

### 经典风格与运营页面

- **设备切换**：经典风格顶部的设备芯片可展开已保存防火墙列表，支持切换设备、添加设备与退出登录；切换后仍保持经典风格。
- **Objects/Policies 批量导入（CSV）**：经典模式底部操作栏和原生模式页头均提供“批量导入”与“CSV 示例”。CSV 首行为表头且必须包含 `name`；其余列为 XML 字段路径，成员数组用分号分隔，条目数组用 `[n]` 索引并以 `@name` 指定嵌套名称，空分支用 `yes`。导入前按本地 schema 校验未知列和冲突分支，条目逐个写入候选配置，拒绝已存在名称并报告部分失败；示例按页面/作用域生成并支持复制，旧的 XML 输入仅作为未公开的兼容回退。
- **Monitor 日志**：经典模式 MONITOR 仅提供 WebUI 的日志分组（通信、威胁、URL 过滤、WildFire 提交内容、数据过滤、HIP 匹配、GlobalProtect、IP 标记、用户 ID、解密、隧道检测、配置、系统、身份验证）；每个日志页使用 WebUI 默认列，行首详情图标可打开详细日志视图，支持查询、刷新、每页条数与分页。查询栏支持 PAN-OS 原生语法并新增“过滤器”构建器（属性/运算符/值/连接符/取反）；点击表格单元格或详细日志中的可过滤字段，会把对应原生条件追加到查询栏；工具栏“字段”可按日志类型显示或隐藏全部 WebUI 字段（含默认隐藏字段）并保存选择。警报/统一因公共 XML API 不支持对应 log-type 而未提供（WebUI 使用私有接口）。
- **动态更新**：Device > Dynamic Updates 的“立即检查”会调用设备的 content upgrade check，显示设备返回的可用版本，或真实网络/超时错误；“更新调度”打开专用弹窗编辑内容更新计划。
- **许可证**：Device > Licenses 读取并展示防火墙报告的许可证；激活、停用或从许可证服务器获取仍需使用原版 Web UI。

### WebUI 配置页覆盖（每页独立原生页面）

- **页面范围**：132 个 WebUI 菜单叶页面全部有明确处理：**117 个**专用配置页，**3 个**复用原有精细原生页（Addresses、Address Groups、Service Groups），**12 个**为运营/状态页并在文档中列出原因。Device > Licenses 虽属于运营页，也在 Device 菜单提供只读许可证页面。原生模式已为全部 117 个配置页提供独立原生页面，不再使用 `NativeClassicWebUiPage` 经典回退或通用 Schema 表单。
- **页面结构**：每个页面有独立路由、标题、WebUI 面包屑和标签页；页面直接定位到该功能的配置节点。大多数列表页（策略规则、地址、服务、BGP 配置文件、日志匹配列表等）直接显示条目列表；复合页（Interfaces、Setup、Routing Profiles、Server Profiles 等）按 WebUI 标签显示多个配置作用域。
- **字段覆盖**：由设备 WebUI 的完整 schema 快照生成，共 **204 个作用域**（含合并的等价标签页）；支持 `sequence` 对象表单、`array` 条目列表（新增/删除/进入）、成员列表、`choice` 分支与 `union` 字段，以及布尔、枚举、范围整数、文本、IP/地址等字段类型。
- **字段本地化**：字段标签、帮助文字与枚举提示优先使用 PAN-OS WebUI 官方中文语言包，英文模式保留 schema 原始英文；标签、帮助与动态提示均有中英处理。
- **安全写入**：保存前重新读取当前节点并合并本次表单修改，保留未显示字段、未知字段与未编辑的敏感字段；密码、密钥、哈希等敏感字段不回显原值，留空保持不变，仅写入新输入值。
- **候选配置**：新增/删除/保存只写入 PAN-OS Candidate Configuration，不自动提交；所有写操作有确认提示。
- **已知边界**：当前 schema 快照来自 WebUI（PA-VM / 11.1.4），WebUI 脚本中存在但 schema 未包含的字段无法生成表单（例如 Interfaces 的 PoE/Cellular/Fail-open、Setup 的少数运行期/硬件相关页签、部分日志类型）；这类项目仍可通过原版 Web UI 或 API 工作台处理，需在对应 PAN-OS 版本 schema 更新后再生成。

### PAN-OS 版本兼容

- 登录后读取设备的 `sw-version`，按版本隐藏当前已完成配置项中不支持的选项；支持 **10.1、11.1、12.1、12.2**。
- 已接入：IPSec 传输模式（11.0+）、NAT 持久动态 IP 和端口（按规则，11.1.1+）、IPSec 传输模式代理 ID（11.1.5+）。
- 旧版本上已存在的值会保留并提示不可编辑，不会静默删除；原生与经典模式使用同一判断。详见 [docs/panos-version-compatibility.md](docs/panos-version-compatibility.md)。

### 网络代理

- 支持 **HTTP、HTTPS 与 SOCKS5** 代理，可填写主机、端口、用户名和密码。
- 按用途独立启用：**API 请求、SSH 连接、Web UI、应用更新**；可只让其中一项走代理。
- 支持 TLS 代理证书校验开关；代理密码使用系统安全存储（Windows DPAPI）加密保存，界面不回显。
- 修改后立即应用到当前 API 连接；SSH 与 Web UI 的新连接使用新配置。

### 应用更新

- 通过 **GitHub Releases** 检查最新稳定版（[PA-Desktop-Console](https://github.com/YNVYN/PA-Desktop-Console)）。
- 默认开启自动检查更新：启动后检查，并每 6 小时检查一次；可在设置中关闭自动检查，仍可手动检查。
- **自动更新版（NSIS 安装包）** 使用 `electron-updater`：发现新版本后由用户点击“下载更新”，显示进度并支持取消；下载完成后按 `latest.yml` 的 SHA-512 校验，再确认“安装并重启”。安装流程沿用 NSIS 安装器及当前安装目录，按所有用户安装。
- **便携版是手动安装版**：可以检查新版本，但不提供应用内下载和安装；界面会引导到对应下载页面。
- **0.0.6 / 0.0.7 的旧更新器无法远程修复**：必须手动安装一次 0.0.8；从 0.0.8 起，自动更新只对 NSIS 安装版生效。后续版本不再提供 MSI 安装包。
- 更新检查与下载会使用“代理 → 应用更新”的代理设置。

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

- **NSIS 自动更新安装包（推荐）**：`PA-Desktop-Console-<version>-win-x64.exe`
  - 简体中文 assisted 安装流程；可选择安装目录，按所有用户安装，创建桌面与开始菜单快捷方式。
  - 支持应用内检查、下载、校验、安装并重启；后续更新沿用当前安装目录。
  - 同时提供 `latest.yml` 与 `.blockmap`，由 `electron-updater` 使用。
- **免安装版**：`PA-Desktop-Console-<version>-win-x64-portable.zip`，解压后运行 `PA Desktop Console.exe`；手动更新。
- 每个产物均提供同名 `.sha256` 文件。

> **0.0.8 更新方案变更**：0.0.6 / 0.0.7 的旧更新器无法可靠启动安装程序。0.0.8 起自动更新改用 **NSIS + electron-updater**。**0.0.6 / 0.0.7 用户需要手动安装一次 0.0.8**；安装 NSIS 版后，后续更新会自动沿用当前目录和安装版流程。
>
> **后续版本不再提供 MSI**：请使用 NSIS 自动更新安装包或免安装便携版。

体积优化：发布包仅保留 Electron 的 `zh-CN` 与 `en-US` 语言资源，Windows 便携包使用最高压缩级别重新打包；相较早期版本可减少语言资源占用（完整安装仍需 Electron 运行时）。

说明：

- 发布包未做代码签名，Windows SmartScreen 可能提示“未知发布者”。
- NSIS 自动更新版支持应用内检查、下载、安装并重启；便携版为手动安装包（见“应用更新”）。
- 设置页提供“默认启动风格”（原生 / 经典，下次启动生效）与“首页展示”自定义；快捷入口可从全部 120 个配置页面中搜索选择，数据概览卡片可单独开关；卡片布局使用双列瀑布流，避免不同高度卡片留出空白。
- 首次连接默认不校验自签名证书；生产环境应为设备安装受信任证书后开启证书校验。
- 详情与校验值见对应 Release Notes。

## 安全模型

- 渲染进程启用 `nodeIntegration: false`、`contextIsolation: true`、`sandbox: true`，仅通过预加载脚本暴露受控 IPC。
- 生产渲染页启用严格 CSP，渲染进程不直接访问网络；API 请求均在主进程完成。
- 管理员登录密码默认不写入磁盘；API Key、可选 SSH 凭据、可选 Web UI 账号密码与可选代理密码使用 Electron `safeStorage` 加密后保存在当前用户目录。Web UI 账号密码仅在主进程中解密用于登录页填充。
- 常用命令以明文保存，界面中提示不要写入敏感信息。
- 原版 Web UI 使用按设备持久化的会话与缓存，仅允许导航到当前设备地址，并按配置进入代理。
- 更新仅从 GitHub Releases 获取，由 `electron-updater` 按 `latest.yml` 中的 SHA-512 校验；CI 与发布工作流在打包前运行敏感信息扫描。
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
npm run build:win    # 生成 Windows NSIS 安装包
npm run check:secrets # 上传前敏感信息扫描
```

- 持续集成：`.github/workflows/ci.yml`，执行敏感信息扫描、类型检查、单元测试与构建，并在 Windows 上验证 NSIS 安装包可成功生成。
- 发布：推送 `v<version>` 标签触发 `.github/workflows/release.yml`；工作流审计敏感信息、运行测试、构建 NSIS 与免安装 zip，并发布 Release。不再生成 MSI 或 `manual-v<version>` pre-release。
- 每个版本发布前必须同步更新 README 的功能、下载方式、当前版本与安全模型说明。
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
│  │  ├─ updater.ts          electron-updater / NSIS 自动更新与手动版检测
│  │  ├─ panosMappers.ts     XML ↔ 数据模型、未知字段保留
│  │  ├─ extraConfig.ts      扩展配置区块、设备设置与日志
│  │  ├─ webUi.ts            内嵌原版 Web UI（含会话代理）
│  │  ├─ sshManager.ts       SSH 会话、主机指纹、PTY 与代理隧道
│  │  ├─ store.ts            配置、密钥、代理、缓存、命令与活动记录
│  │  └─ validation.ts       输入校验
│  ├─ preload/               contextBridge 安全桥接
│  ├─ renderer/              React 19 + TypeScript 界面
│  │  ├─ components/         PanosShell、终端、代理/更新卡片、表单等
│  │  ├─ pages/              对象、策略、逐页 WebUI 配置、日志、API 工具等页面
│  │  ├─ assets/panos-schema.json / panos-schema-zh.json：WebUI 配置 schema 与官方中文标签
│  │  ├─ assets/webui-config-tree.json / webui-config-pages.json：WebUI 菜单与逐页映射
│  │  └─ lib/locales/en.json 英文本地化目录
│  └─ shared/                共享类型、IPC 桥接、配置区块元数据
├─ tests/                    单元测试
├─ scripts/                  测试入口、敏感信息扫描、发布说明与集成脚本
├─ build/                    应用图标（PNG / ICO）
├─ docs/                     功能覆盖矩阵与 WebUI 逐页映射清单（docs/webui-pages）
└─ .github/workflows/        CI 与 Release 工作流
```

## 版本与许可

- 当前版本：`0.0.13`。
- 采用 [GPL-3.0-only](LICENSE) 许可。
- 变更记录见 [CHANGELOG.md](CHANGELOG.md)，安全问题报告方式见 [SECURITY.md](SECURITY.md)。
