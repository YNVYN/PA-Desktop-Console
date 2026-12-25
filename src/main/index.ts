import { app, BrowserWindow, Menu, dialog, shell, session } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { DataStore } from './store'
import { PaService } from './service'
import { registerIpc } from './ipc'
import { WebUiController } from './webUi'
import { SshManager } from './sshManager'
import { UpdateManager } from './updater'

let mainWindow: BrowserWindow | null = null
let service: PaService | null = null
let updater: UpdateManager | null = null

const gotTheLock = app.requestSingleInstanceLock()

function createWindow(currentService: PaService): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    backgroundColor: '#f3f5f7',
    title: 'PA Desktop Console',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '../../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  })

  if (!app.isPackaged) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
        event.preventDefault()
        mainWindow?.webContents.toggleDevTools()
      }
    })
  }

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
  const ses = mainWindow.webContents.session
  ses.setPermissionCheckHandler((_webContents, permission) => permission === 'serial')
  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'serial')
  })
  ses.setDevicePermissionHandler((details) => details.deviceType === 'serial')
  ses.removeAllListeners('select-serial-port')
  ses.on('select-serial-port', (event, portList, webContents, callback) => {
    event.preventDefault()
    if (portList.length === 0) {
      callback('')
      return
    }
    if (portList.length === 1) {
      callback(portList[0].portId)
      return
    }
    const parent = BrowserWindow.fromWebContents(webContents) ?? undefined
    const labels = portList.map((port) =>
      port.displayName ? `${port.portName} — ${port.displayName}` : port.portName
    )
    const options = {
      type: 'question' as const,
      title: '选择串口',
      message: '选择要连接的本机串口',
      detail: '串口设备用于访问网络设备的 Console 端口。',
      buttons: [...labels, '取消'],
      defaultId: 0,
      cancelId: labels.length,
      noLink: true
    }
    const dialogPromise = parent
      ? dialog.showMessageBox(parent, options)
      : dialog.showMessageBox(options)
    void dialogPromise.then(({ response }) => {
      callback(response >= 0 && response < portList.length ? portList[response].portId : '')
    })
  })


}

const APP_DISPLAY_NAME = 'PA Desktop Console'
const LEGACY_APP_NAME = 'PA Console'

/** Carry existing profiles, encrypted secrets and caches across the rename. */
function migrateLegacyUserData(currentUserData: string): void {
  const appData = app.getPath('appData')
  const legacyDirs = [LEGACY_APP_NAME, 'pa-console'].map((name) => path.join(appData, name))
  for (const legacyDir of legacyDirs) {
    if (legacyDir === currentUserData || !fs.existsSync(legacyDir)) continue
    try {
      fs.mkdirSync(currentUserData, { recursive: true })
      for (const entry of fs.readdirSync(legacyDir)) {
        const source = path.join(legacyDir, entry)
        const target = path.join(currentUserData, entry)
        if (!fs.existsSync(target)) fs.cpSync(source, target, { recursive: true })
      }
    } catch (error) {
      console.error('Failed to migrate legacy user data:', error)
    }
  }
}

async function start(): Promise<void> {
  app.setAppUserModelId('com.paconsole.desktop')
  app.setName(APP_DISPLAY_NAME)
  session.defaultSession.on('will-download', (_event, item) => {
    const downloads = app.getPath('downloads')
    fs.mkdirSync(downloads, { recursive: true })
    const filename = item.getFilename()
    const extension = path.extname(filename)
    const base = path.basename(filename, extension)
    let target = path.join(downloads, filename)
    let counter = 1
    while (fs.existsSync(target)) {
      target = path.join(downloads, `${base} (${counter})${extension}`)
      counter += 1
    }
    item.setSavePath(target)
  })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: '编辑 / Edit',
        submenu: [
          { label: '撤销 / Undo', role: 'undo' },
          { label: '重做 / Redo', role: 'redo' },
          { type: 'separator' },
          { label: '剪切 / Cut', role: 'cut' },
          { label: '复制 / Copy', role: 'copy' },
          { label: '粘贴 / Paste', role: 'paste' },
          { label: '全选 / Select All', role: 'selectAll' }
        ]
      },
      {
        label: '窗口 / Window',
        submenu: [
          { label: '最小化 / Minimize', role: 'minimize' },
          { label: '关闭 / Close', role: 'close' }
        ]
      },
      ...(app.isPackaged
        ? []
        : [
            {
              label: '开发 / Developer',
              submenu: [{ label: '开发者工具 / Toggle DevTools', role: 'toggleDevTools' as const }]
            }
          ])
    ])
  )

  const userDataPath = app.getPath('userData')
  migrateLegacyUserData(userDataPath)
  const store = new DataStore(userDataPath)
  service = new PaService(store, app.getVersion())
  await service.init()
  const webUi = new WebUiController(service)
  const ssh = new SshManager(store)
  updater = new UpdateManager(store, app.getVersion())
  registerIpc(service, webUi, ssh, updater)
  updater.start()
  createWindow(service)
}

if (gotTheLock) {
  app.whenReady().then(start).catch((error) => {
    console.error('Failed to start PA Desktop Console', error)
    app.quit()
  })

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })
} else {
  app.quit()
}

app.on('before-quit', () => {
  updater?.stop()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && service) {
    createWindow(service)
  }
})
