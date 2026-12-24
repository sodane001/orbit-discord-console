const { app, safeStorage, session } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { mockGateway } = require('./mock-gateway.cjs')
const profile = app.getPath('userData')
if (
  path.dirname(profile) !== path.resolve('build') ||
  !/^account-test-[a-f0-9-]+$/.test(path.basename(profile))
)
  throw Error('Expected isolated profile')
globalThis.virtual = mockGateway()
if (process.argv.includes('--hidden-test'))
  app.on('browser-window-created', (_, window) => {
    // Exercise the real renderer without taking focus from the desktop.
    window.show = () => {}
  })
app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_details, cb) =>
    cb({ cancel: true }),
  )
  if (process.argv.includes('--legacy-credential')) {
    const original = { token: 'fixture-one', members: true, content: false }
    fs.mkdirSync(profile, { recursive: true })
    fs.writeFileSync(
      path.join(profile, 'connection.bin'),
      safeStorage.encryptString(JSON.stringify(original)),
      { flag: 'wx' },
    )
  }
})
require('../app/main.cjs')
