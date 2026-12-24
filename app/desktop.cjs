const path = require('node:path')
const initial = {
  tray: false,
  startup: false,
  reconnect: false,
  notifications: false,
  shortcuts: false,
  updates: false,
}
const icon = path.join(__dirname, 'orbit.ico')
class Desktop {
  constructor(electron, store, win, silence) {
    this.runtime = electron
    this.data = store.scope('orbit', 'desktop')
    this.win = win
    this.silence = silence
    this.options = { ...initial }
    this.notified = new Map()
    this.keys = new Map()
    try {
      this.options = { ...initial, ...this.data.read('options', {}) }
    } catch {
      this.options = { ...initial }
      this.problem = 'アプリ設定を読み込めませんでした。設定を確認してください。'
    }
    try {
      this.applyTray(this.options.tray)
    } catch {
      this.options.tray = false
      this.problem = 'タスクトレイに表示できませんでした。アプリ設定を確認してください。'
    }
    try {
      this.applyShortcuts(this.options.shortcuts)
    } catch (e) {
      this.options.shortcuts = false
      this.problem = e.message
    }
    electron.app.on('before-quit', () => {
      this.quitting = true
    })
    electron.app.on('will-quit', () => this.dispose())
    win.on('close', (event) => {
      if (!this.tray || this.quitting) return
      event.preventDefault()
      this.silence()
      win.hide()
    })
    electron.app.on('second-instance', () => this.show())
  }
  show() {
    if (this.win.isDestroyed()) return
    if (this.win.isMinimized()) this.win.restore()
    this.win.show()
    this.win.focus()
  }
  applyShortcuts(enabled) {
    const keys = this.runtime.globalShortcut
    if (!enabled) {
      for (const name of this.keys.keys()) keys.unregister(name)
      this.keys.clear()
      return
    }
    if (this.keys.size) return
    const shortcuts = [
      ['Control+Alt+O', () => this.show()],
      ['Control+Alt+M', () => this.silence('mic')],
      ['Control+Alt+S', () => this.silence('stop')],
    ]
    for (const [name, fn] of shortcuts) {
      try {
        if (!keys.register(name, fn)) throw Error()
        this.keys.set(name, fn)
      } catch {
        this.applyShortcuts(false)
        throw Error(name + ' を登録できません。他のアプリのショートカットを確認してください。')
      }
    }
  }
  applyTray(enabled) {
    const { Tray, Menu, app } = this.runtime
    if (enabled && !this.tray) {
      const tray = new Tray(icon)
      try {
        tray.setToolTip('Orbit ・ Discord Bot 管理コンソール')
        tray.setContextMenu(
          Menu.buildFromTemplate([
            { label: 'Orbit を開く', click: () => this.show() },
            { label: 'マイクと受信を停止', click: () => this.silence() },
            { type: 'separator' },
            { label: 'すべて切断して終了', click: () => app.quit() },
          ]),
        )
        tray.on('click', () => this.show())
        this.tray = tray
      } catch (e) {
        tray.destroy()
        throw e
      }
    }
    if (!enabled && this.tray) {
      this.tray.destroy()
      this.tray = null
      if (!this.win.isVisible() && !this.quitting) this.show()
    }
  }
  status(saved) {
    const { app } = this.runtime
    return { ...this.options, canStart: app.isPackaged, canConnect: !!saved, problem: this.problem }
  }
  startup(enabled) {
    const { app } = this.runtime
    if (!app.isPackaged) throw Error('自動起動はインストール版で設定してください。')
    app.setLoginItemSettings({ openAtLogin: enabled, name: 'Orbit', path: process.execPath })
  }
  save(p, saved) {
    const next = Object.fromEntries(Object.keys(initial).map((k) => [k, !!p[k]]))
    if (next.reconnect && !saved) throw Error('自動接続には接続情報の保存が必要です。')
    const prev = this.options
    if (next.shortcuts && !prev.shortcuts) this.applyShortcuts(true)
    try {
      this.applyTray(next.tray)
      if (next.startup !== prev.startup) this.startup(next.startup)
      this.data.write('options', next)
      if (!next.shortcuts && prev.shortcuts) this.applyShortcuts(false)
      this.options = next
      this.problem = null
    } catch (e) {
      this.applyShortcuts(prev.shortcuts)
      this.applyTray(prev.tray)
      if (next.startup !== prev.startup && this.runtime.app.isPackaged) this.startup(prev.startup)
      throw Error('アプリ設定を保存できません。インストール先と Windows の設定を確認してください。')
    }
    return this.status(saved)
  }
  disconnected(key, name) {
    const { Notification } = this.runtime
    if (
      !this.options.notifications ||
      this.quitting ||
      !Notification.isSupported() ||
      Date.now() - (this.notified.get(key) || 0) < 60000
    )
      return
    try {
      const n = new Notification({
        title: 'Orbit ・ Bot の通信が切れました',
        body: (name || 'Bot') + ' の接続状態を確認してください。',
        icon,
      })
      n.on('click', () => this.show())
      n.show()
      this.notified.set(key, Date.now())
    } catch {
      /* Notifications can be disabled by Windows. */
    }
  }
  dispose() {
    this.quitting = true
    this.applyShortcuts(false)
    this.applyTray(false)
  }
}
module.exports = { Desktop }
