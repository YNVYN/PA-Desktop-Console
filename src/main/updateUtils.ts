export interface ReleaseAsset {
  name?: unknown
  browser_download_url?: unknown
  size?: unknown
}

export interface SelectedUpdateAsset {
  msi: { name: string; url: string; size: number }
  checksum: { name: string; url: string }
}

/** Parses a stable semantic version such as "v0.0.3" or "0.0.3". */
export function parseVersion(value: unknown): [number, number, number] | null {
  if (typeof value !== 'string') return null
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/i.exec(value.trim())
  if (!match) return null
  const parts = match.slice(1, 4).map((part) => Number(part))
  if (parts.some((part) => !Number.isSafeInteger(part) || part < 0)) return null
  return [parts[0], parts[1], parts[2]]
}

export function compareVersions(left: string, right: string): number {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (!a || !b) return 0
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1
  }
  return 0
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0
}

export function pickUpdateAsset(
  assets: unknown,
  latestVersion: string
): SelectedUpdateAsset | null {
  if (!Array.isArray(assets)) return null
  const normalized = assets
    .map((raw) => raw as ReleaseAsset)
    .filter(
      (asset): asset is { name: string; browser_download_url: string; size?: unknown } =>
        typeof asset?.name === 'string' &&
        typeof asset?.browser_download_url === 'string' &&
        /\.msi$/i.test(asset.name) &&
        !/\.sha256$/i.test(asset.name)
    )
    .map((asset) => ({
      name: asset.name,
      url: asset.browser_download_url,
      size: Number(asset.size) > 0 ? Number(asset.size) : 0
    }))
  const preferred =
    normalized.find((asset) => asset.name === `PA-Desktop-Console-${latestVersion}-win-x64.msi`) ??
    normalized.find((asset) => asset.name === `PA-Console-${latestVersion}-win-x64.msi`) ??
    normalized.find((asset) => /win-x64\.msi$/i.test(asset.name)) ??
    normalized[0]
  if (!preferred) return null
  const checksumName = `${preferred.name}.sha256`
  const checksumRaw = (assets as ReleaseAsset[]).find((asset) => asset?.name === checksumName)
  if (!checksumRaw || typeof checksumRaw.browser_download_url !== 'string') return null
  return {
    msi: preferred,
    checksum: { name: checksumName, url: checksumRaw.browser_download_url }
  }
}

/** Extracts the first 64-character SHA-256 digest from a `.sha256` file. */
export function parseChecksum(text: string): string | null {
  const match = /\b([a-f0-9]{64})\b/i.exec(text)
  return match ? match[1].toLowerCase() : null
}
