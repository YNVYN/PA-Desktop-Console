# 功能覆盖矩阵

本页列出 PA Console 对 PAN-OS 官方 XML API 和小型原生界面的覆盖情况。测试设备为 PAN-OS 11.1.4（PA-VM，单 vsys）。

## 官方 XML API 请求类型

| 请求类型 | 覆盖 | 入口 | 说明 |
| --- | --- | --- | --- |
| `keygen` | 已实现 | 登录页（账号密码） | 登录时换取 API Key；不提供独立的密钥生成表单 |
| `config` | 已实现 | API 工作台、原生配置页 | 所有官方配置动作，见下表 |
| `commit` | 已实现 | 提交页 | 完整提交、强制提交、`action=partial`（共享对象/设备与网络排除、管理员部分提交） |
| `op` | 已实现 | API 工作台 | 发送任意 `show` / `request` 运行命令 |
| `log` | 已实现 | 日志查询页 | 18 种日志类型；`query`、`nlogs`、`skip`、`dir`；自动轮询异步任务 |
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
| 对象 | 地址、地址组、服务、服务组、标签、应用程序、应用程序组、外部动态列表 | 列表、搜索、分页、新建、编辑、删除 |
| 策略 | 安全策略、NAT 策略 | 完整表单、校验、新建、编辑、删除、排序 |
| 网络 | 区域、以太网接口、回环接口、隧道接口、虚拟路由器、静态路由 | 搜索、分页、新建、编辑、删除；静态路由按虚拟路由器筛选 |
| 设备 | 设备设置 | 主机名、DNS 域名、时区、登录横幅、主/备 DNS、主/备 NTP |
| 监控 | 日志查询 | 全部日志类型、条件、条数、跳过条数、排序方向、详情面板 |
| 系统 | 提交、操作记录、PA Console 设置、SSH 终端、API 工作台、API 工具 | 提交/部分提交、本地历史、凭据与缓存、SSH、完整 API 能力 |

其余 Web UI 配置项通过原生 **全部配置（Schema）** 页面覆盖：该页面由 WebUI 配置 schema 自动生成表单，支持全部非隐藏节点、数组条目、成员列表、choice/union 字段、搜索、敏感字段保护与合并保存。也可通过 **原版 Web UI** 使用完整表单，或通过 **API 工作台** 直接读写 XPath。经典风格仅改变界面组织与视觉，不改变 API 数据源。

### 全部配置页

| 项目 | 说明 |
| --- | --- |
| Schema 来源 | WebUI 配置 schema 快照（`panos-schema.json`，PA-VM / 11.1.4），过滤 hidden/internal 节点 |
| 上下文 | 设备设置、网络、虚拟系统、共享配置、管理配置 |
| 节点类型 | sequence 表单、array 条目/成员列表、choice 分支、union 字段 |
| 字段类型 | bool、enum、rangedint、float、string、ipspec、iprange/rangelist 等 |
| 写入 | 保存前重新读取并合并，保留未显示/未知/未编辑敏感字段；只写候选配置 |
| 安全 | 加密、密码、密钥、哈希字段不回显；写前确认；不自动提交 |

## 语言与术语

- 界面支持简体中文与 English。
- 字段和导航术语优先取自 PAN-OS Web UI 官方语言包中的中文与英文条目。
- 应用自有说明文案以简短、明确为原则。

## 客户端能力

| 能力 | 说明 |
| --- | --- |
| 网络代理 | HTTP、HTTPS、SOCKS5；按 API、SSH、Web UI、应用更新分别启用 |
| 应用更新 | GitHub Releases 检查、自动检查开关、并发分段下载、SHA-256 校验、安装并重启 |
| 原生侧栏 | 按 Web UI 分类组织，大类与子类可折叠 |
- 动态消息和活动记录中的标题值会一并本地化。
