const { app, BrowserWindow, ipcMain, shell, safeStorage, session, clipboard, dialog } = require('electron')
const bouyomi = require('./bouyomi.cjs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { readableError, perm } = require('./service.cjs')
const speech = require('./speech.cjs')
const { Store } = require('./store.cjs')
const { Accounts } = require('./accounts.cjs')
const { Desktop } = require('./desktop.cjs')
const { Updates } = require('./updates.cjs')
let desktop
let updates
let micRequest
function trusted(event) {
  return (
    event.sender === win.webContents &&
    event.senderFrame === win.webContents.mainFrame &&
    event.senderFrame?.url === entry
  )
}
function speakerAllowed(webContents, permission) {
  return (
    permission === 'speaker-selection' &&
    !!webContents &&
    webContents === win?.webContents &&
    webContents.getURL() === entry
  )
}
function micAllowed(webContents, permission) {
  const r = accounts.current?.voices.get(micRequest?.guild)
  return (
    permission === 'media' &&
    webContents === win?.webContents &&
    webContents?.getURL() === entry &&
    !!r &&
    r.session === micRequest.session &&
    micRequest.until > Date.now()
  )
}
const entry = pathToFileURL(path.join(__dirname, 'index.html')).href
let win, accounts, busy
function resetRenderer() {
  // A reload abandons the old renderer's IPC calls. Their deferred replies must
  // neither block startup nor unlock a command belonging to the new renderer.
  busy = null
  micRequest = null
  accounts.closeAll()
}
function emit(event, data) {
  if (win && !win.isDestroyed()) win.webContents.send('update', event, data)
}
function silence(mode = 'audio') {
  micRequest = null
  emit('quiet', mode)
  accounts.silence(mode)
}
function checkSaved() {
  if (!accounts.hasSaved && desktop.options.reconnect)
    desktop.save({ ...desktop.options, reconnect: false }, false)
}
async function dispatch(op, p) {
  const bot = accounts.current
  if (p.account && accounts.active !== p.account)
    throw Error('接続先の Bot が変わりました。操作をやり直してください。')
  switch (op) {
    case 'copyText':
      if (typeof p.text !== 'string' || p.text.length > 12000)
        throw Error('コピーする内容を確認してください。')
      clipboard.writeText(p.text)
      return
    case 'openPost': {
      if (
        ![p.guild, p.channel, p.message].every((v) => typeof v === 'string' && /^\d{15,22}$/.test(v)) ||
        !bot?.client?.guilds.cache.get(p.guild)?.channels.cache.get(p.channel)?.viewable
      )
        throw Error('この投稿は開けません。')
      return shell.openExternal('https://discord.com/channels/' + p.guild + '/' + p.channel + '/' + p.message)
    }
    case 'voiceNames':
      return speech.voices()
    case 'bouyomiSite':
      return shell.openExternal('https://chi.usamimi.info/Program/Application/BouyomiChan/')
    case 'bouyomiCheck':
      return bouyomi.request()
    case 'bouyomiInstall': {
      const pick = await dialog.showOpenDialog(win, {
        title: '棒読みちゃんのフォルダーに Plugin_Orbit.dll を追加',
        buttonLabel: '連携プラグインを追加',
        properties: ['openFile'],
        filters: [{ name: 'BouyomiChan.exe', extensions: ['exe'] }],
      })
      if (pick.canceled) return false
      await bouyomi.install(pick.filePaths[0])
      return true
    }
    case 'preview':
      return speech.synth(p)
    case 'prepareMic': {
      const room = bot?.voices.get(p.guild)
      if (!room || room.session !== p.session || (!p.probe && !room.canSpeak()))
        throw Error('接続と発言権限を確認してください。')
      micRequest = { guild: p.guild, session: p.session, until: Date.now() + 25000 }
      return
    }
    case 'endProbe':
      micRequest = null
      return
    case 'init': {
      const profiles = accounts.list()
      const saved = accounts.hasSaved
      const profile = profiles.find((item) => item.saved)
      return {
        saved,
        profiles,
        unreadable: !!accounts.unreadable,
        members: profile?.members,
        content: profile?.content,
        version: app.getVersion(),
        desktop: desktop.status(saved),
        perm,
      }
    }
    case 'desktop':
      return desktop.status(accounts.hasSaved)
    case 'saveDesktop': {
      const status = desktop.save(p, accounts.hasSaved)
      updates.configure(status.updates)
      return status
    }
    case 'updateStatus':
      return updates.status()
    case 'updateApp':
      return updates.run(p.action)
    case 'portal':
      return shell.openExternal('https://discord.com/developers/applications')
    case 'botPortal': {
      const id = bot?.client?.user?.id
      if (!/^\d{15,22}$/.test(id)) throw Error('Bot に接続してください。')
      return shell.openExternal('https://discord.com/developers/applications/' + id + '/bot')
    }
    case 'invite': {
      const id = bot?.client?.user?.id
      if (!id) throw Error('Bot に接続してください。')
      return shell.openExternal(
        'https://discord.com/oauth2/authorize?client_id=' + id + '&scope=bot&permissions=8',
      )
    }
    case 'accounts':
      return accounts.list()
    case 'activate':
      return accounts.activate(p.id)
    case 'forget':
      accounts.forget(p.id)
      checkSaved()
      return accounts.list()
    case 'logout':
      return accounts.close(p.id || accounts.active)
    case 'logoutAll':
      return accounts.closeAll()
    case 'connectSaved':
      return accounts.connectSaved()
    case 'connect': {
      const info = await accounts.connect(p)
      checkSaved()
      return info
    }
    default:
      if (!bot) throw Error('Bot に接続してください。')
      return bot.run(op, p)
  }
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.setAppUserModelId('jp.orbit.discordconsole')
  app.whenReady().then(() => {
    const store = new Store(path.join(app.getPath('userData'), 'workspace'), safeStorage)
    accounts = new Accounts({
      file: path.join(app.getPath('userData'), 'connection.bin'),
      codec: safeStorage,
      store,
      emit,
      disconnect: (id, name) => desktop?.disconnected(id, name),
    })
    session.defaultSession.setPermissionRequestHandler((c, p, cb, d) => {
      cb(
        speakerAllowed(c, p) ||
          (micAllowed(c, p) && d.mediaTypes?.length === 1 && d.mediaTypes[0] === 'audio'),
      )
    })
    session.defaultSession.setPermissionCheckHandler(
      (c, p, _origin, d) => speakerAllowed(c, p) || (micAllowed(c, p) && d.mediaType !== 'video'),
    )
    ipcMain.on('microphone', (event, guild, id, pcm) => {
      if (!trusted(event)) return
      const room = accounts.current?.voices.get(guild)
      if (room && room.session === id) room.accept(pcm)
    })
    ipcMain.on('quiet', (event, guild, id, all) => {
      if (!trusted(event)) return
      const room = accounts.current?.voices.get(guild)
      if (!room || room.session !== id) return
      micRequest = null
      room.setMic(false)
      if (all === 'mic') return
      room.setListen(false)
      if (all) {
        room.setAuto(null)
        room.stop()
      }
    })
    ipcMain.handle('orbit', async (event, op, p = {}) => {
      if (!trusted(event)) return { error: '操作を許可できません。' }
      if (op === 'draft' || op === 'endProbe') {
        try {
          return { data: await dispatch(op, p) }
        } catch (e) {
          return { error: readableError(e) }
        }
      }
      if (busy) return { error: '処理中です。少し待ってからもう一度お試しください。' }
      const command = Symbol()
      busy = command
      try {
        return { data: await dispatch(op, p) }
      } catch (e) {
        return { error: readableError(e) }
      } finally {
        if (busy === command) busy = null
      }
    })
    win = new BrowserWindow({
      width: 1240,
      height: 840,
      minWidth: 1000,
      minHeight: 720,
      backgroundColor: '#10111b',
      icon: path.join(__dirname, 'orbit.ico'),
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        devTools: !app.isPackaged,
      },
    })
    win.removeMenu()
    desktop = new Desktop(require('electron'), store, win, silence)
    updates = new Updates(
      app.isPackaged && process.platform === 'win32' ? require('electron-updater').autoUpdater : null,
      app.getVersion(),
      emit,
    )
    updates.configure(desktop.options.updates)
    // Quitting from the tray or the updater skips window-all-closed. Flush
    // drafts and statistics on explicit quit and on a Windows session end.
    const shutdown = () => {
      updates.dispose()
      accounts.closeAll()
    }
    app.once('will-quit', shutdown)
    win.once('session-end', shutdown)
    win.webContents.on('render-process-gone', resetRenderer)
    win.webContents.on('did-start-loading', resetRenderer)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.once('ready-to-show', () => win.show())
    win.loadURL(entry)
  })
  app.on('window-all-closed', () => app.quit())
}
