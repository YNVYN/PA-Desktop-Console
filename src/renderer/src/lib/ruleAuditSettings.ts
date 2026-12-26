import type { XmlElement } from './configSchema'

export interface RuleAuditRequirements {
  requireAuditComment: boolean
  auditCommentRegex: string
}

export const DEFAULT_RULE_AUDIT_REQUIREMENTS: RuleAuditRequirements = {
  requireAuditComment: false,
  auditCommentRegex: ''
}

function textOf(node: XmlElement | null, tag: string): string {
  const child = node?.children.find((item) => item.tag === tag)
  return child?.text?.trim() ?? ''
}

/** Read the device-wide Data > Management policy audit settings. */
export function parseRuleAuditRequirements(management: XmlElement | null): RuleAuditRequirements {
  return {
    requireAuditComment: textOf(management, 'rule-require-audit-comment') === 'yes',
    auditCommentRegex: textOf(management, 'rule-audit-comment-regex')
  }
}

/** Mirrors the WebUI enforcement of the audit comment and its optional regex. */
export function validateRuleAuditComment(
  auditComment: string,
  requirements: RuleAuditRequirements,
  isEnglish: boolean
): string | null {
  const comment = auditComment.trim()
  if (requirements.requireAuditComment && !comment) {
    return isEnglish
      ? 'Device settings require an audit comment for policy rules.'
      : '设备设置要求策略规则填写审计注释。'
  }
  if (comment && requirements.auditCommentRegex) {
    let expression: RegExp | null = null
    try {
      expression = new RegExp(requirements.auditCommentRegex)
    } catch {
      expression = null
    }
    if (expression && !expression.test(comment)) {
      return isEnglish
        ? `Audit comment must match the configured regular expression: ${requirements.auditCommentRegex}`
        : `审计注释必须匹配已配置的正则表达式：${requirements.auditCommentRegex}`
    }
  }
  return null
}
