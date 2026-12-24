const { PermissionFlagsBits: P, MessageFlags, escapeMarkdown } = require('discord.js')
const { randomUUID } = require('node:crypto')
const { dangerous, reserveSlot } = require('./automation-rules.cjs')
const reason = 'Orbit Desktop'
const allowedMentions = { parse: [], repliedUser: false }
function assignable(g, id, usage) {
  if (usage?.staff.includes(id)) throw Error('チケットの担当ロールは自動付与やロール選択に使えません。')
  const r = g.roles.cache.get(id)
  if (!r || r.id === g.id || !r.editable || r.managed || dangerous(r.permissions.bitfield, P))
    throw Error('自動付与できる一般ロールを選択してください。')
  for (const ch of g.channels.cache.values()) {
    const overwrite = ch.permissionOverwrites?.cache.get(id)
    if (overwrite && dangerous(overwrite.allow.bitfield, P))
      throw Error('チャンネル管理権限などが付くロールは自動付与できません。')
  }
  return r
}
function postChannel(g, id) {
  const c = g.channels.cache.get(id)
  if (!c || ![0, 5].includes(c.type) || !c.viewable || !c.permissionsFor(g.members.me)?.has(P.SendMessages))
    throw Error('Bot が投稿できるテキストチャンネルを選択してください。')
  return c
}
function support(g, id, usage) {
  if (usage?.publicRoles.includes(id))
    throw Error('自動付与やロール選択を行っていない担当ロールを選んでください。')
  const r = g.roles.cache.get(id)
  if (!r || r.id === g.id || r.managed) throw Error('チケットの対応担当ロールを選択してください。')
  return r
}
function button(label, id, style = 2) {
  return { type: 2, style, label: label.slice(0, 80).toWellFormed(), custom_id: 'orbit:' + id }
}
// A string menu limits the choices to the same approved IDs as the buttons.
function roleMenu(id, roles) {
  return {
    type: 3,
    custom_id: 'orbit:role:' + id,
    placeholder: '付け外しするロールを 1 つ選択',
    min_values: 1,
    max_values: 1,
    options: roles.map((r) => ({ label: r.name.slice(0, 100).toWellFormed(), value: r.id })),
  }
}
function rows(buttons) {
  const entries = []
  for (let i = 0; i < buttons.length; i += 5) entries.push({ type: 1, components: buttons.slice(i, i + 5) })
  return entries
}
class Panels {
  constructor(owner) {
    this.owner = owner
    this.pending = new Set()
    this.recent = new Map()
    this.opening = new Map()
    this.closing = new Set()
  }
  async create(g, p) {
    const data = this.owner.data(g.id)
    if (data.read('panels', []).length >= 30)
      throw Error('パネルは 30 件までです。不要なパネルを停止してください。')
    const ch = postChannel(g, p.channel)
    const content = String(p.content || '').trim()
    if (!content || content.length > 2000) throw Error('パネル本文を 1～2,000 文字で入力してください。')
    const id = randomUUID()
    const panel = { id, kind: p.kind, channel: ch.id, content }
    const usage = this.owner.roleUsage(g)
    let controls
    if (p.kind === 'role') {
      if (!Array.isArray(p.roles) || !p.roles.length || p.roles.length > 20)
        throw Error('ロールを 1～20 個選んでください。')
      panel.roles = [...new Set(p.roles)]
      panel.menu = p.menu === true
      const roles = panel.roles.map((role) => assignable(g, role, usage))
      controls = panel.menu
        ? [roleMenu(id, roles)]
        : roles.map((r) => button(r.name, 'role:' + id + ':' + r.id))
    } else if (p.kind === 'ticket') {
      panel.staff = support(g, p.staff, usage).id
      if (p.category && g.channels.cache.get(p.category)?.type !== 4)
        throw Error('カテゴリーを確認してください。')
      panel.category = p.category || null
      controls = [button('問い合わせを開く', 'ticket:' + id, 1)]
    } else throw Error('パネルを選択してください。')
    const message = await ch.send({ content, components: rows(controls), allowedMentions })
    try {
      data.write('panels', [{ ...panel, message: message.id }, ...data.read('panels', [])])
    } catch (e) {
      await message.edit({ components: [] }).catch(() => {})
      throw e
    }
  }
  async disable(g, id) {
    const data = this.owner.data(g.id)
    const list = data.read('panels', [])
    const panel = list.find((item) => item.id === id)
    if (!panel) throw Error('パネルが見つかりません。')
    data.write(
      'panels',
      list.filter((item) => item.id !== id),
    )
    try {
      const message = await g.channels.cache.get(panel.channel).messages.fetch(panel.message)
      if (message.author.id === g.members.me.id) await message.edit({ components: [] })
      return true
    } catch {
      return false
    }
  }
  async handle(i) {
    if ((!i.isButton() && !i.isStringSelectMenu?.()) || !i.guild || !i.customId.startsWith('orbit:')) return
    await i.deferReply({ flags: MessageFlags.Ephemeral })
    const g = i.guild
    const key = g.id + ':' + i.user.id
    const answer = (content) => i.editReply({ content, allowedMentions })
    if (this.pending.has(key)) return answer('前の操作が終わるまでお待ちください。')
    this.pending.add(key)
    let result
    try {
      result = await this.press(i)
    } catch (err) {
      result = this.owner.error(err)
    } finally {
      this.pending.delete(key)
    }
    await answer(result)
  }
  async press(i) {
    const g = i.guild,
      uid = i.user.id
    if (!g.available || i.message.author?.id !== g.members.me.id || i.user.bot)
      throw Error('この操作は利用できません。')
    const data = this.owner.data(g.id)
    const [, action, id, buttonRole] = i.customId.split(':')
    const menu = !!i.isStringSelectMenu?.()
    if (menu && (action !== 'role' || buttonRole || !Array.isArray(i.values) || i.values.length !== 1))
      throw Error('付け外しするロールを 1 つ選択してください。')
    const roleId = menu ? i.values[0] : buttonRole
    if (action === 'close') {
      const record = data
        .read('tickets', [])
        .find((t) => t.channel === i.channelId && t.id === id && t.message === i.message.id)
      if (
        !record ||
        !(
          record.user === uid ||
          i.member.roles.cache.has(record.staff) ||
          i.memberPermissions?.has(P.ManageChannels)
        )
      )
        throw Error('このチケットを閉じられません。')
      await this.close(g, record.id)
      return 'チケットを閉じました。'
    }
    const panel = data
      .read('panels', [])
      .find(
        (t) => t.id === id && t.kind === action && t.channel === i.channelId && t.message === i.message.id,
      )
    if (!panel) throw Error('このパネルは停止されています。')
    if (!!panel.menu !== menu) throw Error('このパネルの形式を確認してください。')
    if (i.member.pending) throw Error('先にサーバーの参加手続きを済ませてください。')
    if (action === 'role' && panel.roles?.includes(roleId)) {
      const m = await g.members.fetch({ user: uid, force: true })
      if (m.pending) throw Error('先に参加手続きを済ませてください。')
      if (!data.read('panels', []).some((t) => t.id === id)) throw Error('パネルは停止されています。')
      const r = assignable(g, roleId, this.owner.roleUsage(g))
      const has = m.roles.cache.has(r.id)
      if (has) await m.roles.remove(r, reason)
      else await m.roles.add(r, reason)
      return '「' + escapeMarkdown(r.name) + '」を' + (has ? '外しました。' : '付与しました。')
    }
    if (action === 'ticket') return this.open(g, panel, uid)
    throw Error('この操作は利用できません。')
  }
  async open(g, panel, user) {
    const data = this.owner.data(g.id)
    const tickets = data.read('tickets', [])
    const old = tickets.find((t) => t.user === user && g.channels.cache.has(t.channel))
    if (old) return 'すでに <#' + old.channel + '> が開いています。'
    const key = g.id + ':' + user
    for (const [k, time] of this.recent) if (Date.now() - time >= 60000) this.recent.delete(k)
    if (this.recent.has(key)) throw Error('次の問い合わせは 1 分後に作成できます。')
    const staff = support(g, panel.staff, this.owner.roleUsage(g)).id
    if (panel.category && g.channels.cache.get(panel.category)?.type !== 4)
      throw Error('チケットのカテゴリーが無効です。')
    const readWrite = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks]
    const release = reserveSlot(
      this.opening,
      g.id,
      80 - tickets.length,
      'チケットがいっぱいです。管理者にお知らせください。',
    )
    let channel
    try {
      channel = await g.channels.create({
        name: 'ticket-' + user.slice(-6),
        type: 0,
        parent: panel.category || undefined,
        permissionOverwrites: [
          { id: g.id, type: 0, deny: [P.ViewChannel] },
          { id: staff, type: 0, allow: readWrite },
          { id: user, type: 1, allow: readWrite },
          { id: g.members.me.id, type: 1, allow: [...readWrite, P.ManageChannels, P.ManageRoles] },
        ],
        reason,
      })
    } finally {
      release()
    }
    this.recent.set(key, Date.now())
    const ticket = { channel: channel.id, user, staff, id: randomUUID(), time: Date.now() }
    data.write('tickets', [ticket, ...data.read('tickets', []).filter((t) => t.user !== user)])
    const msg = await channel.send({
      content:
        '<@' +
        user +
        '> さんの問い合わせです。内容をこちらに記入してください。対応後に閉じると依頼者は閲覧のみになります。',
      components: rows([button('チケットを閉じる', 'close:' + ticket.id, 4)]),
      allowedMentions,
    })
    const current = data.read('tickets', [])
    const saved = current.find((t) => t.id === ticket.id)
    if (saved) {
      saved.message = msg.id
      data.write('tickets', current)
    }
    await this.owner.log(g, 'actions', 'チケット作成 <#' + channel.id + '> ・ ' + user)
    return '問い合わせ用の <#' + channel.id + '> を作成しました。'
  }
  async close(g, id) {
    if (this.closing.has(id)) throw Error('このチケットは現在終了処理中です。')
    const data = this.owner.data(g.id)
    const tickets = data.read('tickets', [])
    const ticket = tickets.find((t) => t.id === id)
    if (!ticket) throw Error('チケットはすでに閉じられています。')
    this.closing.add(id)
    try {
      const target = g.channels.cache.get(ticket.channel)
      if (target) {
        await target.permissionOverwrites.edit(
          ticket.user,
          {
            SendMessages: false,
            AddReactions: false,
            CreatePublicThreads: false,
            CreatePrivateThreads: false,
            SendMessagesInThreads: false,
          },
          { type: 1, reason },
        )
        await target.setName('closed-' + ticket.user.slice(-6), reason).catch(() => {})
        if (ticket.message) await target.messages.edit(ticket.message, { components: [] }).catch(() => {})
      }
      data.write(
        'tickets',
        data.read('tickets', []).filter((t) => t.id !== id),
      )
      await this.owner.log(g, 'actions', 'チケット終了 ・ ' + ticket.channel)
    } finally {
      this.closing.delete(id)
    }
  }
}
module.exports = { Panels, assignable, postChannel, allowedMentions }
