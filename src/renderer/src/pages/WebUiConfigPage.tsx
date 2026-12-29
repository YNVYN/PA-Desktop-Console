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
import { DynamicUpdatesPage } from './DynamicUpdatesPage'
import { DynamicUserGroupsPage } from './DynamicUserGroupsPage'
import { ApplicationFiltersPage } from './ApplicationFiltersPage'
import { DataPatternsPage } from './DataPatternsPage'
import { UrlCategoryPage } from './UrlCategoryPage'
import { SyslogServerProfilesPage } from './SyslogServerProfilesPage'
import { EmailServerProfilesPage } from './EmailServerProfilesPage'
import { HttpServerProfilesPage } from './HttpServerProfilesPage'
import { NetflowServerProfilesPage } from './NetflowServerProfilesPage'
import { SnmpTrapServerProfilesPage } from './SnmpTrapServerProfilesPage'
import { SpywareSignaturesPage } from './SpywareSignaturesPage'
import { VulnerabilitySignaturesPage } from './VulnerabilitySignaturesPage'
import { DecryptionProfilesPage } from './DecryptionProfilesPage'
import { AuthenticationEnforcementPage } from './AuthenticationEnforcementPage'
import { QosPoliciesPage } from './QosPoliciesPage'
import { SslDecryptionPoliciesPage } from './SslDecryptionPoliciesPage'
import { RadiusServerProfilesPage } from './RadiusServerProfilesPage'
import { ScpServerProfilesPage } from './ScpServerProfilesPage'
import { TacacsServerProfilesPage } from './TacacsServerProfilesPage'
import { LdapServerProfilesPage } from './LdapServerProfilesPage'
import { KerberosServerProfilesPage } from './KerberosServerProfilesPage'
import { SamlIdpServerProfilesPage } from './SamlIdpServerProfilesPage'
import { MfaServerProfilesPage } from './MfaServerProfilesPage'
import { ScepPage } from './ScepPage'
import { SslDecryptionExclusionPage } from './SslDecryptionExclusionPage'
import { SshServiceProfilesPage } from './SshServiceProfilesPage'
import { BlockPagesPage } from './BlockPagesPage'
import { LogSettingsPage } from './LogSettingsPage'
import { ScheduledLogExportPage } from './ScheduledLogExportPage'
import { PasswordProfilesPage } from './PasswordProfilesPage'
import { AdministratorsPage } from './AdministratorsPage'
import { AdminRolesPage } from './AdminRolesPage'
import { LocalUsersPage } from './LocalUsersPage'
import { LocalUserGroupsPage } from './LocalUserGroupsPage'
import { QosPage } from './QosPage'
import { LldpPage } from './LldpPage'
import { InterfaceMgmtProfilesPage } from './InterfaceMgmtProfilesPage'
import { BfdProfilePage } from './BfdProfilePage'
import { NetworkQosProfilesPage } from './NetworkQosProfilesPage'
import { LldpProfilesPage } from './LldpProfilesPage'
import { DevicesPage } from './DevicesPage'
import { RoutingFiltersPage } from './RoutingFiltersPage'
import { DeviceSetupPage } from './DeviceSetupPage'
import { ApplicationsPage } from './ApplicationsPage'
import { BgpRoutingProfilePage } from './BgpRoutingProfilePage'
import { OspfRoutingProfilePage } from './OspfRoutingProfilePage'
import { Ospfv3RoutingProfilePage } from './Ospfv3RoutingProfilePage'
import { Ripv2RoutingProfilePage } from './Ripv2RoutingProfilePage'
import { MulticastRoutingProfilePage } from './MulticastRoutingProfilePage'
import { HipObjectsPage } from './HipObjectsPage'
import { HipProfilesPage } from './HipProfilesPage'
import { SdwanPathQualityProfilesPage } from './SdwanPathQualityProfilesPage'
import { SdwanSaasQualityProfilesPage } from './SdwanSaasQualityProfilesPage'
import { SdwanTrafficDistributionProfilesPage } from './SdwanTrafficDistributionProfilesPage'
import { SdwanErrorCorrectionProfilesPage } from './SdwanErrorCorrectionProfilesPage'
import { SecureWebGatewayPage } from './SecureWebGatewayPage'
import { GpMdmPage } from './GpMdmPage'
import { ClientlessAppsPage } from './ClientlessAppsPage'
import { ClientlessAppGroupsPage } from './ClientlessAppGroupsPage'
import { GpAppIpsecCryptoPage } from './GpAppIpsecCryptoPage'
import { ZoneProtectionPage } from './ZoneProtectionPage'
import { IotDhcpSyslogServerPage } from './IotDhcpSyslogServerPage'
import { DataRedistributionPage } from './DataRedistributionPage'
import { VmInfoSourcesPage } from './VmInfoSourcesPage'
import { MasterKeyPage } from './MasterKeyPage'
import { SdwanInterfaceProfilesPage } from './SdwanInterfaceProfilesPage'
import { AuthenticationProfilesPage } from './AuthenticationProfilesPage'
import { AuthenticationSequencesPage } from './AuthenticationSequencesPage'
import { UserIdentificationPage } from './UserIdentificationPage'
import { LogForwardingProfilesPage } from './LogForwardingProfilesPage'
import { HighAvailabilityPage } from './HighAvailabilityPage'
import { MissingNativePage } from './MissingNativePage'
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
  if (props.pageId === 'device/dynamic-updates') return <DynamicUpdatesPage />
  if (props.pageId === 'objects/dynamic-user-groups') return <DynamicUserGroupsPage />
  if (props.pageId === 'objects/application-filters') return <ApplicationFiltersPage />
  if (props.pageId === 'objects/custom-objects/data-patterns') return <DataPatternsPage />
  if (props.pageId === 'objects/custom-objects/url-category') return <UrlCategoryPage />
  if (props.pageId === 'device/server-profile/syslog') return <SyslogServerProfilesPage />
  if (props.pageId === 'device/server-profile/email') return <EmailServerProfilesPage />
  if (props.pageId === 'device/server-profile/http') return <HttpServerProfilesPage />
  if (props.pageId === 'device/server-profile/netflow') return <NetflowServerProfilesPage />
  if (props.pageId === 'device/server-profile/snmp-trap') return <SnmpTrapServerProfilesPage />
  if (props.pageId === 'objects/custom-objects/spyware') return <SpywareSignaturesPage />
  if (props.pageId === 'objects/custom-objects/vulnerability') return <VulnerabilitySignaturesPage />
  if (props.pageId === 'objects/decryption/decryption-profile') return <DecryptionProfilesPage />
  if (props.pageId === 'objects/authentication') return <AuthenticationEnforcementPage />
  if (props.pageId === 'policies/qos-rulebase') return <QosPoliciesPage />
  if (props.pageId === 'policies/ssl-decryption-rulebase') return <SslDecryptionPoliciesPage />
  if (props.pageId === 'device/server-profile/radius') return <RadiusServerProfilesPage />
  if (props.pageId === 'device/server-profile/scp') return <ScpServerProfilesPage />
  if (props.pageId === 'device/server-profile/tacplus') return <TacacsServerProfilesPage />
  if (props.pageId === 'device/server-profile/ldap') return <LdapServerProfilesPage />
  if (props.pageId === 'device/server-profile/kerberos') return <KerberosServerProfilesPage />
  if (props.pageId === 'device/server-profile/saml_idp') return <SamlIdpServerProfilesPage />
  if (props.pageId === 'device/server-profile/mfa') return <MfaServerProfilesPage />
  if (props.pageId === 'device/certificate-management/scep') return <ScepPage />
  if (props.pageId === 'device/certificate-management/ssl-decryption-exclusion') return <SslDecryptionExclusionPage />
  if (props.pageId === 'device/certificate-management/ssh-service-profile') return <SshServiceProfilesPage />
  if (props.pageId === 'device/block-pages') return <BlockPagesPage />
  if (props.pageId === 'device/log-settings') return <LogSettingsPage />
  if (props.pageId === 'device/scheduled-log-export') return <ScheduledLogExportPage />
  if (props.pageId === 'device/password-profiles') return <PasswordProfilesPage />
  if (props.pageId === 'device/administrators') return <AdministratorsPage />
  if (props.pageId === 'device/admin-roles') return <AdminRolesPage />
  if (props.pageId === 'device/local-user-database/users') return <LocalUsersPage />
  if (props.pageId === 'device/local-user-database/user-groups') return <LocalUserGroupsPage />
  if (props.pageId === 'network/qos') return <QosPage />
  if (props.pageId === 'network/lldp') return <LldpPage />
  if (props.pageId === 'network/network-profiles/interface-mgmt') return <InterfaceMgmtProfilesPage />
  if (props.pageId === 'network/network-profiles/bfd-profile') return <BfdProfilePage />
  if (props.pageId === 'network/network-profiles/qos-profile') return <NetworkQosProfilesPage />
  if (props.pageId === 'network/network-profiles/lldp-profile') return <LldpProfilesPage />
  if (props.pageId === 'objects/devices') return <DevicesPage />
  if (props.pageId === 'network/routing/routing-profiles/filters') return <RoutingFiltersPage />
  if (props.pageId === 'device/setup') return <DeviceSetupPage />
  if (props.pageId === 'objects/applications') return <ApplicationsPage />
  if (props.pageId === 'network/routing/routing-profiles/bgp') return <BgpRoutingProfilePage />
  if (props.pageId === 'network/routing/routing-profiles/ospf') return <OspfRoutingProfilePage />
  if (props.pageId === 'network/routing/routing-profiles/ospfv3') return <Ospfv3RoutingProfilePage />
  if (props.pageId === 'network/routing/routing-profiles/ripv2') return <Ripv2RoutingProfilePage />
  if (props.pageId === 'network/routing/routing-profiles/multicast') return <MulticastRoutingProfilePage />
  if (props.pageId === 'objects/global-protect/hip-objects') return <HipObjectsPage />
  if (props.pageId === 'objects/global-protect/hip-profiles') return <HipProfilesPage />
  if (props.pageId === 'objects/sdwan/sdwan-profile') return <SdwanPathQualityProfilesPage />
  if (props.pageId === 'objects/sdwan/sdwan-saas-quality-profile') return <SdwanSaasQualityProfilesPage />
  if (props.pageId === 'objects/sdwan/sdwan-dist-profile') return <SdwanTrafficDistributionProfilesPage />
  if (props.pageId === 'objects/sdwan/sdwan-error-correction-profile') return <SdwanErrorCorrectionProfilesPage />
  if (props.pageId === 'network/secure-web-gateway') return <SecureWebGatewayPage />
  if (props.pageId === 'network/global-protect/mdm') return <GpMdmPage />
  if (props.pageId === 'network/global-protect/clientless-apps') return <ClientlessAppsPage />
  if (props.pageId === 'network/global-protect/clientless-app-groups') return <ClientlessAppGroupsPage />
  if (props.pageId === 'network/network-profiles/gp-app-ipsec-crypto') return <GpAppIpsecCryptoPage />
  if (props.pageId === 'network/network-profiles/zone-protection') return <ZoneProtectionPage />
  if (props.pageId === 'device/iot-security/dhcp-syslog-server') return <IotDhcpSyslogServerPage />
  if (props.pageId === 'device/data-redistribution') return <DataRedistributionPage />
  if (props.pageId === 'device/vm-info-source') return <VmInfoSourcesPage />
  if (props.pageId === 'device/master-key') return <MasterKeyPage />
  if (props.pageId === 'network/sdwan-interface-profile') return <SdwanInterfaceProfilesPage />
  if (props.pageId === 'device/authentication-profile') return <AuthenticationProfilesPage />
  if (props.pageId === 'device/authentication-sequence') return <AuthenticationSequencesPage />
  if (props.pageId === 'device/user-identification') return <UserIdentificationPage />
  if (props.pageId === 'objects/log-forwarding') return <LogForwardingProfilesPage />
  if (props.pageId === 'device/high-availability') return <HighAvailabilityPage />
  return <MissingNativePage pageId={props.pageId} />
}
