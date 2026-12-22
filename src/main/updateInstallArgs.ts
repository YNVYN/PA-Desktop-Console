/**
 * Build msiexec arguments for installing a downloaded update while keeping
 * the directory of the currently running installation.
 */
export function buildWindowsUpdateInstallArgs(
  msiPath: string,
  installDir: string | undefined
): string[] {
  const args = ['/i', msiPath, '/qb', '/norestart']
  const directory = (installDir ?? '').trim()
  if (directory) args.push(`APPLICATIONFOLDER=${directory}`)
  return args
}
