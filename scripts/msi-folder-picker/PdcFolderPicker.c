/*
 * MSI immediate custom action: opens the native Windows folder picker and
 * writes the chosen folder back to the installation directory property.
 *
 * Entry point: BrowseFolder(MSIHANDLE)
 * Build (x64):
 *   x86_64-w64-mingw32-gcc -Os -shared -s -o build/msi/PdcFolderPicker.dll \
 *     scripts/msi-folder-picker/PdcFolderPicker.c -lole32 -luuid -lshell32 -lmsi
 */
#define COBJMACROS
#include <windows.h>
#include <shobjidl.h>
#include <shlobj.h>
#include <msi.h>
#include <msiquery.h>
#include <wchar.h>

static int pick_with_file_dialog(const wchar_t *initial, wchar_t *out, DWORD cap)
{
    int picked = 0;
    HRESULT init = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    IFileOpenDialog *dialog = NULL;
    HRESULT hr = CoCreateInstance(&CLSID_FileOpenDialog, NULL, CLSCTX_INPROC_SERVER,
                                  &IID_IFileOpenDialog, (void **)&dialog);
    if (SUCCEEDED(hr) && dialog) {
        DWORD options = 0;
        if (SUCCEEDED(IFileOpenDialog_GetOptions(dialog, &options))) {
            IFileOpenDialog_SetOptions(dialog, options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM |
                                                   FOS_PATHMUSTEXIST);
        }
        IFileOpenDialog_SetTitle(dialog, L"选择安装目录");
        if (initial && initial[0]) {
            IShellItem *folder = NULL;
            if (SUCCEEDED(SHCreateItemFromParsingName(initial, NULL, &IID_IShellItem,
                                                      (void **)&folder)) && folder) {
                IFileOpenDialog_SetFolder(dialog, folder);
                IShellItem_Release(folder);
            }
        }
        HWND owner = GetForegroundWindow();
        if (SUCCEEDED(IFileOpenDialog_Show(dialog, owner))) {
            IShellItem *item = NULL;
            if (SUCCEEDED(IFileOpenDialog_GetResult(dialog, &item)) && item) {
                PWSTR path = NULL;
                if (SUCCEEDED(IShellItem_GetDisplayName(item, SIGDN_FILESYSPATH, &path)) && path) {
                    wcsncpy(out, path, cap - 1);
                    out[cap - 1] = L'\0';
                    picked = 1;
                    CoTaskMemFree(path);
                }
                IShellItem_Release(item);
            }
        }
        IFileOpenDialog_Release(dialog);
    }
    if (SUCCEEDED(init)) CoUninitialize();
    return picked;
}

static int pick_with_browse_dialog(wchar_t *out, DWORD cap)
{
    BROWSEINFOW info;
    ZeroMemory(&info, sizeof(info));
    info.hwndOwner = GetForegroundWindow();
    info.lpszTitle = L"选择安装目录";
    info.ulFlags = BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE | BIF_USENEWUI;
    PIDLIST_ABSOLUTE pidl = SHBrowseForFolderW(&info);
    if (!pidl) return 0;
    int picked = SHGetPathFromIDListW(pidl, out) ? 1 : 0;
    if (picked) out[cap - 1] = L'\0';
    CoTaskMemFree(pidl);
    return picked;
}

__declspec(dllexport) UINT __stdcall BrowseFolder(MSIHANDLE hInstall)
{
    wchar_t property[128];
    wchar_t current[1024];
    wchar_t selected[1024];
    DWORD length = (DWORD)(sizeof(property) / sizeof(property[0]));
    property[0] = L'\0';
    if (MsiGetPropertyW(hInstall, L"WIXUI_INSTALLDIR", property, &length) != ERROR_SUCCESS ||
        property[0] == L'\0') {
        wcscpy(property, L"APPLICATIONFOLDER");
    }
    length = (DWORD)(sizeof(current) / sizeof(current[0]));
    current[0] = L'\0';
    MsiGetPropertyW(hInstall, property, current, &length);
    selected[0] = L'\0';
    int picked = pick_with_file_dialog(current, selected, (DWORD)(sizeof(selected) / sizeof(selected[0])));
    if (!picked) {
        picked = pick_with_browse_dialog(selected, (DWORD)(sizeof(selected) / sizeof(selected[0])));
    }
    if (picked) {
        MsiSetPropertyW(hInstall, property, selected);
    }
    return ERROR_SUCCESS;
}
