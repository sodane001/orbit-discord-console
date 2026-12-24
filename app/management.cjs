const { randomUUID } = require('node:crypto')
const { Routes } = require('discord.js')
const { structure, summary, planRestore, restore, pick, channelProps } = require('./structure.cjs')
const { labels, changeSet, verifyUndo, historyItem } = require('./journal.cjs')
const { raidPlan, applyRaid, readRule } = require('./raid.cjs')
const reason = 'Orbit Desktop'
const roleFields = ['name', 'hoist', 'mentionable', 'color', 'colors', 'position', 'permissions']
const blockedSettings = ['features', 'icon', 'splash', 'discovery_splash', 'banner']
class Management {
  constructor(bot, helpers) {
    this.bot = bot
    this.helpers = helpers
    this.preview = null
  }
  peers(g) {
    return this.bot.otherGuildBots?.(g.id) || []
  }
  raidOwner(g) {
    const owner = this.peers(g).find((bot) => bot.data(g.id).read('raid', null))
    return owner ? owner.client.user.username || owner.client.user.id : null
  }
  async read(g, op, ref, keys) {
    const api = g.client.rest
    if ((op === 'channel' || op === 'overwrite') && ref.channel) {
      const c = await g.channels.fetch(ref.channel, { force: true })
      if (!c) throw Error('チャンネルが見つかりません。')
      const channel = this.helpers.channel(c)
      if (op === 'channel')
        return pick(
          channel,
          keys.filter((k) => [...channelProps, 'position'].includes(k)),
        )
      const rule = channel.overwrites.find((o) => o.id === ref.target)
      return { overwrite: rule ? { allow: rule.allow, deny: rule.deny } : null }
    }
    if (op === 'role' && ref.role) {
      const role = await g.roles.fetch(ref.role, { force: true })
      if (!role?.editable) throw Error('ロールを編集できません。')
      return pick(
        this.helpers.role(role),
        keys.filter((k) => roleFields.includes(k)),
      )
    }
    if (op === 'saveSettings') {
      if (keys.some((k) => blockedSettings.includes(k))) return null
      return pick(
        await api.get(Routes.guild(g.id)),
        keys.filter((k) => this.helpers.settings.includes(k)),
      )
    }
    if (op === 'saveWidget')
      return pick(await api.get(Routes.guildWidgetSettings(g.id)), ['enabled', 'channel_id'])
    if (op === 'member' && ['nick', 'addRole', 'removeRole'].includes(ref.action)) {
      const m = await g.members.fetch({ user: ref.member, force: true })
      return ref.action === 'nick' ? { nickname: m.nickname } : { assigned: m.roles.cache.has(ref.role) }
    }
    if (op === 'saveWorkflows') return { settings: this.bot.flows.settings(g) }
    if (op === 'configureVoice') return { settings: this.bot.voiceSettings(g.id) }
    return null
  }
  record(g, item) {
    const data = this.bot.data(g.id)
    data.write('journal', [item, ...data.read('journal', [])].slice(0, 200))
  }
  async change(g, op, p) {
    // A single colour edit may change the whole Discord gradient. Journal
    // the complete palette so undo can compare and restore every stop.
    const keys = Object.keys(p.data || {}).map((k) => (op === 'role' && k === 'color' ? 'colors' : k))
    let before, after
    try {
      before = await this.read(g, op, p, keys)
    } catch {
      /* writing may still be allowed */
    }
    const result = await this.bot.perform(op, p)
    if (before) {
      try {
        after = await this.read(g, op, p, keys)
      } catch {
        /* record an irreversible entry */
      }
    }
    const diff = changeSet(before, after)
    const entry = historyItem(op, p, randomUUID(), diff)
    if (result?.failed?.length) entry.partial = result.failed.length
    try {
      this.record(g, entry)
    } catch {
      this.bot.emit('error', '操作は完了しましたが、履歴を保存できませんでした。')
    }
    return result
  }
  async undo(g, p) {
    const data = this.bot.data(g.id)
    const log = data.read('journal', [])
    const entry = log.find((item) => item.id === p.id)
    if (!entry?.before || entry.undone) throw Error('この操作は取り消せません。')
    const { ref, op, before } = entry
    verifyUndo(entry, await this.read(g, op, ref, Object.keys(before)))
    const input = { ...ref, guild: g.id }
    if (op === 'overwrite') Object.assign(input, before.overwrite || { remove: true })
    else if (op === 'member') {
      if (ref.action === 'nick') input.value = before.nickname
      else input.action = before.assigned ? 'addRole' : 'removeRole'
    } else if (op === 'saveWidget') {
      // Preserve the unedited half of a widget when reverting just one of its settings.
      Object.assign(input, await this.read(g, op, ref, []), before)
    } else if (op === 'saveWorkflows' || op === 'configureVoice') input.settings = before.settings
    else input.data = before
    await this.bot.perform(op, input)
    entry.undone = Date.now()
    data.write('journal', log)
    this.record(g, {
      id: randomUUID(),
      time: Date.now(),
      label: entry.label + ' を取り消し',
      target: entry.target,
    })
  }
  async current(g) {
    // Keep only objects returned by the fresh REST requests. Threads, managed temporary VCs
    // and open tickets are not suitable for a static server template.
    const roles = await g.roles.fetch()
    const channels = await g.channels.fetch()
    // Get Guild Channels can omit channels that are still present in the
    // gateway cache. A missing REST row alone is not evidence of deletion.
    const unavailable = [...g.channels.cache.values()]
      .filter((c) => !c.isThread() && !channels.get(c.id))
      .map((c) => c.id)
    const excluded = [
      ...unavailable,
      ...[...channels].filter(([, c]) => !c).map(([id]) => id),
      ...[this.bot, ...this.peers(g)].flatMap((bot) => {
        const data = bot.data(g.id)
        return [
          ...data.read('temporary', []).map((t) => t.id),
          ...data.read('tickets', []).map((t) => t.channel),
        ]
      }),
    ]
    return structure(
      {
        id: g.id,
        roles: [...roles.values()].map(this.helpers.role),
        channels: [...channels.values()].filter(Boolean).map(this.helpers.channel),
      },
      excluded,
    )
  }
  async backup(g, p) {
    const data = this.bot.data(g.id)
    const list = data.read('backups', [])
    if (list.length >= 10) throw Error('バックアップは 10 件までです。不要なものを削除してください。')
    const name = String(p.name || '').trim()
    if (!name || name.length > 64) throw Error('名前を 1～64 文字で入力してください。')
    const body = await this.current(g)
    const item = { id: randomUUID(), name, time: Date.now(), ...summary(body) }
    data.write('backup_' + item.id, body)
    data.write('backups', [item, ...list])
    return item
  }
  async review(g, p) {
    const data = this.bot.data(g.id)
    const item = data.read('backups', []).find((b) => b.id === p.id)
    if (!item) throw Error('バックアップが見つかりません。')
    if (data.read('raid', null) || this.raidOwner(g)) throw Error('先に荒らし対策を解除してください。')
    const body = data.read('backup_' + item.id)
    const current = await this.current(g)
    const token = randomUUID()
    const plan = planRestore(body, current, data.read('replacements', {}))
    this.preview = { token, guild: g.id, id: item.id, current, expires: Date.now() + 300000 }
    return { item, token, ...plan }
  }
  async restore(g, p) {
    const data = this.bot.data(g.id)
    const prev = this.preview
    this.preview = null
    if (
      !prev ||
      prev.token !== p.token ||
      prev.guild !== g.id ||
      prev.id !== p.id ||
      prev.expires < Date.now() ||
      data.read('raid', null) ||
      this.raidOwner(g) ||
      !data.read('backups', []).some((b) => b.id === p.id)
    )
      throw Error('適用前に復元内容を再確認してください。')
    const current = await this.current(g)
    if (JSON.stringify(prev.current) !== JSON.stringify(current))
      throw Error('確認後にサーバー構成が変わりました。復元内容を再確認してください。')
    const saved = data.read('backup_' + p.id)
    const mapping = data.read('replacements', {})
    const active = () => {
      if (!this.bot.client?.isReady() || this.bot.client !== g.client || !g.available)
        throw Error('接続が変わりました。復元を再確認してください。')
    }
    return restore(saved, current, mapping, {
      remember: (replacements) => data.write('replacements', replacements),
      error: this.helpers.error,
      role: async (id, fields) => {
        active()
        const options = { ...fields, reason }
        if (fields.permissions !== undefined) options.permissions = BigInt(fields.permissions)
        if (!id) return (await g.roles.create(options)).id
        const role = g.roles.cache.get(id)
        if (!role?.editable || role.managed) throw Error('編集対象外のロールです。')
        await role.edit(options)
        return id
      },
      channel: async (id, type, fields) => {
        active()
        const { overwrites, ...options } = fields
        options.reason = reason
        if (overwrites)
          options.permissionOverwrites = overwrites.map((o) => ({
            ...o,
            allow: BigInt(o.allow),
            deny: BigInt(o.deny),
          }))
        if (!id) return (await g.channels.create({ ...options, type })).id
        const c = g.channels.cache.get(id)
        if (!c?.viewable || c.type !== type) throw Error('対象チャンネルが変わりました。')
        await c.edit(options)
        return id
      },
      roles: (list) => {
        active()
        return g.roles.setPositions(list)
      },
      channels: (list) => {
        active()
        return g.channels.setPositions(list)
      },
    })
  }
  async raid(g, p, revert) {
    const data = this.bot.data(g.id)
    const current = data.read('raid', null)
    if (!revert && this.raidOwner(g)) throw Error('先に別の Bot で適用中の荒らし対策を解除してください。')
    if (!!current !== revert) throw Error('荒らし対策の適用状態を再確認してください。')
    const api = g.client.rest
    const features = async () => (await api.get(Routes.guild(g.id))).features
    const paused = async () => (await features()).includes('INVITES_DISABLED')
    const plan = current || raidPlan(this.bot.snapshot(g), p, p.invites && (await paused()))
    const fetch = async (id) => {
      const ch = await g.channels.fetch(id, { force: true })
      if (!ch?.viewable || ![0, 5].includes(ch.type)) throw Error('対象チャンネルが見つかりません。')
      return this.helpers.channel(ch)
    }
    const result = await applyRaid(
      plan,
      {
        save: (state) => data.write('raid', state),
        error: this.helpers.error,
        get: async (step) => {
          if (step.kind === 'invites') return paused()
          const c = await fetch(step.id)
          return step.kind === 'slow' ? c.rateLimitPerUser || 0 : readRule(c, g.id)
        },
        put: async (step, state) => {
          if (step.kind === 'invites') {
            const set = new Set(await features())
            if (state) set.add('INVITES_DISABLED')
            else set.delete('INVITES_DISABLED')
            return api.patch(Routes.guild(g.id), { body: { features: [...set] }, reason })
          }
          if (step.kind === 'slow')
            return api.patch(Routes.channel(step.id), { body: { rate_limit_per_user: state }, reason })
          const route = Routes.channelPermission(step.id, g.id)
          if (!state) return api.delete(route, { reason })
          return api.put(route, { body: { type: 0, ...state }, reason })
        },
      },
      revert,
    )
    await g.channels.fetch().catch(() => {})
    return result
  }
  run(g, op, p) {
    const data = this.bot.data(g.id)
    switch (op) {
      case 'management':
        return {
          backups: data.read('backups', []),
          raid: data.read('raid', null),
          raidOwner: this.raidOwner(g),
          journal: data.read('journal', []),
        }
      case 'undo':
        return this.undo(g, p)
      case 'backup':
        return this.backup(g, p)
      case 'dropBackup': {
        const list = data.read('backups', [])
        if (!list.some((s) => s.id === p.id)) throw Error('バックアップが見つかりません。')
        data.write(
          'backups',
          list.filter((b) => b.id !== p.id),
        )
        data.remove('backup_' + p.id)
        return
      }
      case 'reviewBackup':
        return this.review(g, p)
      case 'restoreBackup':
        return this.restore(g, p)
      case 'startRaid':
        return this.raid(g, p, false)
      case 'stopRaid':
        return this.raid(g, p, true)
      case 'forgetRaid':
        return data.write('raid', null)
    }
  }
}
module.exports = { Management, labels }
