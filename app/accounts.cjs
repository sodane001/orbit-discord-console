const fs = require('node:fs')
const { ConsoleBot, readableError } = require('./service.cjs')
const { atomicWrite } = require('./store.cjs')

// Keep every credential in the main process. A v1 connection.bin is upgraded on the
// first successful save, never on launch. Stored and currently connected are separate states.
class Accounts {
  constructor({ file, codec, store, emit, disconnect, create }) {
    this.file = file
    this.codec = codec
    this.store = store
    this.emit = emit
    this.disconnect = disconnect
    this.create = create || ((publish) => new ConsoleBot(publish, store))
    this.sessions = new Map()
    this.pending = new Set()
    this.generation = 0
    this.active = null
    this.saved = []
    if (!file || !fs.existsSync(file)) return
    try {
      const contents = JSON.parse(codec.decryptString(fs.readFileSync(file)))
      this.saved = contents.profiles || [{ ...contents, id: 'legacy', name: '保存済みの Bot' }]
      if (
        !Array.isArray(this.saved) ||
        this.saved.some(
          (p) =>
            typeof p?.id !== 'string' ||
            !p.id ||
            typeof p.name !== 'string' ||
            !p.name ||
            typeof p.token !== 'string' ||
            !p.token.trim(),
        ) ||
        new Set(this.saved.map((p) => p.id)).size !== this.saved.length
      )
        throw Error()
    } catch {
      this.saved = []
      this.unreadable = true
    }
  }
  get current() {
    return this.sessions.get(this.active)?.bot
  }
  get hasSaved() {
    return this.saved.length > 0
  }
  persist(profiles) {
    if (this.unreadable) throw Error('保存した情報を読み出せません。')
    if (profiles.length)
      atomicWrite(this.file, this.codec.encryptString(JSON.stringify({ version: 2, profiles })))
    else fs.rmSync(this.file, { force: true })
    this.saved = profiles
  }
  forget(id) {
    if (this.unreadable && id === 'invalid') {
      fs.rmSync(this.file, { force: true })
      this.unreadable = false
      return
    }
    this.persist(this.saved.filter((p) => p.id !== id))
  }
  list() {
    const ids = new Set([...this.sessions.keys(), ...this.saved.map((p) => p.id)])
    return [...ids].map((id) => {
      const session = this.sessions.get(id),
        profile = this.saved.find((p) => p.id === id)
      const { name, avatar, members, content } = session?.info || profile
      return {
        id,
        name,
        avatar,
        members: !!members,
        content: !!content,
        saved: !!profile,
        connected: !!session,
        active: this.active === id,
        online: !!session?.online,
      }
    })
  }
  forward(session, event, data) {
    const id = session.info?.id
    if (!id || this.sessions.get(id) !== session) return
    if (event === 'online') {
      session.online = data
      if (!data) this.disconnect?.(id, session.info.name)
      this.emit('accounts', this.list())
    }
    if (event === 'guilds') session.info.guilds = data
    if (id === this.active) this.emit(event, data)
    else if (event === 'notice' || event === 'error') this.emit(event, session.info.name + ' ・ ' + data)
  }
  activate(id) {
    const session = this.sessions.get(id)
    if (!session) throw Error('この Bot は接続されていません。')
    if (id !== this.active) this.silence()
    this.active = id
    const { info, online, bot } = session
    if (bot.client?.isReady?.() && bot.list) info.guilds = bot.list()
    if (bot.intents?.history !== undefined) info.historyContent = bot.intents.history
    return { ...info, online, profiles: this.list() }
  }
  async connect(p) {
    const profile = p.saved ? this.saved.find((item) => item.id === p.id) : null
    if (p.saved && !profile) throw Error('保存した接続情報が見つかりません。')
    const raw = profile?.token ?? p.token
    const token =
      typeof raw === 'string'
        ? raw
            .trim()
            .replace(/^Bot\s+/i, '')
            .trim()
        : ''
    if (!token) throw Error('Bot トークンを入力してください。')
    if ((p.saved || p.save) && this.unreadable)
      throw Error('既存の接続情報を読み出せません。削除するか、保存せずに接続してください。')
    const members = !!(p.members ?? profile?.members),
      content = !!(p.content ?? profile?.content)
    if (profile && this.sessions.has(profile.id)) return this.activate(profile.id)
    for (const [id, session] of this.sessions)
      if (session.bot.client?.token === token) {
        if (p.save && !this.saved.some((x) => x.id === id)) {
          const { name, avatar, members, content } = session.info
          this.persist([
            { id, name, avatar, token, members, content },
            ...this.saved.filter((x) => x.token.trim() !== token),
          ])
        }
        return this.activate(id)
      }
    const session = { online: true }
    const bot = (session.bot = this.create((event, data) => this.forward(session, event, data)))
    // Only use role IDs from other connected bots in this same Discord guild.
    bot.otherGuildBots = (guild) =>
      [...this.sessions.values()]
        .map((s) => s.bot)
        .filter((other) => other !== bot && other.client?.guilds?.cache.get(guild)?.available)
    this.pending.add(bot)
    try {
      const info = (session.info = await bot.connect(token, members, content))
      if (!this.pending.has(bot)) throw Error('接続を中止しました。')
      if (this.sessions.has(info.id)) {
        bot.close()
        return this.activate(info.id)
      }
      this.sessions.set(info.id, session)
      let warning = info.warning
      try {
        const remaining = this.saved.filter(
          (item) => item.id !== info.id && item.token.trim() !== token && item.id !== profile?.id,
        )
        if (p.saved || p.save) {
          const account = { id: info.id, name: info.name, avatar: info.avatar, token, members, content }
          this.persist([account, ...remaining])
        } else if (remaining.length !== this.saved.length) this.persist(remaining)
      } catch {
        warning = '接続情報の保存・更新に失敗しました。'
      }
      return { ...this.activate(info.id), warning }
    } catch (e) {
      if (session.info && this.sessions.get(session.info.id) === session)
        this.sessions.delete(session.info.id)
      bot.close()
      if (e?.message?.includes(token)) throw Error('Bot への接続に失敗しました。トークンを確認してください。')
      throw e
    } finally {
      this.pending.delete(bot)
    }
  }
  async connectSaved() {
    const failures = []
    const generation = this.generation
    let selected
    for (const p of this.saved.slice().reverse()) {
      if (generation !== this.generation) throw Error('接続を中止しました。')
      try {
        const info = await this.connect({ saved: true, id: p.id })
        selected = info.id
        if (info.warning) failures.push(info.name + ' ・ ' + info.warning)
      } catch (e) {
        failures.push(p.name + ' ・ ' + readableError(e))
      }
    }
    if (generation !== this.generation) throw Error('接続を中止しました。')
    if (!selected) throw Error(failures.join('\n') || '保存した Bot がありません。')
    return { ...this.activate(selected), warning: failures.join('\n') }
  }
  silence(mode = 'audio') {
    for (const { bot } of this.sessions.values()) {
      for (const room of bot.voices.values()) {
        room.setMic(false)
        if (mode !== 'mic') room.setListen(false)
        if (mode === 'stop') {
          room.setAuto(null)
          room.stop()
        }
      }
    }
  }
  close(id) {
    const session = this.sessions.get(id)
    if (session) {
      this.sessions.delete(id)
      session.bot.close()
      if (this.active === id) this.active = null
    }
    if (!this.active && this.sessions.size) return this.activate(this.sessions.keys().next().value)
    return this.active ? this.activate(this.active) : null
  }
  closeAll() {
    this.active = null
    this.generation++
    const sessions = [...this.sessions.values()]
    this.sessions.clear()
    for (const bot of this.pending) bot.close()
    this.pending.clear()
    for (const session of sessions) session.bot.close()
  }
}
module.exports = { Accounts }
