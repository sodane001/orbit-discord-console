const { Events } = require('discord.js')

const keys = ['members', 'messages', 'visits', 'peak', 'joins', 'leaves']
const counter = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0)
const two = (n) => String(n).padStart(2, '0')
function dateKey(d) {
  return [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-')
}
function dates(now) {
  const d = new Date(now)
  return Array.from({ length: 30 }, (_, i) =>
    dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + i - 29, 12)),
  )
}

// Keep aggregates only. Use calendar days on this computer even across clock changes.
// Absent days stay empty, so an offline Bot never produces a misleading zero.
class Statistics {
  constructor(bot, now = Date.now) {
    this.bot = bot
    this.now = now
    this.cache = new Map()
    this.dirty = new Set()
    this.failed = new Set()
    this.listeners = []
  }
  start(client) {
    this.stop()
    this.client = client
    const on = (event, handler) => {
      client.on(event, handler)
      this.listeners.push([event, handler])
    }
    const sample = () => {
      if (!client.isReady()) return
      for (const g of client.guilds.cache.values()) this.record(g)
    }
    on(Events.GuildCreate, (g) => this.record(g))
    on(Events.GuildAvailable, (g) => this.record(g))
    on(Events.GuildDelete, (g) => {
      this.flush()
      if (!this.dirty.has(g.id)) this.cache.delete(g.id)
    })
    on(Events.MessageCreate, (m) => {
      if (m.guild && m.author && !m.author.bot && !m.webhookId && !m.system) this.record(m.guild, 'messages')
    })
    on(Events.VoiceStateUpdate, (from, to) => {
      if (from.channelId === to.channelId) return
      const user = to.member?.user ?? client.users?.cache.get(to.id)
      const entered = !from.channelId && !!to.channelId && user?.bot === false && to.id !== client.user.id
      this.record(to.guild, entered ? 'visits' : undefined)
    })
    if (this.bot.intents?.members) {
      on(Events.GuildMemberAdd, (m) => this.record(m.guild, 'joins'))
      on(Events.GuildMemberRemove, (m) => this.record(m.guild, 'leaves'))
    }
    sample()
    this.timer = setInterval(sample, 600000)
    this.timer.unref()
  }
  stop() {
    for (const [event, handler] of this.listeners) this.client.off(event, handler)
    this.listeners = []
    clearInterval(this.timer)
    clearTimeout(this.writeTimer)
    this.writeTimer = null
    this.flush()
    this.client = null
    this.cache.clear()
    this.dirty.clear()
    this.failed.clear()
  }
  problem(id) {
    if (!this.failed.has(id))
      this.bot.emit('error', '統計の読み書きに失敗しました。保存先を確認してください。')
    this.failed.add(id)
  }
  read(g, now, today) {
    let cached = this.cache.get(g.id)
    if (!cached) {
      const raw = this.bot.data(g.id).read('statistics', {})
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('統計を読み込めません。')
      cached = { rows: raw }
      this.cache.set(g.id, cached)
    }
    if (cached.today !== today) {
      const range = dates(now)
      const rows = {}
      for (const day of range) {
        const old = cached.rows[day]
        if (old) rows[day] = Object.fromEntries(keys.map((k) => [k, old[k] == null ? null : counter(old[k])]))
      }
      cached.rows = rows
      cached.today = today
    }
    return cached.rows
  }
  record(g, field) {
    if (!g?.available || !this.client) return
    const now = this.now(),
      day = dateKey(new Date(now))
    try {
      const rows = this.read(g, now, day)
      const isNew = !rows[day]
      const row = (rows[day] ??= { members: 0, messages: 0, visits: 0, peak: 0, joins: null, leaves: null })
      const members = counter(g.memberCount)
      const peak = field === 'messages' && !isNew ? row.peak : Math.max(row.peak, this.occupancy(g))
      let changed = isNew || members !== row.members || peak !== row.peak || !!field
      if (this.bot.intents?.members && row.joins === null) {
        row.joins = row.leaves = 0
        changed = true
      }
      if (!changed) return
      row.peak = peak
      row.members = members
      if (field) row[field] = counter(row[field]) + 1
      this.dirty.add(g.id)
      this.scheduleWrite(15000)
    } catch {
      this.problem(g.id)
    }
  }
  scheduleWrite(delay) {
    if (this.writeTimer || !this.client) return
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null
      this.flush()
      if (this.dirty.size) this.scheduleWrite(60000)
    }, delay)
    this.writeTimer.unref()
  }
  occupancy(g) {
    let total = 0
    for (const state of g.voiceStates?.cache.values() || []) if (state.channelId) total++
    return total
  }
  flush() {
    for (const id of this.dirty) {
      try {
        this.bot.data(id).write('statistics', this.cache.get(id).rows)
        this.dirty.delete(id)
        this.failed.delete(id)
      } catch {
        this.problem(id)
      }
    }
  }
  report(g) {
    this.record(g)
    const now = this.now()
    let rows = {}
    try {
      rows = this.read(g, now, dateKey(new Date(now)))
    } catch {
      this.problem(g.id)
    }
    return {
      days: dates(now).map((date) => ({ date, ...rows[date] })),
      memberEvents: !!this.bot.intents?.members,
      problem: this.failed.has(g.id),
    }
  }
}
module.exports = { Statistics, dates }
