import type { JSX } from 'react'
import { ClassicIpsecTunnelsPage } from './ClassicIpsecTunnelsPage'
import { ClassicIkeGatewaysPage } from './ClassicIkeGatewaysPage'
import { ClassicIkeCryptoProfilesPage, ClassicIpsecCryptoProfilesPage } from './ClassicCryptoProfilesPage'
import { ClassicDeviceSetupPage } from './ClassicDeviceSetupPage'
import { ClassicGlobalProtectPortalsPage } from './ClassicGlobalProtectPortalsPage'
import { ClassicGlobalProtectGatewaysPage } from './ClassicGlobalProtectGatewaysPage'
import { ClassicBfdProfilesPage } from './ClassicBfdProfilesPage'
import { ClassicLogicalRoutersPage } from './ClassicLogicalRoutersPage'
import { ClassicRoutingTimerProfilesPage } from './ClassicRoutingTimerProfilesPage'
import { ClassicGreTunnelsPage } from './ClassicGreTunnelsPage'
import { ClassicZonesPage } from './ClassicZonesPage'
import { ClassicVlansPage } from './ClassicVlansPage'
import { ClassicVirtualWiresPage } from './ClassicVirtualWiresPage'
import { ClassicApplicationsPage } from './ClassicApplicationsPage'
import { ClassicApplicationFiltersPage } from './ClassicApplicationFiltersPage'
import { ClassicScepPage } from './ClassicScepPage'
import { ClassicSslDecryptionExclusionPage } from './ClassicSslDecryptionExclusionPage'
import { ClassicSshServiceProfilePage } from './ClassicSshServiceProfilePage'
import { ClassicBlockPagesPage } from './ClassicBlockPagesPage'
import { ClassicLldpPage } from './ClassicLldpPage'
import { ClassicQosPage } from './ClassicQosPage'
import { ClassicGpMdmPage } from './ClassicGpMdmPage'
import { ClassicClientlessAppsPage } from './ClassicClientlessAppsPage'
import { ClassicAntivirusPage } from './ClassicAntivirusPage'
import { ClassicAntiSpywarePage } from './ClassicAntiSpywarePage'
import { ClassicVulnerabilityProtectionPage } from './ClassicVulnerabilityProtectionPage'
import { ClassicInterfacesPage } from './ClassicInterfacesPage'
import { ClassicAddressesPage } from './ClassicAddressesPage'
import { ClassicAddressGroupsPage } from './ClassicAddressGroupsPage'
import { ClassicServiceGroupsPage } from './ClassicServiceGroupsPage'
import { ClassicServicesPage } from './ClassicServicesPage'
import { ClassicTagsPage } from './ClassicTagsPage'
import { ClassicApplicationGroupsPage } from './ClassicApplicationGroupsPage'
import { ClassicDynamicUserGroupsPage } from './ClassicDynamicUserGroupsPage'
import { ClassicRegionsPage } from './ClassicRegionsPage'
import { ClassicSchedulesPage } from './ClassicSchedulesPage'
import { ClassicExternalDynamicListsPage } from './ClassicExternalDynamicListsPage'
import { ClassicSecurityProfileGroupsPage } from './ClassicSecurityProfileGroupsPage'
import { ClassicSecurityPolicyPage } from './ClassicSecurityPolicyPage'
import { ClassicNatPolicyPage } from './ClassicNatPolicyPage'
import { ClassicQosPolicyPage } from './ClassicQosPolicyPage'
import { ClassicPbfPolicyPage } from './ClassicPbfPolicyPage'
import { ClassicApplicationOverridePage } from './ClassicApplicationOverridePage'
import { ClassicHipProfilesPage } from './ClassicHipProfilesPage'
import { ClassicLogForwardingPage } from './ClassicLogForwardingPage'
import { ClassicAuthenticationPolicyPage } from './ClassicAuthenticationPolicyPage'
import { ClassicTunnelInspectionPage } from './ClassicTunnelInspectionPage'
import { ClassicFileBlockingPage } from './ClassicFileBlockingPage'
import { ClassicWildfireAnalysisPage } from './ClassicWildfireAnalysisPage'
import { ClassicDataFilteringPage } from './ClassicDataFilteringPage'
import { ClassicDecryptionPolicyPage } from './ClassicDecryptionPolicyPage'
import { ClassicDosProtectionPage } from './ClassicDosProtectionPage'
import { ClassicSdwanPolicyPage } from './ClassicSdwanPolicyPage'
import { ClassicAuthenticationEnforcementPage } from './ClassicAuthenticationEnforcementPage'
import { ClassicUrlCategoryPage } from './ClassicUrlCategoryPage'
import { ClassicSyslogProfilePage } from './ClassicSyslogProfilePage'
import { ClassicAuthenticationSequencePage } from './ClassicAuthenticationSequencePage'
import { ClassicPasswordProfilePage } from './ClassicPasswordProfilePage'
import { ClassicLocalUserGroupsPage } from './ClassicLocalUserGroupsPage'
import { ClassicEmailProfilePage } from './ClassicEmailProfilePage'
import { ClassicHttpProfilePage } from './ClassicHttpProfilePage'
import { ClassicSnmpTrapProfilePage } from './ClassicSnmpTrapProfilePage'
import { ClassicNetflowProfilePage } from './ClassicNetflowProfilePage'
import { ClassicScpProfilePage } from './ClassicScpProfilePage'
import { ClassicTacacsProfilePage } from './ClassicTacacsProfilePage'
import { ClassicRadiusProfilePage } from './ClassicRadiusProfilePage'
import { ClassicKerberosProfilePage } from './ClassicKerberosProfilePage'
import { ClassicInterfaceMgmtProfilePage } from './ClassicInterfaceMgmtProfilePage'
import { ClassicMonitorProfilePage } from './ClassicMonitorProfilePage'
import { ClassicBfdProfilePage } from './ClassicBfdProfilePage'
import { ClassicLdapProfilePage } from './ClassicLdapProfilePage'
import { ClassicLldpProfilePage } from './ClassicLldpProfilePage'
import { ClassicDataPatternsPage } from './ClassicDataPatternsPage'
import { ClassicDhcpPage } from './ClassicDhcpPage'
import { ClassicVirtualRoutersPage } from './ClassicVirtualRoutersPage'
import { ClassicCertificateProfilesPage } from './ClassicCertificateProfilesPage'
import { ClassicOcspRespondersPage } from './ClassicOcspRespondersPage'
import { ClassicSslTlsProfilesPage } from './ClassicSslTlsProfilesPage'
import { ClassicCertificatesPage } from './ClassicCertificatesPage'
import { ClassicDnsProxyPage } from './ClassicDnsProxyPage'
import { ClassicDynamicUpdatesPage } from './ClassicDynamicUpdatesPage'

const CLASSIC_WEBUI_PAGES = new Set<string>([
  'network/ipsec-tunnels',
  'network/dhcp',
  'network/virtual-routers',
  'device/certificate-management/certificate-profile',
  'device/certificate-management/ocsp-responder',
  'device/certificate-management/ssl-tls-service-profile',
  'device/certificate-management/certificates',
  'network/dns-proxy',
  'network/network-profiles/ike-gateways',
  'network/network-profiles/ike-crypto',
  'network/network-profiles/ipsec-crypto',
  'device/setup',
  'device/dynamic-updates',
  'network/global-protect/portals',
  'network/global-protect/gateways',
  'network/routing/routing-profiles/bfd',
  'network/routing/logical-routers',
  'network/routing/routing-profiles/ospf',
  'network/routing/routing-profiles/ospfv3',
  'network/routing/routing-profiles/ripv2',
  'network/routing/routing-profiles/multicast',
  'network/routing/routing-profiles/bgp',
  'network/gre-tunnels',
  'network/zones',
  'network/interfaces',
  'network/vlans',
  'network/virtual-wires',
  'network/lldp',
  'network/qos',
  'network/global-protect/mdm',
  'network/global-protect/clientless-apps',
  'objects/applications',
  'objects/application-filters',
  'objects/security-profiles/antivirus',
  'objects/security-profiles/anti-spyware',
  'objects/security-profiles/vulnerability-protection',
  'device/certificate-management/scep',
  'device/certificate-management/ssl-decryption-exclusion',
  'device/certificate-management/ssh-service-profile',
  'device/block-pages',
  'objects/addresses',
  'objects/address-groups',
  'objects/service-groups',
  'objects/services',
  'objects/tags',
  'objects/application-groups',
  'objects/dynamic-user-groups',
  'objects/regions',
  'objects/schedules',
  'objects/dynamic-block-lists',
  'objects/security-profile-groups',
  'policies/security-rulebase',
  'policies/nat-rulebase',
  'policies/qos-rulebase',
  'policies/pbf-rulebase',
  'policies/application-override-rulebase',
  'objects/global-protect/hip-profiles',
  'objects/log-forwarding',
  'policies/authentication-rulebase',
  'policies/tunnel-inspect-rulebase',
  'objects/security-profiles/file-blocking',
  'objects/security-profiles/wildfire-analysis',
  'objects/security-profiles/data-filtering',
  'policies/ssl-decryption-rulebase',
  'policies/dos-rulebase',
  'policies/sdwan-rulebase',
  'objects/authentication',
  'objects/custom-objects/url-category',
  'device/server-profile/syslog',
  'device/authentication-sequence',
  'device/password-profiles',
  'device/local-user-database/user-groups',
  'device/server-profile/email',
  'device/server-profile/http',
  'device/server-profile/snmp-trap',
  'device/server-profile/netflow',
  'device/server-profile/scp',
  'device/server-profile/tacplus',
  'device/server-profile/radius',
  'device/server-profile/kerberos',
  'network/network-profiles/interface-mgmt',
  'network/network-profiles/tunnel-monitor',
  'network/network-profiles/bfd-profile',
  'device/server-profile/ldap',
  'network/network-profiles/lldp-profile',
  'objects/custom-objects/data-patterns'
])

export function isClassicWebUiPage(pageId: string): boolean {
  return CLASSIC_WEBUI_PAGES.has(pageId)
}

export function ClassicWebUiConfigPage({ pageId }: { pageId: string }): JSX.Element {
  if (pageId === 'network/ipsec-tunnels') return <ClassicIpsecTunnelsPage />
  if (pageId === 'network/dhcp') return <ClassicDhcpPage />
  if (pageId === 'network/virtual-routers') return <ClassicVirtualRoutersPage />
  if (pageId === 'device/certificate-management/certificate-profile') return <ClassicCertificateProfilesPage />
  if (pageId === 'device/certificate-management/ocsp-responder') return <ClassicOcspRespondersPage />
  if (pageId === 'device/certificate-management/ssl-tls-service-profile') return <ClassicSslTlsProfilesPage />
  if (pageId === 'device/certificate-management/certificates') return <ClassicCertificatesPage />
  if (pageId === 'network/dns-proxy') return <ClassicDnsProxyPage />
  if (pageId === 'network/network-profiles/ike-gateways') return <ClassicIkeGatewaysPage />
  if (pageId === 'network/network-profiles/ike-crypto') return <ClassicIkeCryptoProfilesPage />
  if (pageId === 'network/network-profiles/ipsec-crypto') return <ClassicIpsecCryptoProfilesPage />
  if (pageId === 'device/setup') return <ClassicDeviceSetupPage />
  if (pageId === 'device/dynamic-updates') return <ClassicDynamicUpdatesPage />
  if (pageId === 'network/global-protect/portals') return <ClassicGlobalProtectPortalsPage />
  if (pageId === 'network/global-protect/gateways') return <ClassicGlobalProtectGatewaysPage />
  if (pageId === 'network/routing/routing-profiles/bfd') return <ClassicBfdProfilesPage />
  if (pageId === 'network/gre-tunnels') return <ClassicGreTunnelsPage />
  if (pageId === 'network/zones') return <ClassicZonesPage />
  if (pageId === 'network/interfaces') return <ClassicInterfacesPage />
  if (pageId === 'network/vlans') return <ClassicVlansPage />
  if (pageId === 'network/virtual-wires') return <ClassicVirtualWiresPage />
  if (pageId === 'network/lldp') return <ClassicLldpPage />
  if (pageId === 'network/qos') return <ClassicQosPage />
  if (pageId === 'network/global-protect/mdm') return <ClassicGpMdmPage />
  if (pageId === 'network/global-protect/clientless-apps') return <ClassicClientlessAppsPage />
  if (pageId === 'objects/applications') return <ClassicApplicationsPage />
  if (pageId === 'objects/application-filters') return <ClassicApplicationFiltersPage />
  if (pageId === 'objects/security-profiles/antivirus') return <ClassicAntivirusPage />
  if (pageId === 'objects/security-profiles/anti-spyware') return <ClassicAntiSpywarePage />
  if (pageId === 'objects/security-profiles/vulnerability-protection') return <ClassicVulnerabilityProtectionPage />
  if (pageId === 'device/certificate-management/scep') return <ClassicScepPage />
  if (pageId === 'device/certificate-management/ssl-decryption-exclusion') return <ClassicSslDecryptionExclusionPage />
  if (pageId === 'device/certificate-management/ssh-service-profile') return <ClassicSshServiceProfilePage />
  if (pageId === 'device/block-pages') return <ClassicBlockPagesPage />
  if (pageId === 'objects/addresses') return <ClassicAddressesPage />
  if (pageId === 'objects/address-groups') return <ClassicAddressGroupsPage />
  if (pageId === 'objects/service-groups') return <ClassicServiceGroupsPage />
  if (pageId === 'objects/services') return <ClassicServicesPage />
  if (pageId === 'objects/tags') return <ClassicTagsPage />
  if (pageId === 'objects/application-groups') return <ClassicApplicationGroupsPage />
  if (pageId === 'objects/dynamic-user-groups') return <ClassicDynamicUserGroupsPage />
  if (pageId === 'objects/regions') return <ClassicRegionsPage />
  if (pageId === 'objects/schedules') return <ClassicSchedulesPage />
  if (pageId === 'objects/dynamic-block-lists') return <ClassicExternalDynamicListsPage />
  if (pageId === 'objects/security-profile-groups') return <ClassicSecurityProfileGroupsPage />
  if (pageId === 'policies/security-rulebase') return <ClassicSecurityPolicyPage />
  if (pageId === 'policies/nat-rulebase') return <ClassicNatPolicyPage />
  if (pageId === 'policies/qos-rulebase') return <ClassicQosPolicyPage />
  if (pageId === 'policies/pbf-rulebase') return <ClassicPbfPolicyPage />
  if (pageId === 'policies/application-override-rulebase') return <ClassicApplicationOverridePage />
  if (pageId === 'objects/global-protect/hip-profiles') return <ClassicHipProfilesPage />
  if (pageId === 'objects/log-forwarding') return <ClassicLogForwardingPage />
  if (pageId === 'policies/authentication-rulebase') return <ClassicAuthenticationPolicyPage />
  if (pageId === 'policies/tunnel-inspect-rulebase') return <ClassicTunnelInspectionPage />
  if (pageId === 'objects/security-profiles/file-blocking') return <ClassicFileBlockingPage />
  if (pageId === 'objects/security-profiles/wildfire-analysis') return <ClassicWildfireAnalysisPage />
  if (pageId === 'objects/security-profiles/data-filtering') return <ClassicDataFilteringPage />
  if (pageId === 'policies/ssl-decryption-rulebase') return <ClassicDecryptionPolicyPage />
  if (pageId === 'policies/dos-rulebase') return <ClassicDosProtectionPage />
  if (pageId === 'policies/sdwan-rulebase') return <ClassicSdwanPolicyPage />
  if (pageId === 'objects/authentication') return <ClassicAuthenticationEnforcementPage />
  if (pageId === 'objects/custom-objects/url-category') return <ClassicUrlCategoryPage />
  if (pageId === 'device/server-profile/syslog') return <ClassicSyslogProfilePage />
  if (pageId === 'device/authentication-sequence') return <ClassicAuthenticationSequencePage />
  if (pageId === 'device/password-profiles') return <ClassicPasswordProfilePage />
  if (pageId === 'device/local-user-database/user-groups') return <ClassicLocalUserGroupsPage />
  if (pageId === 'device/server-profile/email') return <ClassicEmailProfilePage />
  if (pageId === 'device/server-profile/http') return <ClassicHttpProfilePage />
  if (pageId === 'device/server-profile/snmp-trap') return <ClassicSnmpTrapProfilePage />
  if (pageId === 'device/server-profile/netflow') return <ClassicNetflowProfilePage />
  if (pageId === 'device/server-profile/scp') return <ClassicScpProfilePage />
  if (pageId === 'device/server-profile/tacplus') return <ClassicTacacsProfilePage />
  if (pageId === 'device/server-profile/radius') return <ClassicRadiusProfilePage />
  if (pageId === 'device/server-profile/kerberos') return <ClassicKerberosProfilePage />
  if (pageId === 'network/network-profiles/interface-mgmt') return <ClassicInterfaceMgmtProfilePage />
  if (pageId === 'network/network-profiles/tunnel-monitor') return <ClassicMonitorProfilePage />
  if (pageId === 'network/network-profiles/bfd-profile') return <ClassicBfdProfilePage />
  if (pageId === 'device/server-profile/ldap') return <ClassicLdapProfilePage />
  if (pageId === 'network/network-profiles/lldp-profile') return <ClassicLldpProfilePage />
  if (pageId === 'objects/custom-objects/data-patterns') return <ClassicDataPatternsPage />
  if (pageId === 'network/routing/logical-routers') return <ClassicLogicalRoutersPage />
  if (['network/routing/routing-profiles/ospf', 'network/routing/routing-profiles/ospfv3', 'network/routing/routing-profiles/ripv2', 'network/routing/routing-profiles/multicast', 'network/routing/routing-profiles/bgp'].includes(pageId)) return <ClassicRoutingTimerProfilesPage pageId={pageId} />
  return <div className="cw-page" />
}
