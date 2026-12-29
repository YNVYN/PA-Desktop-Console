import type { JSX } from 'react'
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
import { TunnelMonitorProfilesPage } from './TunnelMonitorProfilesPage'
import { LogicalRoutersPage } from './LogicalRoutersPage'
import { GreTunnelsPage } from './GreTunnelsPage'
import { NativeClassicWebUiPage } from './NativeClassicWebUiPage'
import './WebUiConfigPage.css'

interface WebUiConfigPageProps {
  pageId: string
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
  return <NativeClassicWebUiPage pageId={props.pageId} />
}
