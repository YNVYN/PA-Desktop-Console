/**
 * Build a unique name for a duplicated object.
 * Adds "-copy", then "-copy-2", "-copy-3", ... while keeping within maxLength.
 */
export function uniqueCopyName(
  baseName: string,
  existingNames: Iterable<string>,
  maxLength = 63
): string {
  const limit = Math.max(1, Math.floor(maxLength))
  const taken = new Set<string>()
  for (const name of existingNames) {
    if (typeof name === 'string') taken.add(name.trim().toLowerCase())
  }
  const cleanBase = (baseName || '').trim()
  if (!cleanBase) {
    for (let index = 1; index <= 10000; index += 1) {
      const candidate = (index === 1 ? 'copy' : `copy-${index}`).slice(0, limit)
      if (!taken.has(candidate.toLowerCase())) return candidate
    }
  }
  for (let index = 1; index <= 10000; index += 1) {
    const suffix = index === 1 ? '-copy' : `-copy-${index}`
    const stemLimit = Math.max(1, limit - suffix.length)
    const stem = cleanBase.slice(0, stemLimit) || 'copy'
    const candidate = `${stem}${suffix}`.slice(0, limit)
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
  return `copy-${Date.now()}`.slice(0, limit)
}
