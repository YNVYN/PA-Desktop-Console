import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, FileCog } from 'lucide-react'
import { useApp } from '../lib/app-context'
import {
  findWebUiPage,
  schemaPathToSteps,
  type WebUiConfigPage as WebUiConfigPageDef,
  type WebUiConfigScope
} from '../lib/webuiConfig'
import { Badge, Button, Notice, PageHeader } from '../components/ui'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import { InterfacesPage } from './InterfacesPage'
import { PbfPoliciesPage } from './PbfPoliciesPage'
import { ApplicationOverridePage } from './ApplicationOverridePage'
import { AuthenticationPolicyPage } from './AuthenticationPolicyPage'
import { DosProtectionPolicyPage } from './DosProtectionPolicyPage'
import { SdwanPolicyPage } from './SdwanPolicyPage'
import { TunnelInspectionPolicyPage } from './TunnelInspectionPolicyPage'
import { ZonesPage } from './ZonesPage'
import { NatPoliciesPage } from './NatPoliciesPage'
import { ServicesPage } from './ServicesPage'
import { TagsPage } from './TagsPage'
import { SecurityRulesPage } from './SecurityRulesPage'
import { VirtualRoutersPage } from './VirtualRoutersPage'
import { CertificateProfilesPage } from './CertificateProfilesPage'
import { OcspRespondersPage } from './OcspRespondersPage'
import { SslTlsProfilesPage } from './SslTlsProfilesPage'
import { CertificatesPage } from './CertificatesPage'
import { DhcpPage } from './DhcpPage'
import { DnsProxyPage } from './DnsProxyPage'
import { FileBlockingProfilesPage, WildfireAnalysisProfilesPage } from './SecurityProfileRulesPage'
import { SecurityProfileGroupsPage } from './SecurityProfileGroupsPage'
import { UrlFilteringProfilesPage } from './UrlFilteringProfilesPage'
import { SchedulesPage } from './SchedulesPage'
import { DataFilteringProfilesPage } from './DataFilteringProfilesPage'
import { DosProtectionProfilesPage } from './DosProtectionProfilesPage'
import { RegionsPage } from './RegionsPage'
import { ApplicationGroupsPage } from './ApplicationGroupsPage'
import { ExternalDynamicListsPage } from './ExternalDynamicListsPage'
import { AntivirusProfilesPage } from './AntivirusProfilesPage'
import { SctpProtectionProfilesPage } from './SctpProtectionProfilesPage'
import { VulnerabilityProtectionProfilesPage } from './VulnerabilityProtectionProfilesPage'
import { AntiSpywareProfilesPage } from './AntiSpywareProfilesPage'
import { GtpProtectionProfilesPage } from './GtpProtectionProfilesPage'
import { VirtualWiresPage } from './VirtualWiresPage'
import { VlansPage } from './VlansPage'
import { IkeCryptoProfilesPage, IpsecCryptoProfilesPage } from './CryptoProfilesPage'
import { BfdProfilesPage } from './BfdProfilesPage'
import { IkeGatewaysPage } from './IkeGatewaysPage'
import { IpsecTunnelsPage } from './IpsecTunnelsPage'
import { GlobalProtectGatewaysPage } from './GlobalProtectGatewaysPage'
import { GlobalProtectPortalsPage } from './GlobalProtectPortalsPage'
import { RoutingTimerProfilesPage } from './RoutingTimerProfilesPage'
import { TunnelMonitorProfilesPage } from './TunnelMonitorProfilesPage'
import { LogicalRoutersPage } from './LogicalRoutersPage'
import { GreTunnelsPage } from './GreTunnelsPage'
import './WebUiConfigPage.css'

interface WebUiConfigPageProps {
  pageId: string
}

interface ReadyScope {
  label: string
  schema: string
  steps: NonNullable<ReturnType<typeof schemaPathToSteps>>
  groupKey?: string
}

interface SetupTabGroup {
  key: string
  title: string
  titleZh: string
  match: (label: string) => boolean
}

/**
 * The PAN-OS Device > Setup WebUI groups its sub-pages under top-level tabs.
 * Keep the same grouping here instead of exposing one long flat tab list.
 */
const SETUP_TAB_GROUPS: SetupTabGroup[] = [
  {
    key: 'management',
    title: 'Management',
    titleZh: '管理',
    match: (label) =>
      /^(Management|General Settings|Authentication|Panorama|Service Route|SNMP Setup|SSH Profile|Secure Communication|Message and Banner|Password Complexity|AutoFocus|Logging Service|Edge Service Settings)/i.test(
        label
      )
  },
  {
    key: 'services',
    title: 'Services',
    titleZh: '服务',
    match: (label) => /^Services/i.test(label)
  },
  {
    key: 'telemetry',
    title: 'Telemetry',
    titleZh: '遥测',
    match: (label) => /^Telemetry/i.test(label)
  },
  {
    key: 'content-id',
    title: 'Content-ID',
    titleZh: '内容识别',
    match: (label) => /^Content-ID/i.test(label)
  },
  {
    key: 'wildfire',
    title: 'WildFire',
    titleZh: 'WildFire',
    match: (label) => /^WildFire/i.test(label)
  },
  {
    key: 'session',
    title: 'Session',
    titleZh: '会话',
    match: (label) =>
      /^(Session|TCP Settings|VPN Session Settings|Jumbo Frame|NAT|NAT64|IPv6 Rate Limit|SSL Decryption)/i.test(
        label
      )
  },
  {
    key: 'hsm',
    title: 'HSM',
    titleZh: 'HSM',
    match: (label) => /^HSM/i.test(label)
  },
  {
    key: 'ace',
    title: 'ACE',
    titleZh: 'ACE',
    match: (label) => /^ACE/i.test(label)
  }
]

function setupGroupKey(scope: WebUiConfigScope): string {
  const matched = SETUP_TAB_GROUPS.find((group) => group.match(scope.label))
  return matched?.key ?? 'management'
}

export function WebUiConfigPage(props: WebUiConfigPageProps): JSX.Element {
  if (props.pageId === 'network/interfaces') return <InterfacesPage />
  if (props.pageId === 'network/zones') return <ZonesPage />
  if (props.pageId === 'network/virtual-routers') return <VirtualRoutersPage />
  if (props.pageId === 'device/certificate-management/certificate-profile') return <CertificateProfilesPage />
  if (props.pageId === 'device/certificate-management/ocsp-responder') return <OcspRespondersPage />
  if (props.pageId === 'device/certificate-management/ssl-tls-service-profile') return <SslTlsProfilesPage />
  if (props.pageId === 'device/certificate-management/certificates') return <CertificatesPage />
  if (props.pageId === 'network/dhcp') return <DhcpPage />
  if (props.pageId === 'network/dns-proxy') return <DnsProxyPage />
  if (props.pageId === 'objects/security-profiles/file-blocking') return <FileBlockingProfilesPage />
  if (props.pageId === 'objects/security-profiles/wildfire-analysis') return <WildfireAnalysisProfilesPage />
  if (props.pageId === 'objects/security-profile-groups') return <SecurityProfileGroupsPage />
  if (props.pageId === 'objects/security-profiles/url-filtering') return <UrlFilteringProfilesPage />
  if (props.pageId === 'objects/schedules') return <SchedulesPage />
  if (props.pageId === 'objects/security-profiles/data-filtering') return <DataFilteringProfilesPage />
  if (props.pageId === 'objects/security-profiles/dos-protection') return <DosProtectionProfilesPage />
  if (props.pageId === 'objects/regions') return <RegionsPage />
  if (props.pageId === 'objects/application-groups') return <ApplicationGroupsPage />
  if (props.pageId === 'objects/dynamic-block-lists') return <ExternalDynamicListsPage />
  if (props.pageId === 'objects/security-profiles/antivirus') return <AntivirusProfilesPage />
  if (props.pageId === 'objects/security-profiles/sctp-protection') return <SctpProtectionProfilesPage />
  if (props.pageId === 'objects/security-profiles/vulnerability-protection') return <VulnerabilityProtectionProfilesPage />
  if (props.pageId === 'objects/security-profiles/anti-spyware') return <AntiSpywareProfilesPage />
  if (props.pageId === 'objects/security-profiles/gtp-protection') return <GtpProtectionProfilesPage />
  if (props.pageId === 'network/virtual-wires') return <VirtualWiresPage />
  if (props.pageId === 'network/vlans') return <VlansPage />
  if (props.pageId === 'network/network-profiles/ike-crypto') return <IkeCryptoProfilesPage />
  if (props.pageId === 'network/network-profiles/ipsec-crypto') return <IpsecCryptoProfilesPage />
  if (props.pageId === 'network/routing/routing-profiles/bfd') return <BfdProfilesPage />
  if (props.pageId === 'network/network-profiles/ike-gateways') return <IkeGatewaysPage />
  if (props.pageId === 'network/ipsec-tunnels') return <IpsecTunnelsPage />
  if (props.pageId === 'network/global-protect/gateways') return <GlobalProtectGatewaysPage />
  if (props.pageId === 'network/global-protect/portals') return <GlobalProtectPortalsPage />
  if (['network/routing/routing-profiles/ospf', 'network/routing/routing-profiles/ospfv3', 'network/routing/routing-profiles/ripv2', 'network/routing/routing-profiles/multicast', 'network/routing/routing-profiles/bgp'].includes(props.pageId)) return <RoutingTimerProfilesPage pageId={props.pageId} />
  if (props.pageId === 'network/network-profiles/tunnel-monitor') return <TunnelMonitorProfilesPage />
  if (props.pageId === 'network/routing/logical-routers') return <LogicalRoutersPage />
  if (props.pageId === 'network/gre-tunnels') return <GreTunnelsPage />
  if (props.pageId === 'objects/services') return <ServicesPage />
  if (props.pageId === 'objects/tags') return <TagsPage />
  if (props.pageId === 'policies/nat-rulebase') return <NatPoliciesPage />
  if (props.pageId === 'policies/security-rulebase') return <SecurityRulesPage />
  if (props.pageId === 'policies/pbf-rulebase') return <PbfPoliciesPage />
  if (props.pageId === 'policies/application-override-rulebase') return <ApplicationOverridePage />
  if (props.pageId === 'policies/authentication-rulebase') return <AuthenticationPolicyPage />
  if (props.pageId === 'policies/dos-rulebase') return <DosProtectionPolicyPage />
  if (props.pageId === 'policies/sdwan-rulebase') return <SdwanPolicyPage />
  if (props.pageId === 'policies/tunnel-inspect-rulebase') return <TunnelInspectionPolicyPage />
  return <GenericWebUiConfigPage {...props} />
}

function GenericWebUiConfigPage({ pageId }: WebUiConfigPageProps): JSX.Element {
  const { session, language, navigate, offline } = useApp()
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const page: WebUiConfigPageDef | undefined = useMemo(() => findWebUiPage(pageId), [pageId])
  const [selected, setSelected] = useState(0)
  const [selectedGroup, setSelectedGroup] = useState('management')

  useEffect(() => {
    setSelected(0)
    setSelectedGroup('management')
  }, [pageId])

  const scopes = useMemo<ReadyScope[]>(() => {
    if (!page || page.handling !== 'config' || !page.scopes) return []
    const ready: ReadyScope[] = []
    for (const scope of page.scopes) {
      const steps = schemaPathToSteps(scope.schema, vsys)
      if (!steps) continue
      ready.push({
        label: language === 'en' ? scope.label : scope.labelZh || scope.label,
        schema: scope.schema,
        steps,
        groupKey: page.id === 'device/setup' ? setupGroupKey(scope) : undefined
      })
    }
    return ready
  }, [language, page, vsys])

  const isGrouped = page?.id === 'device/setup'
  const groups = useMemo(() => {
    if (!isGrouped) return []
    return SETUP_TAB_GROUPS.map((group) => ({
      ...group,
      scopes: scopes.filter((scope) => scope.groupKey === group.key)
    })).filter((group) => group.scopes.length > 0)
  }, [isGrouped, scopes])

  useEffect(() => {
    if (!isGrouped || groups.length === 0) return
    if (!groups.some((group) => group.key === selectedGroup)) {
      setSelectedGroup(groups[0].key)
    }
  }, [groups, isGrouped, selectedGroup])

  if (!page) {
    return (
      <div className="page webui-feature-page">
        <Notice tone="warning">
          未找到对应的 WebUI 配置页面：<code>{pageId}</code>
        </Notice>
      </div>
    )
  }

  if (page.handling === 'existing' && page.route) {
    return (
      <div className="page webui-feature-page">
        <PageHeader
          eyebrow={language === 'en' ? page.path : page.pathZh}
          title={language === 'en' ? page.title : page.titleZh}
          description="该页面由现有的原生专用页面提供。"
        />
        <Notice tone="info">
          此 WebUI 页面已映射到原生页面。
        </Notice>
        <div className="webui-feature-actions">
          <Button variant="secondary" icon={<FileCog size={15} />} onClick={() => navigate(page.route as never)}>
            打开
          </Button>
        </div>
      </div>
    )
  }

  if (page.handling === 'exclude' || scopes.length === 0) {
    return (
      <div className="page webui-feature-page">
        <PageHeader
          eyebrow={language === 'en' ? page.path : page.pathZh}
          title={language === 'en' ? page.title : page.titleZh}
          description="该 WebUI 页面不对应可直接编辑的 PAN-OS 候选配置。"
        />
        <Notice tone="info">{page.reason || page.notes || '此页面不是 XML 配置表单。'}</Notice>
      </div>
    )
  }

  const activeGroup = isGrouped
    ? groups.find((group) => group.key === selectedGroup) ?? groups[0]
    : null
  const visibleScopes = activeGroup ? activeGroup.scopes : scopes
  const active = visibleScopes[Math.min(selected, visibleScopes.length - 1)]

  return (
    <div className="page webui-feature-page">
      <PageHeader
        eyebrow={language === 'en' ? page.path : page.pathZh}
        title={language === 'en' ? page.title : page.titleZh}
        description="修改写入 PAN-OS 候选配置，提交后生效。"
        actions={
          <div className="webui-feature-badges">
            {offline ? <Badge tone="amber">离线</Badge> : null}
            <Badge tone="blue">Web UI</Badge>
          </div>
        }
      />

      {isGrouped ? (
        <div className="webui-group-tabs" role="tablist" aria-label="设备设置分类">
          {groups.map((group) => {
            const isActive = group.key === selectedGroup
            const title = language === 'en' ? group.title : group.titleZh
            return (
              <button
                key={group.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`webui-group-tab ${isActive ? 'is-active' : ''}`}
                onClick={() => {
                  setSelectedGroup(group.key)
                  setSelected(0)
                }}
              >
                {title}
                <span className="webui-group-tab-count">{group.scopes.length}</span>
              </button>
            )
          })}
        </div>
      ) : null}

      {visibleScopes.length > 1 ? (
        <div className={`webui-scope-tabs ${isGrouped ? 'is-subtabs' : ''}`} role="tablist" aria-label="配置子页面">
          {visibleScopes.map((scope, index) => {
            const isActive = scope === active
            return (
              <button
                key={`${scope.schema}-${scope.label}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`webui-scope-tab ${isActive ? 'is-active' : ''}`}
                onClick={() => setSelected(index)}
              >
                <span>{scope.label}</span>
                {isActive ? <ChevronRight size={13} /> : null}
              </button>
            )
          })}
        </div>
      ) : null}

      <section
        className="webui-feature-scope"
        role="tabpanel"
        aria-label={active.label}
        key={`${page.id}:${active.groupKey ?? ''}:${active.schema}`}
      >
        <WebUiScopeEditor
          key={`${page.id}:${active.schema}:${vsys}`}
          pageId={page.id}
          scopeLabel={active.label}
          steps={active.steps}
        />
      </section>
    </div>
  )
}
