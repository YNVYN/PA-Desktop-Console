import type { JSX } from 'react'
import { useState } from 'react'
import { ShieldCheck, Sparkles } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { PageHeader } from '../components/ui'
import { SecurityPoliciesPage } from './SecurityPoliciesPage'
import { DefaultSecurityRulesPage } from './DefaultSecurityRulesPage'
import './SecurityRulesPage.css'

export function SecurityRulesPage(): JSX.Element {
  const { language } = useApp()
  const isEnglish = language === 'en'
  const [tab, setTab] = useState<'rules' | 'defaults'>('rules')

  return (
    <div className="page security-rules-page">
      <PageHeader
        eyebrow={isEnglish ? 'Policies > Security' : '策略 > 安全'}
        title={isEnglish ? 'Security' : '安全'}
        description={isEnglish ? 'Manage ordered security rules or review the built-in default rules.' : '按 WebUI 方式管理有序安全策略，或查看设备的默认安全规则。'}
      />
      <div className="security-rules-tabs" role="tablist" aria-label={isEnglish ? 'Security policy tabs' : '安全策略页面标签'}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'rules'}
          className={`security-rules-tab ${tab === 'rules' ? 'is-active' : ''}`}
          onClick={() => setTab('rules')}
        >
          <ShieldCheck size={15} />
          <span>{isEnglish ? 'Security Policies' : '安全策略'}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'defaults'}
          className={`security-rules-tab ${tab === 'defaults' ? 'is-active' : ''}`}
          onClick={() => setTab('defaults')}
        >
          <Sparkles size={15} />
          <span>{isEnglish ? 'Default Rules' : '默认规则'}</span>
        </button>
      </div>

      {tab === 'rules' ? <SecurityPoliciesPage embedded /> : <DefaultSecurityRulesPage />}
    </div>
  )
}
