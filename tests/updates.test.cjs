const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { Updates, releaseIsValid } = require('../app/updates.cjs')
const file = { url: 'Orbit-Setup-2.1.0.exe', sha512: Buffer.alloc(64, 24).toString('base64') }
const info = { version: '2.1.0', files: [file], path: file.url, sha512: file.sha512 }

function fixture(t) {
  const log = []
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: async () => ({ isUpdateAvailable: true, updateInfo: info }),
    downloadUpdate: async () => {
      updater.emit('download-progress', { percent: 78.5 })
      return [file.url]
    },
    quitAndInstall: (...args) => log.push(args),
  })
  const service = new Updates(updater, '2.0.0', (name, status) => log.push([name, status]))
  t.after(() => service.dispose())
  return { log, service, updater }
}

test('Manual update downloads only after request, reports progress and asks installer to restart', async (t) => {
  const { log, service, updater } = fixture(t)
  assert.equal(service.status().phase, 'idle')
  assert.equal(updater.autoDownload, false)
  assert.equal(updater.autoInstallOnAppQuit, false)
  assert.throws(() => service.run('install'))
  assert.throws(() => service.run('download'))
  assert.equal(service.run('check').phase, 'checking')
  assert.equal(service.run('check').phase, 'checking')
  await service.task
  assert.equal(service.status().phase, 'available')
  service.run('download')
  await service.task
  assert.ok(log.some(([, s]) => s.percent === 78))
  assert.deepEqual(service.status(), { phase: 'ready', version: '2.1.0', auto: false })
  service.run('install')
  assert.deepEqual(log.at(-1), [false, true])
  updater.emit('error', Error('install'))
  assert.equal(service.status().phase, 'error')
})
test('Automatic checks apply on normal quit only if enabled and never trigger an unsolicited restart', async (t) => {
  const { log, service, updater } = fixture(t)
  service.background()
  assert.deepEqual(log, [])
  service.configure(true)
  service.background()
  await service.task
  assert.equal(service.status().phase, 'ready')
  assert.ok(updater.autoInstallOnAppQuit)
  assert.ok(log.every(([name]) => name === 'updateStatus'))
  service.configure(false)
  assert.equal(updater.autoInstallOnAppQuit, false)
  assert.equal(service.status().auto, false)
})
test('Only the next stable Windows installer with matching name and SHA-512 can be downloaded', async (t) => {
  assert.ok(releaseIsValid(info, '2.0.0'))
  for (const bad of [
    undefined,
    { ...info, version: '2.2.0-rc1' },
    { ...info, files: [file, file] },
    { ...info, files: [{ ...file, sha512: '' }] },
    { ...info, files: [{ ...file, url: 'https://example.org/file.exe' }] },
    { ...info, path: 'unrelated.exe' },
    { ...info, packages: {} },
  ])
    assert.equal(releaseIsValid(bad, '2.0.0'), false)
  for (const current of ['2.1.0', '2.1.5', '2.10.0', '3.0.0'])
    assert.equal(releaseIsValid(info, current), false)
  const { service, updater } = fixture(t)
  service.configure(true)
  updater.checkForUpdates = async () => ({ isUpdateAvailable: true, updateInfo: { ...info, files: [] } })
  service.background()
  await service.task
  assert.equal(service.status().phase, 'invalid')
  updater.checkForUpdates = async () => ({ isUpdateAvailable: false })
  service.background()
  await service.task
  assert.equal(service.status().phase, 'current')
})
test('A missing manifest, interrupted download and offline check are recoverable. Development builds cannot install', async (t) => {
  const { service, updater } = fixture(t)
  const original = updater.checkForUpdates
  updater.checkForUpdates = async () => {
    throw Object.assign(Error('internal'), { code: 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' })
  }
  service.run('check')
  await service.task
  assert.equal(service.status().phase, 'missing')
  updater.checkForUpdates = async () => {
    throw Error('internal')
  }
  service.run('check')
  await service.task
  assert.deepEqual(service.status(), { phase: 'error', auto: false })
  updater.checkForUpdates = original
  updater.downloadUpdate = async () => {
    throw Error('interrupted')
  }
  service.configure(true)
  service.background()
  await service.task
  assert.equal(service.status().phase, 'error')
  const development = new Updates(null, '2.0.0', () => {})
  development.configure(true)
  assert.equal(development.status().phase, 'disabled')
  assert.throws(() => development.run('check'))
  assert.throws(() => development.run('install'))
})
