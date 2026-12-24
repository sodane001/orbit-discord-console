const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { Store } = require('../app/store.cjs')
const { Desktop } = require('../app/desktop.cjs')

test('Tray close always silences devices. Explicit quit disposes icons. Startup and notifications are opt-in', () => {
  const log = []
  const runtime = {
    app: Object.assign(new EventEmitter(), {
      isPackaged: true,
      setLoginItemSettings: (p) => log.push(p.openAtLogin ? 'start' : 'stop'),
    }),
    Menu: { buildFromTemplate: (items) => items },
    Tray: class extends EventEmitter {
      setToolTip() {}
      setContextMenu(items) {
        this.items = items
      }
      destroy() {
        log.push('destroy')
      }
    },
    Notification: class extends EventEmitter {
      static isSupported() {
        return true
      }
      show() {
        log.push('notify')
      }
    },
  }
  const win = Object.assign(new EventEmitter(), {
    isVisible: () => false,
    isDestroyed: () => false,
    isMinimized: () => false,
    show: () => log.push('show'),
    hide: () => log.push('hide'),
    focus: () => log.push('focus'),
  })
  const d = new Desktop(runtime, new Store(), win, () => log.push('silent'))
  d.disconnected('a', 'Test A')
  assert.deepEqual(log, [])
  const settings = { tray: true, startup: true, notifications: true, reconnect: true }
  assert.throws(() => d.save(settings, false))
  d.save(settings, true)
  d.save(settings, true)
  d.disconnected('a', 'A')
  d.disconnected('a', 'A')
  d.disconnected('b', 'B')
  const close = { preventDefault: () => log.push('cancel') }
  win.emit('close', close)
  d.tray.emit('click')
  d.save({}, false)
  assert.deepEqual(log, [
    'start',
    'notify',
    'notify',
    'cancel',
    'silent',
    'hide',
    'show',
    'focus',
    'destroy',
    'show',
    'focus',
    'stop',
  ])
  d.save({ tray: true }, false)
  runtime.app.emit('before-quit')
  win.emit('close', close)
  runtime.app.emit('will-quit')
  assert.equal(d.tray, null)
  assert.equal(log.filter((line) => line === 'cancel').length, 1)
})

test('Global shortcuts only show Orbit or silence audio, release on quit and roll back conflicts', () => {
  const commands = new Map()
  const log = []
  let conflict = 'Control+Alt+M'
  const electron = {
    app: Object.assign(new EventEmitter(), { isPackaged: true }),
    globalShortcut: {
      register(key, f) {
        if (key === conflict || commands.has(key)) return false
        commands.set(key, f)
        return true
      },
      unregister: (key) => commands.delete(key),
    },
  }
  const win = Object.assign(new EventEmitter(), {
    isVisible: () => true,
    isDestroyed: () => false,
    isMinimized: () => false,
    show: () => log.push('show'),
    focus: () => log.push('focus'),
  })
  const store = new Store()
  const d = new Desktop(electron, store, win, (mode) => log.push(mode))
  assert.equal(commands.size, 0)
  assert.throws(() => d.save({ shortcuts: true }), /Alt\+M/)
  assert.equal(commands.size, 0)
  assert.equal(d.options.shortcuts, false)
  conflict = ''
  const save = store.write
  store.write = () => {
    throw Error('disk')
  }
  assert.throws(() => d.save({ shortcuts: true }))
  assert.equal(commands.size, 0)
  store.write = save
  d.save({ shortcuts: true })
  d.save({ shortcuts: true })
  assert.equal(commands.size, 3)
  for (const fn of commands.values()) fn()
  assert.deepEqual(log, ['show', 'focus', 'mic', 'stop'])
  d.save({})
  assert.equal(commands.size, 0)
  d.save({ shortcuts: true })
  electron.app.emit('will-quit')
  assert.equal(commands.size, 0)
})
