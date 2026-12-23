# PA Desktop Console v0.0.6 预览与验收要点

> 状态：本地改动，**尚未 commit、未推送、未创建 tag**。按约定先展示截图和验证结果，等待确认后再提交和发布。

## 本轮重点

### 1. 逐页图形化配置
已将高频对象/策略改为对象专用图形化页面：

- **接口**：6 类接口标签，按槽位/编号自动生成接口名，模式卡片，IPv4 地址列表、MTU、注释，复制到下一空闲槽位。
- **安全域**：类型卡片、按类型筛选的接口成员勾选、用户/设备识别开关。
- **虚拟路由器**：接口成员、IPv4 静态路由快速添加、内联表格、批量粘贴导入；不再逐条打开卡片。
- **安全策略 / 默认规则**：Security 规则表格与规则表单；默认规则固定两条内置规则，可改动作与日志，不可增删。
- **安全配置文件**：文件传送阻止、WildFire 分析、安全配置文件组、URL 过滤、数据过滤、DoS 保护。
- **计划**：每周/每天/非重复日期范围，图形化时间选择与多时间段。
- **区域**：经纬度与地址成员列表。
- **应用程序组**：常用应用、已有自定义应用与过滤器多选，支持输入其他内置应用名。
- **外部动态列表**：IP/域名/URL/IMSI/IMEI/预定义类型、源 URL 与刷新频率、子域名展开、复制。
- **防病毒**：抓包/Hold 模式，解码器与应用例外的防病毒及 WildFire 动作，复制。
- **SCTP 保护**：安全开关检测与一键启用，Chunk 校验动作、多宿主、关联日志与 PPID 规则。
- **漏洞保护**：云内联分析、例外规则卡片（威胁/CVE/主机/多级严重程度/动作/抓包/封禁 IP）。
- **防间谍软件**：例外规则卡片、白名单域名、Sinkhole 地址、DNS 记录类型动作与云内联分析。
- **移动网络保护（GTP）**：GTP 安全开关、GTPv1/v2/GTP-U/5G/PFCP 检查、IMSI/APN/RAT 过滤、UEIP 关联与互斥校验、隧道限制。
- **虚拟线路**：仅显示 Virtual Wire 模式接口对，VLAN 标签范围校验、组播防火墙、链路状态透传与复制。
- **VLAN**：Layer2 接口成员多选、已有 VLAN 虚拟接口下拉、静态 MAC 绑定与复制。
- **IKE 加密 / IPSec 加密**：算法多选、DH/PFS 组、生命周期单位与重新认证倍数、固定大小限制。
- **BFD**：主动/被动模式、发送/接收间隔、检测倍数、Hold 时间与多跳 TTL 校验。
- **IKE 网关**：对端静态 IP/FQDN/动态、本地接口、身份标识、PSK/证书认证、IKE 版本/加密配置文件与 NAT-T。
- **IPSec 隧道**：隧道/传输模式、隧道接口/IKE 网关/加密配置、反重放与 TOS/GRE、隧道监控与目标 IP。
- **GlobalProtect 网关**：本地接口/TLS、客户端认证条目、远程用户隧道（IP 池、DNS、用户/系统匹配）；选择远程用户隧道时自动创建缺失的 GP 网关隧道绑定。
- **GlobalProtect 门户**：本地接口/TLS、客户端认证条目、门户页面与 TLS 日志开关。
- **路由定时器配置文件**：OSPF/OSPFv3 全局与接口定时器、RIPv2 定时器、PIM/IGMP 定时器、BGP 计时器页签；其余 scope 复用通用列表。
- **监视器（隧道监控）**：探测间隔、失败阈值与等待恢复/故障切换动作。
- **逻辑路由器**：default VRF 与成员接口多选；保留高级路由协议字段。
- **GRE 隧道**：隧道/本地接口、对端 IP、TTL、TOS/ERSPAN、Keep-Alive 与列表行内禁用。
- **禁用交互统一**：所有条目禁用操作移至列表/选项页行内电源按钮，编辑表单不再包含禁用开关；通用 schema 条目同样支持（GRE 隧道等）。
- **经典模式 WebUI 对齐（进行中）**：此前仅是经典外壳 + CSS 换皮（仍复用原生页面）；现开始建立独立 WebUI 渲染层，IPSec 隧道页已改为独立 WebUI 页签/工具栏/表格 + 居中常规/高级对话框，其余优先页面仍待迁移。
- **所有可新增条目均支持复制**：自动生成 `名称-copy`、`名称-copy-2`…，覆盖专用页、旧对象/策略页、通用列表和通用嵌套数组。
- **通用表单清理**：移除主界面 XPath、原始字段 key、`action=set` 等 API 展示，新建名称按 schema 做格式校验。

仍由 schema 表单驱动、尚未做对象专属交互的页面见 [docs/webui-graphical-pages.md](../docs/webui-graphical-pages.md)；这些页面已具备清理后的表单、搜索、分页、编辑、删除与复制。

### 2. 六项问题的修复
- SSH 终端完整占满页面剩余高度，不再只显示上半部分（`17-ssh-terminal-height.png`）。
- 应用更新：检查后手动点击“下载更新”；显示进度与已下载大小；可“取消下载”；完成后校验 SHA-256 并显示“安装并重启”（`21`–`24` 截图）。
- 更新安装把当前应用目录作为 `APPLICATIONFOLDER` 传给 MSI，保留原安装目录。
- 操作记录摘要强制换行，长 XPath/摘要不再覆盖状态与设备列（`18-activity-overflow.png`）。
- 多级导航标题统一样式与悬停，不再出现突兀的层级跳变（`19-nested-navigation.png`）。
- MSI 目录“浏览”：使用 WiX 标准 `BrowseDlg`，并为所有自定义 `Publish` 事件写入显式条件；Windows Installer 不会把空白 ControlEvent 条件当作永远为真，补条件后避免 BrowseDlg 打开时 `_BrowseProperty` 未设置导致的 2819。

## 真机验证（192.168.13.94）

所有临时对象均在验证后删除，设备候选配置已恢复测试前状态：

- 接口：创建 `ethernet1/1` 并配置 IPv4/MTU/注释 → 保存 → 编辑回显 → 删除。
- 安全域：`zone-v06-test` 创建、开启用户识别、保存、删除。
- 虚拟路由器：临时 VR + 快速添加 2 条与批量导入 3 条静态路由 → 保存 → 删除。
- 默认规则：开启 `intrazone-default` 会话开始日志 → 保存覆盖 → 删除覆盖恢复。
- 文件传送阻止：`fb-v06-test`（`any × exe` 双向阻止）创建、保存、删除。
- WildFire 分析：`wf-v06-test`（`any × pdf` 双向公有云）创建、保存、删除。
- 安全配置文件组：临时数据源 + `pg-v06-test` 引用成组、回显、删除。
- URL 过滤：`url-v06-test` 应用安全基线（6 类阻止）+ 强制安全搜索、保存、回显、删除。
- 数据过滤：`df-v06-test` 引用临时数据对象并添加规则、保存、删除。
- DoS 保护：`dos-v06-test` 启用 TCP SYN + UDP 泛洪、保存、回显、删除。
- 计划：`sched-v06-test` 工作日 09:00–17:00、复制为 `-copy`、清理。
- 区域：`region-v06-test`（31.23, 121.47 + 地址成员）、复制为 `-copy`、清理。
- 复制：地址对象、通用区域列表、URL 过滤专用页分别验证复制成功。

## 自动化与构建检查

- TypeScript 类型检查通过。
- 单元测试 **67/67** 通过（新增复制名称生成、更新安装参数测试）。
- Web 资源构建通过。
- i18n 检查缺失 0。
- 敏感信息扫描通过（294 个文本文件检查、134 个二进制文件跳过）。
- 本地 Windows MSI 已用 WiX + Wine 构建：`release/PA-Desktop-Console-0.0.6-win-x64.msi`（约 349 MB，未提交，发布仍由 GitHub Actions 生成）。

## 截图索引

| 编号 | 内容 |
| --- | --- |
| 01–02 | 接口新增（自动命名、模式）与接口编辑（IPv4/MTU/注释） |
| 03 | 安全域编辑（类型、成员、识别开关） |
| 04–05 | 虚拟路由器高效静态路由表与批量粘贴导入 |
| 06 | 安全策略列表 |
| 07 | 默认规则页面 |
| 08 | 文件传送阻止配置文件编辑 |
| 09 | URL 过滤配置文件编辑 |
| 10 | 安全配置文件组编辑 |
| 11 | 数据过滤配置文件编辑 |
| 12 | DoS 保护配置文件编辑 |
| 13 | 计划编辑（每周/时间选择） |
| 14 | 区域编辑（经纬度/地址成员） |
| 15 | 复制地址对象与 toast 反馈 |
| 16 | 通用新建表单的名称格式校验 |
| 17 | SSH 终端完整高度 |
| 18 | 操作记录长摘要换行 |
| 19 | 多级导航嵌套样式 |
| 20 | 服务专用页面 |
| 21–24 | 应用更新：可下载 / 下载中 / 取消后 / 就绪可安装 |
| 25 | 应用程序组编辑（成员多选） |
| 26 | 外部动态列表编辑（类型、源地址、刷新频率） |
| 27 | 防病毒配置文件编辑（解码器/应用例外与动作） |
| 28 | SCTP 保护配置文件编辑（检查、日志、PPID 规则） |
| 29 | 漏洞保护配置文件编辑（规则卡片与动作） |
| 30 | 防间谍软件配置文件编辑（规则、白名单、Sinkhole、记录类型） |
| 31 | 移动网络保护（GTP）配置文件编辑（检查、过滤、关联、隧道限制） |
| 32 | 虚拟线路编辑（接口对、VLAN 标签、组播/链路状态） |
| 33 | VLAN 编辑（Layer2 成员、虚拟接口、静态 MAC） |
| 34 | IKE 加密配置文件编辑（算法、DH 组、生命周期） |
| 35 | IPSec 加密配置文件编辑（ESP/AH、PFS、生命周期大小） |
| 36 | BFD 配置文件编辑（模式、定时器、多跳 TTL） |
| 37 | IKE 网关编辑（对端/本地、身份标识、认证、协议） |
| 38 | IPSec 隧道编辑（接口/网关/加密、选项、监控） |
| 39 | IKE 网关列表禁用状态与行内启用按钮 |
| 40 | 通用列表条目禁用与启用操作 |
| 41 | GlobalProtect 网关编辑（本地地址/TLS、客户端认证、用户隧道配置） |
| 42 | GlobalProtect 门户编辑（本地地址/TLS、客户端认证、页面与日志） |
| 43 | 经典模式 IKE 网关列表（WebUI 风格页签与侧栏） |
| 44 | 经典模式 IKE 网关新建抽屉（灰渐变标题栏与紧凑表单） |
| 45 | OSPF 全局定时器配置文件编辑（页签与范围提示） |
| 46 | 监视器配置文件编辑（探测间隔、阈值与动作） |
| 47 | 逻辑路由器编辑（default VRF、成员接口多选） |
| 48 | GRE 隧道编辑（接口/对端、TTL、Keep-Alive） |
| 49 | 经典模式独立 WebUI：IPSec 隧道列表 |
| 50 | 经典模式独立 WebUI：IPSec 隧道编辑对话框（高级页签） |
| 51 | 经典模式独立 WebUI：IKE 网关列表 |
| 52 | 经典模式独立 WebUI：IKE 网关编辑对话框（高级页签） |
| 53 | 经典模式独立 WebUI：GlobalProtect 门户列表 |
| 54 | 经典模式独立 WebUI：GlobalProtect 门户编辑对话框（客户端认证页签） |
| 55 | 经典模式独立 WebUI：GlobalProtect 网关列表 |
| 56 | 经典模式独立 WebUI：GlobalProtect 网关编辑对话框（远程用户隧道配置页签） |
| 57 | 经典模式独立 WebUI：BFD 配置文件列表 |
| 58 | 经典模式独立 WebUI：BFD 配置文件编辑对话框 |
| 59 | 经典模式独立 WebUI：逻辑路由器列表 |
| 60 | 经典模式独立 WebUI：逻辑路由器编辑对话框（接口页签） |
| 61 | 经典模式独立 WebUI：路由定时器列表 |
| 62 | 经典模式独立 WebUI：路由定时器编辑对话框 |
| 63 | 经典模式独立 WebUI：GRE 隧道列表 |
| 64 | 经典模式独立 WebUI：GRE 隧道编辑对话框（选项页签） |
| 65 | 经典模式独立 WebUI：安全域列表 |
| 66 | 经典模式独立 WebUI：安全域编辑对话框（高级页签） |
| 67 | 经典模式独立 WebUI：接口列表（以太网页签） |
| 68 | 经典模式独立 WebUI：接口编辑对话框（IPv4 页签） |
| 69 | 经典模式 v2（按真实 WebUI 重建）：IPSec 隧道空列表 |
| 70 | 经典模式 v2：IPSec 隧道列表（含测试行） |
| 71 | 经典模式 v2：IPSec 隧道编辑弹窗（高级选项就地展开） |
| 72 | 经典模式 v2：IPSec 隧道代理 ID 子网格 |
| 73 | 经典模式 v2：IKE 网关空列表（分组表头） |
| 74 | 经典模式 v2：IKE 网关列表（含测试行） |
| 75 | 经典模式 v2：IKE 网关编辑弹窗（常规页签） |
| 76 | 经典模式 v2：IKE 网关编辑弹窗（高级选项页签） |
| 77 | 经典模式 v2：BFD Profile 列表（含测试行） |
| 78 | 经典模式 v2：BFD Profile 编辑弹窗 |
| 79 | 经典模式 v2：GRE 隧道列表（含测试行） |
| 80 | 经典模式 v2：GRE 隧道编辑弹窗 |
| 81 | 经典模式 v2：GlobalProtect 门户空列表 |
| 82 | 经典模式 v2：GlobalProtect 门户列表（含测试行） |
| 83 | 经典模式 v2：GP 门户弹窗 General（垂直页签） |
| 84 | 经典模式 v2：GP 门户弹窗 Authentication（客户端认证网格） |
| 85 | 经典模式 v2：GP 网关列表（含测试行） |
| 86 | 经典模式 v2：GP 网关弹窗 General（垂直页签） |
| 87 | 经典模式 v2：GP 网关弹窗 Agent（隧道接口与远程用户隧道配置） |
| 88 | 经典模式 v2：安全域空列表 |
| 89 | 经典模式 v2：安全域列表（含测试行，17 列分组表头） |
| 90 | 经典模式 v2：安全域双栏弹窗（ACL/Pre-NAT） |
| 91 | 经典模式 v2：逻辑路由器列表（含测试行） |
| 92 | 经典模式 v2：逻辑路由器 Interfaces 页签（无真实基线，按 WebUI 约定推断） |
| 93 | 经典模式 v2：接口列表（13 列，含测试行） |
| 94 | 经典模式 v2：接口弹窗 Advanced（IPv4/MTU） |
| 95 | 经典模式 v2：OSPF 定时器列表（含测试行） |
| 96 | 经典模式 v2：OSPF 定时器弹窗 |
| 97 | 经典通用页：Objects > Regions 列表（schema 通用表单前的 CwKit 网格） |
| 98 | 经典通用页：Region 编辑入口（CwDialog 内嵌 schema 表单） |
| 99 | 经典通用页：Policies > Security（安全/默认规则作用域） |
| 100 | Addresses v2 列表（含测试行） |
| 101 | Addresses v2 弹窗（Type + 地址 + Tags） |
| 102 | Address Groups v2 列表（含测试行） |
| 103 | Address Groups v2 弹窗（静态组成员 Browse/Add/Delete） |
| 104 | Service Groups v2 列表（含测试行） |
| 105 | Service Groups v2 弹窗（Services Add/Delete + Tags） |
| 106 | Services v2 列表（含测试行） |
| 107 | Services v2 弹窗（Protocol/Ports/Session Timeout） |
| 108 | Tags v2 列表（含测试行） |
| 109 | Tags v2 弹窗（Color 颜色下拉） |
| 110 | Application Groups v2 列表（含测试行） |
| 111 | Application Groups v2 弹窗（成员 Browse/Add/Delete） |
| 112 | 经典通用页多列：Network > Virtual Wires（schema 派生 3 列 + 配置摘要） |
| 113 | Dynamic User Groups v2 列表（含测试行） |
| 114 | Dynamic User Groups v2 弹窗（Match + Add Match Criteria） |
| 115 | Regions v2 列表（含测试行） |
| 116 | Regions v2 弹窗（坐标 + IP 列表，弹窗按 schema 推断） |
| 117 | Schedules v2 列表（含测试行） |
| 118 | Schedules v2 弹窗（Daily 时间范围） |
| 119 | External Dynamic Lists v2 列表（含测试行） |
| 120 | EDL v2 弹窗（列表条目与例外页签） |
| 121 | Security Profile Groups v2 列表（换行表头） |
| 122 | Security Profile Groups v2 弹窗（7 个配置文件下拉） |
| 123 | Security Policy v2 列表（自定义规则 + 默认规则） |
| 124 | Security Policy v2 弹窗（Source 页签 Tag 输入） |
| 125 | NAT Policy v2 列表（含测试行） |
| 126 | NAT Policy v2 弹窗（Translated Packet 页签） |
| 127 | QoS Policy v2 列表（含测试行） |
| 128 | QoS Policy v2 弹窗（Other Settings 页签） |
| 129 | PBF Policy v2 列表（含测试行） |
| 130 | PBF Policy v2 弹窗（Forwarding 页签） |
| 131 | Application Override v2 列表（含测试行） |
| 132 | Application Override v2 弹窗（协议/应用程序页签） |
| 133 | HIP Profiles v2 列表（含测试行） |
| 134 | HIP Profiles v2 弹窗（Match + Add Match Criteria） |
| 135 | Log Forwarding v2 列表（含测试行） |
| 136 | Log Forwarding v2 弹窗（match 列表） |
| 137 | Authentication Policy v2 列表（含测试行） |
| 138 | Authentication Policy v2 弹窗（Actions 页签） |
| 139 | Tunnel Inspection v2 列表（含测试行） |
| 140 | Tunnel Inspection v2 弹窗（Inspection/Tunnel ID） |
| 141 | File Blocking v2 列表（含测试行） |
| 142 | File Blocking v2 弹窗（规则表） |
| 143 | WildFire Analysis v2 列表（含测试行） |
| 144 | WildFire Analysis v2 弹窗（规则/云内联） |
| 145 | Data Filtering v2 列表（含测试行） |
| 146 | Data Filtering v2 弹窗（规则表） |
| 147 | Decryption Policy v2 列表（含测试行） |
| 148 | Decryption Policy v2 弹窗（Options 页签） |
| 149 | DoS Protection v2 列表（含测试行） |
| 150 | DoS Protection v2 弹窗（Option/Protection 页签） |
| 151 | Authentication Enforcement v2 列表（含测试行） |
| 152 | Authentication Enforcement v2 弹窗 |
| 153 | URL Category v2 列表（含测试行） |
| 154 | URL Category v2 弹窗 |
| 155 | Syslog Server Profile v2 列表（含测试行） |
| 156 | Syslog Server Profile v2 弹窗（自定义日志格式） |
| 157 | Authentication Sequence v2 列表（含测试行） |
| 158 | Authentication Sequence v2 弹窗 |
| 159 | Password Profile v2 列表（含测试行） |
| 160 | Password Profile v2 弹窗 |
| 161 | Local User Group v2 列表（含测试行） |
| 162 | Local User Group v2 弹窗 |
| 163 | Email Server Profile v2 列表（含测试行） |
| 164 | Email Server Profile v2 弹窗 |
| 165 | HTTP Server Profile v2 列表（含测试行） |
| 166 | HTTP Server Profile v2 弹窗 |
| 167 | SNMP Trap Server Profile v2 列表（含测试行） |
| 168 | SNMP Trap Server Profile v2 弹窗 |
| 169 | Netflow Server Profile v2 列表（含测试行） |
| 170 | Netflow Server Profile v2 弹窗 |
| 171 | SCP Server Profile v2 列表（含测试行） |
| 172 | SCP Server Profile v2 弹窗 |
| 173 | TACACS+ Server Profile v2 列表（含测试行） |
| 174 | TACACS+ Server Profile v2 弹窗 |
| 175 | RADIUS Server Profile v2 列表（含测试行） |
| 176 | RADIUS Server Profile v2 弹窗 |
| 177 | Kerberos Server Profile v2 列表（含测试行） |
| 178 | Kerberos Server Profile v2 弹窗 |
| 179 | Interface Management Profile v2 列表（含测试行） |
| 180 | Interface Management Profile v2 弹窗 |
| 181 | Monitor Profile v2 列表（含测试行） |
| 182 | Monitor Profile v2 弹窗 |
| 183 | BFD Profile v2 列表（含测试行） |
| 184 | BFD Profile v2 弹窗 |
| 185 | LDAP Server Profile v2 列表（含测试行） |
| 186 | LDAP Server Profile v2 弹窗 |
| 187 | LLDP Profile v2 列表（含测试行） |
| 188 | LLDP Profile v2 弹窗 |
| 189 | Data Patterns v2 列表（含测试行） |
| 190 | Data Patterns v2 弹窗 |

## 请确认

请确认上述截图与范围是否符合预期。确认后再执行：清理预览目录 → commit → push → 打 `v0.0.6` tag → 触发 GitHub Actions 发布 MSI / 便携版 / SHA-256。

真实 WebUI 基线截图见 `webui-reference/`（直接登录设备抓取，非提交产物）。
