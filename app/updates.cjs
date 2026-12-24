// The packaged GitHub provider reads app-update.yml. The renderer cannot choose
// a feed, an executable or a download path.
function releaseIsValid(info, current) {
  if (typeof info?.version !== 'string' || !/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(info.version)) return false
  const parts = current.split('.').map(Number)
  const diff = info.version
    .split('.')
    .map((s, i) => Number(s) - parts[i])
    .find((v) => v !== 0)
  if (!(diff > 0) || info.files?.length !== 1 || info.packages) return false
  const file = info.files[0]
  return (
    file?.url === 'Orbit-Setup-' + info.version + '.exe' &&
    typeof file.sha512 === 'string' &&
    /^[a-zA-Z0-9+/]{86}==$/.test(file.sha512) &&
    (!info.path || info.path === file.url) &&
    (!info.sha512 || info.sha512 === file.sha512)
  )
}
class Updates {
  constructor(updater, version, emit) {
    this.updater = updater
    this.version = version
    this.emit = emit
    this.state = { phase: updater ? 'idle' : 'disabled' }
    this.auto = false
    if (!updater) return
    Object.assign(updater, {
      allowPrerelease: false,
      allowDowngrade: false,
      disableWebInstaller: true,
      autoDownload: false,
      autoInstallOnAppQuit: false,
      autoRunAppAfterInstall: true,
      logger: null,
    })
    updater.on('error', () => {
      if (this.state.phase === 'installing') this.set('error')
    })
    updater.on('download-progress', (event) => {
      const percent = Math.max(0, Math.min(100, Math.floor(event.percent || 0)))
      if (this.state.phase === 'downloading' && this.state.percent !== percent)
        this.set('downloading', { version: this.state.version, percent })
    })
  }
  set(phase, extra = {}) {
    this.state = { phase, ...extra }
    this.emit('updateStatus', this.status())
  }
  status() {
    return { ...this.state, auto: this.auto }
  }
  configure(enabled) {
    if (!this.updater || this.auto === !!enabled) return
    this.auto = !!enabled
    this.updater.autoInstallOnAppQuit = this.auto
    this.dispose()
    if (this.auto) {
      // A manual download does not attach the updater's normal-quit hook.
      // Let it verify the cached file again if automatic installation was enabled later.
      if (this.state.phase === 'ready' && !this.installHook) this.run('download')
      this.first = setTimeout(() => this.background(), 5000)
      this.timer = setInterval(() => this.background(), 6 * 60 * 60 * 1000)
      this.first.unref()
      this.timer.unref()
    }
  }
  background() {
    if (!this.auto || this.task || ['ready', 'installing'].includes(this.state.phase)) return
    this.run('check')
  }
  run(action) {
    if (!this.updater) throw Error('アプリの更新は Windows インストール版で利用できます。')
    if (this.task || this.state.phase === 'installing') return this.status()
    if (action === 'install') {
      if (this.state.phase !== 'ready') throw Error('更新のダウンロードを完了してください。')
      this.set('installing', { version: this.state.version })
      try {
        this.updater.quitAndInstall(false, true)
      } catch {
        this.set('error')
      }
      return this.status()
    }
    if (action === 'check' && this.state.phase === 'ready') return this.status()
    if (action === 'download' && !['available', 'ready'].includes(this.state.phase))
      throw Error('先にアプリの更新を確認してください。')
    if (action !== 'check' && action !== 'download') throw Error('更新操作を確認してください。')
    this.task = (action === 'check' ? this.check() : this.download(this.state.version))
      .catch((e) => this.set(e?.code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' ? 'missing' : 'error'))
      .finally(() => {
        this.task = null
      })
    return this.status()
  }
  async check() {
    this.set('checking')
    const result = await this.updater.checkForUpdates()
    if (!result) return this.set('error')
    if (!result.isUpdateAvailable) return this.set('current')
    const info = result.updateInfo
    if (!releaseIsValid(info, this.version)) return this.set('invalid')
    if (this.auto) return this.download(info.version)
    this.set('available', { version: info.version })
  }
  async download(version) {
    this.set('downloading', { version, percent: 0 })
    const files = await this.updater.downloadUpdate()
    if (!files?.length) return this.set('error')
    this.installHook = this.installHook || this.updater.autoInstallOnAppQuit
    this.set('ready', { version })
  }
  dispose() {
    clearTimeout(this.first)
    clearInterval(this.timer)
  }
}
module.exports = { Updates, releaseIsValid }
