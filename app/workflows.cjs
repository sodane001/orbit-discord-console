const { Events, Partials, escapeMarkdown } = require('discord.js')
const { defaults, autoSettings, welcomeText, warningEntry, roleUsage } = require('./automation-rules.cjs')
const { Panels, assignable, postChannel, allowedMentions } = require('./panels.cjs')
const { TemporaryVoice } = require('./temp-voice.cjs')
const account = (m) => escapeMarkdown(m.displayName || m.user?.username || '不明') + '（' + m.id + '）'

class Workflows {
  static partials = [Partials.Message, Partials.GuildMember, Partials.User]
  constructor(bot, error) {
    this.bot = bot
    this.error = error
    this.panels = new Panels(this)
    this.voice = new TemporaryVoice(this)
    this.listeners = []
    this.reports = new Map()
  }
  data(id) {
    return this.bot.data(id)
  }
  settings(g) {
    return this.data(g.id).read('automation', defaults)
  }
  roleUsage(g) {
    const bots = [this.bot, ...(this.bot.otherGuildBots?.(g.id) || [])]
    return roleUsage(
      bots.map((bot) => {
        const data = bot.data(g.id)
        return {
          options: data.read('automation', defaults),
          panels: data.read('panels', []),
          tickets: data.read('tickets', []),
        }
      }),
    )
  }
  connected(g) {
    return !!(g.available && this.client?.isReady() && this.client.guilds.cache.get(g.id) === g)
  }
  stop() {
    for (const [event, listener] of this.listeners) this.client?.off(event, listener)
    this.listeners = []
    this.client = null
    this.voice.stop()
    this.reports.clear()
  }
  fail(g, e) {
    const text = this.error(e)
    const key = g?.id + ':' + text
    if (Date.now() - (this.reports.get(key) || 0) < 60000) return
    this.reports.set(key, Date.now())
    this.bot.emit('error', (g?.name || '自動管理') + ' ・ ' + text)
  }
  start(c) {
    this.client = c
    const on = (event, handler) => {
      const listener = (...args) => {
        if (this.client !== c) return
        Promise.resolve()
          .then(() => this.client === c && handler(...args))
          .catch((e) => this.fail(args[0]?.guild, e))
      }
      this.listeners.push([event, listener])
      c.on(event, listener)
    }
    const reconcile = (g) => {
      if (!g.available) return
      this.voice.reconcile(g)
      const data = this.data(g.id)
      const tickets = data.read('tickets', [])
      const remaining = tickets.filter((t) => g.channels.cache.has(t.channel))
      if (tickets.length !== remaining.length) data.write('tickets', remaining)
    }
    const recover = () => {
      for (const g of c.guilds.cache.values()) {
        try {
          reconcile(g)
        } catch (e) {
          this.fail(g, e)
        }
      }
    }
    on(Events.GuildCreate, reconcile)
    on(Events.GuildAvailable, reconcile)
    on(Events.ShardResume, recover)
    on(Events.ShardReady, recover)
    on(Events.GuildMemberAdd, (m) => this.memberEvent(m, true))
    on(Events.GuildMemberRemove, (m) => this.memberEvent(m, false))
    on(Events.GuildMemberUpdate, (old, m) => this.updated(old, m))
    on(Events.MessageDelete, (m) => this.message(m, '削除'))
    on(Events.MessageBulkDelete, (messages, channel) =>
      this.message(
        messages.first() || { channelId: channel.id, guild: channel.guild },
        '一括削除 ' + messages.size + ' 件',
        true,
      ),
    )
    on(Events.MessageUpdate, (a, b) => {
      if (b.editedTimestamp && (!a || b.editedTimestamp !== a.editedTimestamp || a.content !== b.content))
        return this.message(b, '編集')
    })
    on(Events.InteractionCreate, (i) => this.panels.handle(i))
    on(Events.VoiceStateUpdate, async (old, state) => {
      if (old.channelId === state.channelId) return
      const name = state.member ? account(state.member) : state.id
      const desc =
        old.channelId && state.channelId
          ? '移動 <#' + old.channelId + '> → <#' + state.channelId + '>'
          : state.channelId
            ? '参加 <#' + state.channelId + '>'
            : '退出 <#' + old.channelId + '>'
      await Promise.all([
        this.log(state.guild, 'voice', 'VC ' + desc + ' ・ ' + name),
        this.voice.changed(old, state),
      ])
    })
    on(Events.ChannelDelete, (ch) => {
      if (!ch.guild) return
      const data = this.data(ch.guild.id)
      for (const [key, property] of [
        ['tickets', 'channel'],
        ['panels', 'channel'],
        ['temporary', 'id'],
      ]) {
        const list = data.read(key, [])
        if (list.some((item) => item[property] === ch.id))
          data.write(
            key,
            list.filter((item) => item[property] !== ch.id),
          )
      }
    })
    recover()
  }
  async log(g, kind, text) {
    if (!g || !this.connected(g)) return
    const opt = this.settings(g)
    if (!opt.logs || !opt.types.includes(kind)) return
    try {
      await postChannel(g, opt.logs).send({
        content: ('**Orbit** ・ ' + text).slice(0, 2000).toWellFormed(),
        allowedMentions,
        flags: 4,
      })
    } catch (e) {
      this.fail(g, e)
    }
  }
  async message(m, verb, bulk = false) {
    if (!m.guild || !m.channelId || m.channelId === this.settings(m.guild).logs) return
    const detail = bulk ? '' : ' ・ ID ' + m.id + (m.author ? ' ・ 投稿者 ' + m.author.id : '')
    return this.log(m.guild, 'messages', '投稿' + verb + ' <#' + m.channelId + '>' + detail)
  }
  async addRole(m, id) {
    if (!id || m.pending || m.user?.bot || m.roles.cache.has(id)) return
    const role = assignable(m.guild, id, this.roleUsage(m.guild))
    await m.roles.add(role, 'Orbit Desktop ・ 参加時の自動付与')
  }
  async memberEvent(m, joined) {
    const g = m.guild
    if (!this.connected(g)) return
    const opt = this.settings(g)
    const template = joined ? opt.join : opt.leave
    const tasks = [this.log(g, 'members', (joined ? '参加' : '退出') + ' ・ ' + account(m))]
    if (!m.user?.bot) {
      if (joined) tasks.push(this.addRole(m, opt.role))
      if (template && opt.welcome)
        tasks.push(
          Promise.resolve().then(() =>
            postChannel(g, opt.welcome).send({
              content: welcomeText(template, m),
              allowedMentions,
            }),
          ),
        )
    }
    await Promise.all(tasks)
  }
  async updated(old, m) {
    const g = m.guild
    if (!this.connected(g)) return
    const roles = (member) => new Set([...member.roles.cache.keys()].filter((id) => id !== g.id))
    const a = roles(old),
      b = roles(m)
    const delta = (x, y, prefix) => [...x].filter((id) => !y.has(id)).map((id) => prefix + '<@&' + id + '>')
    const changes = old.partial ? [] : [...delta(b, a, '＋'), ...delta(a, b, '−')]
    const tasks = []
    if (old.pending && !m.pending) tasks.push(this.addRole(m, this.settings(g).role))
    if (changes.length)
      tasks.push(this.log(g, 'roles', 'ロール変更 ・ ' + account(m) + ' ・ ' + changes.join(' ')))
    await Promise.all(tasks)
  }
  async warn(g, p) {
    if (!/^\d{15,22}$/.test(p.member)) throw Error('メンバーを指定してください。')
    const m = await g.members.fetch({ user: p.member, force: true })
    if (m.user.bot) throw Error('Bot は警告の対象外です。')
    const data = this.data(g.id)
    const key = 'warnings_' + p.member
    const old = data.read(key, [])
    const entry = warningEntry(old, p)
    const opt = this.settings(g)
    const apply = !entry.reset && opt.threshold > 0 && entry.total >= opt.threshold
    if (apply && p.confirmThreshold !== opt.threshold)
      throw Error('自動タイムアウト設定を確認してから実行してください。')
    if (apply) entry.timeout = 'pending'
    const history = [entry, ...old].slice(0, 100)
    data.write(key, history)
    if (apply) {
      try {
        if (!m.moderatable) throw Error('タイムアウトの権限を確認してください。')
        if (m.communicationDisabledUntilTimestamp >= Date.now() + opt.minutes * 60000)
          entry.timeout = 'retained'
        else {
          await m.timeout(opt.minutes * 60000, 'Orbit Desktop ・ ' + entry.reason)
          entry.timeout = 'ok'
        }
      } catch {
        entry.timeout = 'failed'
      }
      data.write(key, history)
    }
    await this.log(
      g,
      'actions',
      (entry.reset ? '警告をリセット' : '警告 ' + entry.points + ' 点') +
        ' ・ ' +
        account(m) +
        ' ・ 累計 ' +
        entry.total +
        ' 点',
    )
    return history
  }
  run(g, op, p) {
    const data = this.data(g.id)
    switch (op) {
      case 'workflows':
        return {
          usage: this.roleUsage(g),
          options: this.settings(g),
          panels: data.read('panels', []),
          tickets: data.read('tickets', []),
          temporary: data.read('temporary', []),
        }
      case 'saveWorkflows': {
        const opt = autoSettings(p.settings)
        if (
          (opt.welcome || opt.role || opt.types.includes('members') || opt.types.includes('roles')) &&
          !this.bot.intents.members
        )
          throw Error('参加・退出やロールの監視には Server Members Intent が必要です。')
        if (opt.role) assignable(g, opt.role, this.roleUsage(g))
        if (opt.welcome) postChannel(g, opt.welcome)
        if (opt.logs) postChannel(g, opt.logs)
        if (
          opt.lobby &&
          (g.channels.cache.get(opt.lobby)?.type !== 2 ||
            data.read('temporary', []).some((c) => c.id === opt.lobby))
        )
          throw Error('常設のボイスチャンネルを選択してください。')
        if (opt.category && g.channels.cache.get(opt.category)?.type !== 4)
          throw Error('カテゴリーを確認してください。')
        return data.write('automation', opt)
      }
      case 'releaseTemporary':
        return this.voice.release(g, p.id)
      case 'createPanel':
        return this.panels.create(g, p)
      case 'disablePanel':
        return this.panels.disable(g, p.id)
      case 'closeTicket':
        return this.panels.close(g, p.id)
      case 'warnings': {
        if (!/^\d{15,22}$/.test(p.member)) throw Error('メンバーを指定してください。')
        const { threshold, minutes } = this.settings(g)
        return { history: data.read('warnings_' + p.member, []), threshold, minutes }
      }
      case 'warn':
        return this.warn(g, p)
    }
  }
}
module.exports = { Workflows }
