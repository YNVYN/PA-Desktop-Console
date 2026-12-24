# PAN-OS 版本兼容与 API 功能门控

应用在登录或连接设备后读取 `show system info` 返回的 `sw-version`，并以此决定已完成的配置项中哪些 API 功能可以显示。版本读取失败时不隐藏功能，避免设备信息暂未返回时页面闪烁。

## 支持的版本

- **10.1**
- **11.1**
- **12.1**
- **12.2**

版本比较按 `major.minor.patch` 进行，可识别 `11.1.4-h4` 这类 hotfix 后缀。10.1、11.1、12.1、12.2 的其余普通版本不受影响；其他 minor 版本仍按相同的最小版本规则判断，不会因为版本号未知而误用旧功能。

## 已接入的门控

只对已经完成图形化编辑的配置项接入版本门控，不新增配置项。

| 功能 | 最小 PAN-OS | 原生 | 经典 | 证据 |
| --- | --- | --- | --- | --- |
| IPSec 传输模式（Tunnel/Transport 选择） | 11.0.0 | 模式卡片隐藏 Transport | 模式单选隐藏 Transport | 11.0 “IPSec Transport Mode” |
| 持久动态 IP 和端口（按 NAT 规则） | 11.1.1 | 源转换类型隐藏 Persistent DIPP | 源转换类型隐藏 Persistent DIPP | 11.1 “Per Policy Persistent DIPP” |
| 传输模式代理 ID（IPSec Proxy IDs） | 11.1.5 | 原生无代理 ID 编辑入口 | 传输模式下隐藏“代理 ID”页签 | 11.1 “Support for Proxy ID in IPSec Transport Mode” |

当设备版本低于最小版本时：

- 新建条目不会显示对应选项。
- 已存在的配置值会保留在原节点中，页面不主动删除或改写，并显示当前版本不可编辑的说明。
- 经典模式已打开的“代理 ID”页签会回落到“常规”页签。

## 说明

- 10.1.6 引入了全局的 Persistent NAT for DIPP；本应用目前编辑的是 NAT 规则内的源转换类型，因此按 11.1.1 判断。
- 10.1 开启的版本门控不影响其他完成项（安全策略、NAT 基本选项、接口、Zone、虚拟路由器、DHCP、DNS Proxy、GlobalProtect、证书、IPSec 手动密钥/自动密钥等）。
- 11.0 的 PPPoE 子接口、DHCPv6 前缀委派、Web Proxy、PoE 等未在当前应用中实现，因此未加入界面。
- 11.1 的 PPPoEv6、IKE 网关动态 IPv6、NPTv6 动态前缀等未在当前应用中作为独立编辑项实现；现有页面只保留读取到的配置，未加入新的界面。
- 12.1 的 NAT DIPP 地址池容量、GRE over Cellular、DNS Rewrite 条件检查等属于容量或新增字段，不改变本页现有字段；本页未加入新的 12.1 专属字段。
- 12.2 使用同一套最小版本比较规则；12.2 的专属新增项尚未进入本应用。

## IKE 网关

IKE 网关已有原生与经典专用图形界面（网络 > 网络配置文件 > IKE 网关），支持对端类型（静态 IP / 动态 FQDN / 对端拨入）、IPv6、本地接口/地址、Peer/Local ID、PSK 或证书认证、IKEv1/IKEv2、加密配置文件、交换模式、NAT-T、DPD、被动模式和分片等。

11.1.5 的“IKE Gateway with Dynamic IPv6 Address Assignment”是允许 IKE 网关使用动态获取的 IPv6 接口地址；当前 IKE 网关页面没有新增该动态地址专用控件，因此未额外加入版本隐藏项。静态 IPv6 IKE 网关在 10.1 及更高版本可用。

## 证据来源

- PAN-OS 11.0 Networking Features：IPSec Transport Mode、DHCPv6 Prefix Delegation、Web Proxy、Persistent NAT for DIPP。
- PAN-OS 11.1 Networking Features：Per Policy Persistent DIPP、Support for Proxy ID in IPSec Transport Mode、PPPoE Client for IPv6、IKE Gateway with Dynamic IPv6 Address Assignment。
- PAN-OS 12.1 Networking Features：DNS Rewrite with Condition Check、GRE Tunnel over a Cellular Interface、NAT DIPP 容量扩展等。
- PAN-OS 10.1 Networking Features：Persistent NAT for DIPP 自 10.1.6 起的全局能力。
