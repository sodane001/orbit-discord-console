// Check the exact installer and metadata produced by "npm run dist" with
// electron-updater. Only loopback traffic is allowed. Never run an installer.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { once } = require('node:events')
const { spawnSync } = require('node:child_process')
const { version, build } = require('../package.json')

if (!process.versions.electron) {
  fs.mkdirSync('build', { recursive: true })
  const profile = fs.mkdtempSync(path.resolve('build', 'local-updater-'))
  try {
    const result = spawnSync(
      require('electron'),
      [__filename, '--user-data-dir=' + profile, '--no-proxy-server'],
      {
        windowsHide: true,
        stdio: 'inherit',
        timeout: 90000,
      },
    )
    if (result.error) throw result.error
    assert.equal(result.status, 0)
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
} else {
  const { app } = require('electron')
  const { NsisUpdater } = require('electron-updater')
  const { ElectronHttpExecutor } = require('electron-updater/out/electronHttpExecutor')
  const { Updates } = require('../app/updates.cjs')
  const file = `Orbit-Setup-${version}.exe`
  const setup = path.resolve('release', file)
  const config = path.resolve('release', 'win-unpacked', 'resources', 'app-update.yml')
  const profile = app.getPath('userData')
  const base = `/${build.publish.owner}/${build.publish.repo}/releases`
  const tag = 'v' + version
  const release = base + '/download/' + tag + '/'
  let corrupt = true,
    downloads = 0
  const entry = http.createServer((req, res) => {
    if (req.url !== '/' + file) {
      res.writeHead(404)
      return res.end()
    }
    downloads++
    if (corrupt) return res.end('an incomplete download')
    res.writeHead(200, {
      'content-length': fs.statSync(setup).size,
      'content-type': 'application/octet-stream',
    })
    fs.createReadStream(setup).pipe(res)
  })
  async function local() {
    assert.equal(path.dirname(profile), path.resolve('build'))
    let quitHandler
    const adapter = {
      version: '1.9.99',
      name: 'Orbit simulated updater',
      isPackaged: true,
      whenReady: () => app.whenReady(),
      appUpdateConfigPath: config,
      userDataPath: profile,
      baseCachePath: profile,
      onQuit: (fn) => {
        quitHandler = fn
      },
      quit: () => assert.fail('An update check must not quit the app'),
    }
    const updater = new NsisUpdater(null, adapter)
    const installs = []
    updater.doInstall = (options) => {
      installs.push(options)
      return true
    }
    updater.disableDifferentialDownload = true
    const executor = new ElectronHttpExecutor()
    entry.listen(0, '127.0.0.1')
    await once(entry, 'listening')
    updater.httpExecutor = {
      async request({ hostname, path: route }) {
        assert.equal(hostname, 'github.com')
        route = route.split('?')[0]
        if (route === base + '.atom')
          return `<feed><entry><title>Orbit</title><link href="https://github.com${base}/tag/${tag}"/><content>Local test</content></entry></feed>`
        if (route === base + '/latest') return JSON.stringify({ tag_name: tag })
        if (route === release + 'latest.yml')
          return fs.readFileSync(path.resolve('release', 'latest.yml'), 'utf8')
        assert.fail('Unexpected release request ' + route)
      },
      async download(url, destination, options) {
        assert.equal(url.href, 'https://github.com' + release + file)
        assert.ok(path.resolve(destination).startsWith(profile + path.sep))
        const local = new URL(`http://127.0.0.1:${entry.address().port}/${file}`)
        return executor.download(local, destination, options)
      },
    }
    let lastError
    const progress = []
    const updates = new Updates(updater, adapter.version, (_, s) => progress.push(s))
    updater.on('error', (e) => {
      lastError = e
    })
    try {
      updates.run('check')
      await updates.task
      assert.equal(updates.state.phase, 'available', lastError?.stack)
      assert.equal(updates.state.version, version)
      assert.equal(downloads, 0)
      updates.run('download')
      await updates.task
      assert.equal(updates.state.phase, 'error')
      assert.equal(downloads, 1)
      assert.match(lastError?.message, /checksum|sha512/i)
      assert.equal(installs.length, 0)
      assert.equal(quitHandler, undefined)
      console.log('Incomplete download rejected by electron-updater')
      corrupt = false
      updates.configure(true)
      updates.background()
      await updates.task
      assert.equal(updates.state.phase, 'ready', lastError?.stack)
      assert.equal(downloads, 2)
      assert.ok(progress.some((s) => s.percent === 100))
      assert.equal(fs.statSync(updater.installerPath).size, fs.statSync(setup).size)
      assert.equal(installs.length, 0)
      assert.ok(quitHandler)
      quitHandler(0)
      assert.equal(installs.length, 1)
      assert.equal(installs[0].isSilent, true)
      console.log(
        'Packaged GitHub provider, real manifest, verified local download and simulated normal quit OK',
        version,
      )
    } finally {
      updates.dispose()
      entry.close()
      entry.closeAllConnections()
    }
  }
  app
    .whenReady()
    .then(local)
    .then(
      () => app.exit(0),
      (err) => {
        console.error(err)
        app.exit(1)
      },
    )
}
