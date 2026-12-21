import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

/**
 * Pre-upload review: scan tracked (and untracked, non-ignored) repository
 * files for common credential formats and forbidden local secret files.
 * Intended to run locally and in CI before packaging or release.
 */
const listed = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], {
  encoding: 'utf8'
})
const files = listed.split(/\r?\n/).filter(Boolean)
const rules = [
  {
    name: 'GitHub token',
    re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g
  },
  {
    name: 'private key block',
    re: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g
  },
  { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  {
    name: 'credential in URL',
    re: /\b(?:https?|socks5h?|ftp):\/\/[^\s/:@"'<>{}]+:[^\s/@"'<>{}]+@[^\s/"'<>{}]+/gi
  },
  {
    name: 'hard-coded password',
    re: /\b(?:password|passwd|pwd)\s*[:=]\s*['"`]([^'"`\n]{8,})['"`]/gi
  }
]
const forbiddenNames = [
  /(^|\/)\.env(\.|$)/i,
  /(^|\/)\.npmrc$/i,
  /(^|\/)\.netrc$/i,
  /(^|\/)id_(?:rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.(?:pem|key|p12|pfx|jks|keystore)$/i,
  /(^|\/)(?:secrets?|credentials?|proxy|ssh-credentials|nas-auth)\.json$/i
]
const allowEnvExample = (file) => file === '.env.example'
const findings = []
const skippedBinary = []
for (const file of files) {
  if (forbiddenNames.some((re) => re.test(file)) && !allowEnvExample(file)) {
    findings.push({ file, line: 0, rule: 'forbidden secret/credential filename', text: '<file>' })
  }
  let raw
  try {
    raw = fs.readFileSync(file)
  } catch {
    continue
  }
  if (raw.includes(0)) {
    skippedBinary.push(file)
    continue
  }
  const text = raw.toString('utf8')
  const lines = text.split(/\r?\n/)
  for (const rule of rules) {
    rule.re.lastIndex = 0
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      rule.re.lastIndex = 0
      let match
      while ((match = rule.re.exec(line))) {
        const value = match[1] || match[0]
        findings.push({
          file,
          line: i + 1,
          rule: rule.name,
          text: value.length > 10 ? `${value.slice(0, 4)}…${value.slice(-4)}` : '***'
        })
      }
    }
  }
}
if (findings.length > 0) {
  console.error(`Secret scan failed: ${findings.length} potential secret(s) found.`)
  for (const item of findings.slice(0, 50)) {
    console.error(`  ${item.file}:${item.line} [${item.rule}] ${item.text}`)
  }
  process.exit(1)
}
console.log(`Secret scan passed: ${files.length} files checked, ${skippedBinary.length} binary files skipped.`)
