param(
    [Parameter(Mandatory = $true)]
    [string]$MsiPath
)

$ErrorActionPreference = 'Stop'
$resolved = (Resolve-Path -Path $MsiPath).Path
Write-Host "Verifying MSI ControlEvent conditions in $resolved"

$installer = New-Object -ComObject WindowsInstaller.Installer
$database = $installer.OpenDatabase($resolved, 0)
$query = @'
SELECT `Dialog_`, `Control_`, `Event`, `Argument`, `Condition`, `Ordering` FROM `ControlEvent` WHERE `Dialog_`='ModernInstallDlg' OR `Dialog_`='ModernExitDlg'
'@
$view = $database.OpenView($query)
$view.Execute()
$rows = @()
while ($null -ne ($record = $view.Fetch())) {
    $rows += [pscustomobject]@{
        Dialog = $record.StringData(1)
        Control = $record.StringData(2)
        Event = $record.StringData(3)
        Argument = $record.StringData(4)
        Condition = [string]$record.StringData(5)
        Ordering = $record.IntegerData(6)
    }
}
$view.Close()

$rows | Sort-Object Dialog, Control, Ordering | Format-Table -AutoSize | Out-String | Write-Host

if ($rows.Count -eq 0) {
    throw 'No ControlEvent rows found for the custom UI dialogs.'
}

# Windows Installer does not treat a blank Condition as always-true when another
# event on the same control is also selected. Every custom event must be explicit.
$conditionless = @($rows | Where-Object { [string]::IsNullOrWhiteSpace($_.Condition) })
if ($conditionless.Count -gt 0) {
    throw "Found $($conditionless.Count) ControlEvent rows with an empty Condition."
}

$browse = @($rows | Where-Object { $_.Dialog -eq 'ModernInstallDlg' -and $_.Control -eq 'ChangeFolder' })
$propertySet = @($browse | Where-Object { $_.Event -eq '[_BrowseProperty]' -and $_.Argument -eq '[WIXUI_INSTALLDIR]' -and $_.Condition -eq '1' })
$spawn = @($browse | Where-Object { $_.Event -eq 'SpawnDialog' -and $_.Argument -eq 'BrowseDlg' -and $_.Condition -eq '1' })
if ($propertySet.Count -ne 1) {
    throw 'ChangeFolder must set _BrowseProperty=[WIXUI_INSTALLDIR] with an explicit true condition.'
}
if ($spawn.Count -ne 1) {
    throw 'ChangeFolder must spawn BrowseDlg with an explicit true condition.'
}

$secureQuery = @'
SELECT `Value` FROM `Property` WHERE `Property`='SecureCustomProperties'
'@
$secureView = $database.OpenView($secureQuery)
$secureView.Execute()
$secureRecord = $secureView.Fetch()
$secureProperties = if ($null -ne $secureRecord) { [string]$secureRecord.StringData(1) } else { '' }
$secureView.Close()
if ($secureProperties -notmatch '(^|;)APPLICATIONFOLDER(;|$)') {
    throw 'APPLICATIONFOLDER must be listed in SecureCustomProperties so in-app updates keep the current install directory after elevation.'
}

Write-Host 'MSI folder browse ControlEvent and secure install directory verification passed.'
