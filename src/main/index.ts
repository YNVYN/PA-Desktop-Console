import { app, BrowserWindow, Menu, shell } from 'electron'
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
    title: 'PA Console',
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

}

async function start(): Promise<void> {
  app.setAppUserModelId('com.paconsole.desktop')
  app.setName('PA Console')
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

  const store = new DataStore(app.getPath('userData'))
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
    console.error('Failed to start PA Console', error)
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
