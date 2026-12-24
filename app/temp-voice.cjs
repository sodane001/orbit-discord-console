const { voiceMembers } = require('./voice-options.cjs')
const { reserveSlot } = require('./automation-rules.cjs')
// Temporary rooms are identified by the exact IDs returned by channels.create.
// A name match alone never authorizes deleting a channel.
class TemporaryVoice {
  constructor(owner) {
    this.owner = owner
    this.pending = new Set()
    this.cleanup = new Map()
    this.creating = new Map()
    this.deleting = new Set()
    this.last = new Map()
  }
  stop() {
    for (const timer of this.cleanup.values()) clearTimeout(timer)
    this.cleanup.clear()
    this.last.clear()
  }
  reconcile(g) {
    if (!g.available) return
    const data = this.owner.data(g.id)
    const list = data.read('temporary', [])
    const active = list.filter((item) => g.channels.cache.has(item.id))
    if (list.length !== active.length) data.write('temporary', active)
    for (const item of active) this.inspect(g, item.id)
  }
  release(g, id) {
    if (this.deleting.has(id)) throw Error('この一時 VC はすでに削除中です。')
    const data = this.owner.data(g.id)
    const remaining = data.write(
      'temporary',
      data.read('temporary', []).filter((t) => t.id !== id),
    )
    clearTimeout(this.cleanup.get(id))
    this.cleanup.delete(id)
    return remaining
  }
  inspect(g, id, attempt = 0) {
    if (!id || this.deleting.has(id)) return
    const ch = g.channels.cache.get(id)
    const data = this.owner.data(g.id)
    const item = data.read('temporary', []).find((t) => t.id === id)
    if (!item) return
    if (ch?.type !== 2 || voiceMembers(g, ch).size || this.pending.has(g.id + ':' + item.owner)) {
      clearTimeout(this.cleanup.get(id))
      this.cleanup.delete(id)
      return
    }
    if (this.cleanup.has(id)) return
    const timer = setTimeout(async () => {
      this.cleanup.delete(id)
      try {
        const live = g.channels.cache.get(id)
        if (
          !this.owner.connected(g) ||
          live?.type !== 2 ||
          voiceMembers(g, live).size ||
          this.pending.has(g.id + ':' + item.owner)
        )
          return
        const current = data.read('temporary', []).find((t) => t.id === id)
        if (
          !current ||
          current.name !== live.name ||
          (live.parentId || null) !== current.parent ||
          this.owner.settings(g).lobby === id
        )
          return
        this.deleting.add(id)
        try {
          await live.delete('Orbit Desktop ・ 一時 VC が無人になりました')
        } finally {
          this.deleting.delete(id)
        }
        data.write(
          'temporary',
          data.read('temporary', []).filter((t) => t.id !== id),
        )
      } catch (e) {
        this.owner.fail(g, e)
        // Retry only transient network/Discord failures and repeat all ownership,
        // presence and configuration checks after a longer grace period.
        if (
          attempt < 2 &&
          this.owner.connected(g) &&
          (e.status >= 500 || [429, 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN'].includes(e.status || e.code))
        ) {
          try {
            this.inspect(g, id, attempt + 1)
          } catch (error) {
            this.owner.fail(g, error)
          }
        }
      }
    }, [10000, 30000, 60000][attempt])
    timer.unref()
    this.cleanup.set(id, timer)
  }
  async changed(old, state) {
    if (old.channelId === state.channelId) return
    const g = state.guild
    this.inspect(g, old.channelId)
    this.inspect(g, state.channelId)
    const opt = this.owner.settings(g)
    if (!opt.lobby || state.channelId !== opt.lobby || !state.member || state.member.user.bot) return
    const key = g.id + ':' + state.id
    if (this.pending.has(key)) return
    this.pending.add(key)
    let channel
    try {
      const data = this.owner.data(g.id)
      const list = data.read('temporary', [])
      const existing = list.find((t) => t.owner === state.id && g.channels.cache.has(t.id))
      channel = existing && g.channels.cache.get(existing.id)
      if (channel && this.deleting.has(channel.id))
        throw Error('一時 VC の削除が完了してから入り直してください。')
      if (
        channel &&
        (channel.type !== 2 ||
          channel.name !== existing.name ||
          (channel.parentId || null) !== existing.parent)
      )
        throw Error(
          '一時 VC の名前かカテゴリーが変更されています。管理画面で自動削除の対象から外してください。',
        )
      if (!channel) {
        for (const [id, time] of this.last) if (Date.now() - time > 30000) this.last.delete(id)
        if (this.last.has(key)) throw Error('一時 VC の作成間隔か作成数の上限に達しました。')
        const parent = opt.category ? g.channels.cache.get(opt.category) : state.channel?.parent
        if (opt.category && parent?.type !== 4) throw Error('一時 VC のカテゴリーが見つかりません。')
        // Inherit access from the configured category, or from the lobby if no category was chosen.
        const source = opt.category ? parent : state.channel
        if (!source?.permissionOverwrites) throw Error('一時 VC の権限を取得できません。')
        const release = reserveSlot(
          this.creating,
          g.id,
          30 - list.length,
          '一時 VC の作成数の上限に達しました。',
        )
        this.last.set(key, Date.now())
        try {
          channel = await g.channels.create({
            name: (state.member.displayName + ' の部屋').slice(0, 100).toWellFormed(),
            type: 2,
            parent: parent?.id,
            userLimit: opt.limit,
            permissionOverwrites: [...source.permissionOverwrites.cache.values()],
            reason: 'Orbit Desktop ・ 一時 VC',
          })
          data.write('temporary', [
            ...data.read('temporary', []),
            { id: channel.id, owner: state.id, name: channel.name, parent: channel.parentId || null },
          ])
        } finally {
          release()
        }
      }
      if (
        this.owner.connected(g) &&
        state.member.voice.channelId === opt.lobby &&
        this.owner.settings(g).lobby === opt.lobby
      )
        await state.member.voice.setChannel(channel, 'Orbit Desktop ・ 一時 VC へ移動')
    } finally {
      this.pending.delete(key)
      if (channel && this.owner.connected(g)) this.inspect(g, channel.id)
    }
  }
}
module.exports = { TemporaryVoice }
