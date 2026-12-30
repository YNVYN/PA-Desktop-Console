# 功能覆盖矩阵

本页列出 PA Desktop Console 对 PAN-OS 官方 XML API 和小型原生界面的覆盖情况。测试设备为 PAN-OS 11.1.4（PA-VM，单 vsys）。当前版本适配支持 PAN-OS 10.1、11.1、12.1、12.2；已完成配置项中的版本差异见 [panos-version-compatibility.md](panos-version-compatibility.md)。

## 官方 XML API 请求类型

| 请求类型 | 覆盖 | 入口 | 说明 |
| --- | --- | --- | --- |
| `keygen` | 已实现 | 登录页（账号密码） | 登录时换取 API Key；不提供独立的密钥生成表单 |
| `config` | 已实现 | API 工作台、原生配置页 | 所有官方配置动作，见下表 |
| `commit` | 已实现 | 提交页 | 完整提交、强制提交、`action=partial`（共享对象/设备与网络排除、管理员部分提交） |
| `op` | 已实现 | API 工作台 | 发送任意 `show` / `request` 运行命令 |
| `log` | 已实现 | 日志查询页、经典 Monitor 日志页 | 19 种日志类型（含隧道检测）；`query`、`nlogs`、`skip`、`dir`；自动轮询异步任务 |
| `report` | 已实现 | API 工具 → Reports / 经典风格 ACC | `dynamic`、`predefined`、`custom`；`period` 或 `starttime`/`endtime`、`topn`；自动等待异步任务 |
| `user-id` | 已实现 | API 工具 → User-ID | 直接发送 `<uid-message>` XML；可选 `vsys` |
| `version` | 已实现 | API 工具 → Version Info | 读取版本、型号与多 vsys 信息 |
| `import` | 已实现 | API 工具 → File Transfer | 原生文件选择、multipart 上传；自定义官方 `category` 与附加参数 |
| `export` | 已实现 | API 工具 → File Transfer | 原生保存位置选择；二进制下载；列表类响应直接展示；异步导出自动 `status` / `get` 轮询 |

未纳入：

- Panorama 专用的 `commit-all`、设备组/模板批量操作，以及 Panorama 端的 import batch upload/install 流程。
- User-ID 文件上传表单：官方接口的 XML `cmd` 形式已支持；可直接粘贴原本用于文件上传的 XML 内容。

## 配置 API 动作

| 动作 | 入口 | 说明 |
| --- | --- | --- |
| `show` / `get` | API 工作台 | 支持 `running=yes` 读取运行配置 |
| `complete` | API 工作台 | 按 XPath 读取可选子节点 |
| `set` / `edit` / `delete` | API 工作台、原生对象/策略/扩展配置页 | 写入候选配置 |
| `move` | API 工作台、策略列表 | `before` / `after` / `top` / `bottom` |
| `rename` / `clone` | API 工作台 | 按官方参数发送 |
| `override` | API 工作台 | 覆盖模板节点 |
| `multi-move` / `multi-clone` | API 工作台 | 发送完整的 `<selected-list>` / `<all-errors>` XML |

API 工作台还提供常用预设、XPath / XML 模板、原始响应展示与写入确认。

## 原生界面覆盖

| 类别 | 页面 | 能力 |
| --- | --- | --- |
| 概览 | 设备概览、待提交变更、设备信息 | 实时 API 数据与本地缓存 |
| 策略 | 10 个 WebUI 策略页（Security 含 Default Rules、NAT、QoS、PBF、Decryption、Tunnel Inspection、Application Override、Authentication、DoS Protection、SD-WAN） | 独立原生页；规则列表、进入规则全字段编辑、新增/删除；保存到候选配置 |
| 对象 | 37 个 WebUI 对象页（地址/地址组/区域/动态用户组/应用程序/应用程序组/应用程序过滤器/服务/服务组/标记/设备/GlobalProtect/Custom Objects/Security Profiles/Security Profile Groups/Log Forwarding/Authentication/Decryption Profile/SD-WAN/Schedules） | 地址、地址组、应用程序组、服务组复用精细页面；其余为 schema 生成的独立页面，标签页按 WebUI 分组 |
| 网络 | 36 个 WebUI 网络页（Interfaces 六个标签页、Zones、VLANs、Virtual Wires、Virtual Routers、Routing/Logical Routers/Routing Profiles 七类、IPSec/GRE Tunnels、DHCP、DNS Proxy、Proxy、GlobalProtect 五页、QoS、LLDP、Network Profiles 十页、SD-WAN Interface Profile） | 独立原生页；数组条目与全字段表单；BGP/OSPF/OSPFv3/RIPv2/Filters/Multicast 的页内标签拆分为作用域 |
| 设备 | 49 个 WebUI 设备页中 37 个配置页（Setup 34 个配置域、HA、密码配置档、管理员、管理角色、Authentication Profile/Sequence、User Identification、IoT DHCP 日志采集、Data Redistribution、VM 信息源、证书管理 7 页、Response Pages、Log Settings、Server Profiles 12 页、本地用户/用户组、Scheduled Log Export、Dynamic Updates、Master Key 自检等） | 独立原生页；Setup、User Identification 等复合页按 WebUI 标签拆分为多个作用域 |
| 不纳入配置的原生菜单 | Software、GlobalProtect Client、Plugins、VM-Series、OpenConfig、Licenses、Support、Policy Recommendation（IoT/SaaS）、Config Audit、Device Quarantine、Troubleshooting（12 页） | 运营/状态/诊断页面；无对应 XML 候选配置节点，保留原版 Web UI 或 API 工具入口 |
| 监控 | 日志查询、经典 Monitor 日志（仅日志） | 经典 Monitor 侧栏提供 14 种 XML API 支持的日志类型、WebUI 默认列、PAN-OS 原生查询与过滤器构建器、点击单元格/详情字段追加条件、字段显示/隐藏（按日志类型保存）、每页条数、分页和行首详情视图；警报/统一因公共 XML API 不支持而隐藏 |
| 工具 | 快捷操作、终端（SSH / 串口）、API 工作台、API 工具 | 快捷操作支持管理接口 IPv4/IPv6、时区、系统默认区域、主备 DNS/NTP、6 类 WebUI 更新计划，以及应用和威胁库/病毒库的检查、下载、安装与后台进度；安装内容可能自动提交候选配置，运行期间阻止切换设备或退出登录 |
| 系统 | 提交、操作记录、PA Desktop Console 设置 | 提交/部分提交、本地历史、凭据与缓存、完整 API 能力 |

WebUI 菜单共 132 个叶页面：120 个配置页中，117 个由 schema 生成专用原生页、3 个复用精细原生页；另有 12 个运营/状态页不纳入。导航按 WebUI 层级生成，三层子分类均可折叠；原“全部配置”单页已移除。平台运行时把各页面的作用域、标签与配置集合映射到具体 XPath。

快捷操作当前提供 WebUI 的 6 类更新计划（防病毒、应用和威胁、GlobalProtect 无客户端 VPN、GlobalProtect 数据文件、WildFire、WF-Private）以及应用和威胁库、病毒库的检查/下载/安装；其他动态更新类型和公共 API 未验证的操作不在本页提供。内容库进度保存在当前应用进程内，离开页面后仍会继续轮询并在返回时显示；退出应用后不会恢复轮询。内容安装可能自动提交候选配置，执行前会提示。

### 逐页 WebUI 映射

| 项目 | 说明 |
| --- | --- |
| 映射来源 | `docs/webui-pages/*.json`（WebUI 菜单叶 id、标题、路径、作用域、备注）；最终资源 `src/renderer/src/assets/webui-config-pages.json` |
| 菜单来源 | 实际 WebUI 侧栏树（`webui-config-tree.json`），中文标签取 PAN-OS zh_CN 官方语言包 |
| 页面数量 | 132 个叶页面：117 config、3 existing、12 exclude |
| 作用域 | 204 个；每个均校验 schema 路径、设备/vsys entry 限制、非 hidden/internal |
| 策略/日志直达 | 策略作用域直接定位 `rulebase.*.rules`，日志设置直接定位 `shared.log-settings.*.match-list`；等价/重复读取同一节点的页签合并为组合标签 |
| Schema 与中文 | `panos-schema.json`（PA-VM / 11.1.4 快照，14k+ 节点）；`panos-schema-zh.json` 使用官方中文语言包为字段标签/帮助与简单字段键提供中文 |
| 字段类型 | bool、enum、rangedint、float、string、ipspec、iprange/rangelist、sequence、array、choice、union |
| 写入 | 保存前重新读取并合并，保留未显示/未知/未编辑敏感字段；只写候选配置；不自动提交 |
| 安全 | 加密、密码、密钥、哈希字段不回显；写前确认 |
| 已知边界 | WebUI 脚本引用但当前 schema 不存在的节点（PoE/Cellular/Fail-open、部分 Setup/日志类型等）不定向生成无效表单；需更新对应版本 schema 后再生成 |

## 语言与术语

- 界面支持简体中文与 English。
- 字段和导航术语优先取自 PAN-OS Web UI 官方语言包中的中文与英文条目。
- 应用自有说明文案以简短、明确为原则。

## 客户端能力

| 能力 | 说明 |
| --- | --- |
| 网络代理 | HTTP、HTTPS、SOCKS5；按 API、SSH、Web UI、应用更新分别启用 |
| 应用更新 | GitHub Releases 检查、自动检查开关、electron-updater 下载与 SHA-512 校验、NSIS 安装并重启；便携版手动下载 |
| 原生侧栏 | 按 Web UI 分类组织，大类与子类可折叠 |
- 动态消息和活动记录中的标题值会一并本地化。
