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
$browseAction = @($browse | Where-Object { $_.Event -eq 'DoAction' -and $_.Argument -eq 'PDCBrowseForFolder' -and $_.Condition -eq '1' })
$setTarget = @($browse | Where-Object { $_.Event -eq 'SetTargetPath' -and $_.Argument -eq '[WIXUI_INSTALLDIR]' -and $_.Condition -eq '1' })
$legacyBrowse = @($browse | Where-Object { $_.Event -eq 'SpawnDialog' -or $_.Argument -eq 'BrowseDlg' })
if ($browseAction.Count -ne 1) {
    throw 'ChangeFolder must run PDCBrowseForFolder with an explicit true condition.'
}
if ($setTarget.Count -ne 1) {
    throw 'ChangeFolder must update SetTargetPath [WIXUI_INSTALLDIR] with an explicit true condition.'
}
if ($legacyBrowse.Count -gt 0) {
    throw 'ChangeFolder must use the native Windows folder picker, not the WiX BrowseDlg.'
}

$customActionQuery = @'
SELECT `Action`, `Type`, `Source`, `Target` FROM `CustomAction` WHERE `Action`='PDCBrowseForFolder'
'@
$customActionView = $database.OpenView($customActionQuery)
$customActionView.Execute()
$customActionRecord = $customActionView.Fetch()
if ($null -eq $customActionRecord) {
    throw 'CustomAction PDCBrowseForFolder is missing.'
}
$customActionType = $customActionRecord.IntegerData(2)
$customActionSource = [string]$customActionRecord.StringData(3)
$customActionTarget = [string]$customActionRecord.StringData(4)
$customActionView.Close()
if ($customActionType -ne 1 -or $customActionSource -ne 'PDCFolderPicker' -or $customActionTarget -ne 'BrowseFolder') {
    throw "Unexpected PDCBrowseForFolder custom action: type=$customActionType source=$customActionSource target=$customActionTarget"
}

$binaryQuery = @'
SELECT `Name` FROM `Binary` WHERE `Name`='PDCFolderPicker'
'@
$binaryView = $database.OpenView($binaryQuery)
$binaryView.Execute()
$binaryRecord = $binaryView.Fetch()
if ($null -eq $binaryRecord) {
    throw 'Binary PDCFolderPicker is missing from the MSI.'
}
$binaryView.Close()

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

Write-Host 'MSI native folder picker, ControlEvent and secure install directory verification passed.'
