const { Routes, PermissionFlagsBits: P, ApplicationFlagsBitField } = require('discord.js')
// REST history access depends on the application's flags, independently of Gateway Identify.
function historyAccess(flags, fallback) {
  const F = ApplicationFlagsBitField.Flags
  return Number.isInteger(flags)
    ? !!(flags & (F.GatewayMessageContent | F.GatewayMessageContentLimited))
    : fallback
}
const epoch = 1420070400000
const limit = 50
const emojis = ['👍', '❤️', '🎉', '😂', '👀', '✅', '🙏', '🔥']
function id(value) {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value) || BigInt(value) > 18446744073709551615n)
    throw Error('正しい Discord ID を入力してください。')
  return value
}
function boundary(ms) {
  if (!Number.isSafeInteger(ms) || ms < epoch || ms > epoch + 2 ** 42 - 1)
    throw Error('日付を確認してください。')
  return ((BigInt(ms) - BigInt(epoch)) << 22n).toString()
}
function checkPermissions(c, me) {
  if (!c?.isTextBased() || !c.viewable || !c.permissionsFor(me)?.has(P.ViewChannel))
    throw Error('このチャンネルを表示できません。Bot の閲覧権限を確認してください。')
  const permissions = c.permissionsFor(me)
  if (!permissions.has(P.ReadMessageHistory)) throw Error('「メッセージ履歴を読む」権限が必要です。')
  if (c.isVoiceBased() && !permissions.has(P.Connect))
    throw Error('VC の投稿を見るには「接続」権限も必要です。')
}
function lines(parts) {
  return parts.filter((v) => typeof v === 'string' && /[^\s\u200B-\u200D\u2060]/u.test(v)).join('\n')
}
function componentText(c) {
  if (c.spoiler) return '［スポイラー］'
  switch (c.type) {
    case 10:
      return c.content
    case 2:
      return '［' + ([c.emoji?.name, c.label].filter(Boolean).join(' ') || 'ボタン') + '］'
    case 11:
      return c.description || '［サムネイル］'
    case 12:
      return lines(
        (c.items || []).map((i) => (i.spoiler ? '［スポイラー］' : i.description || '［メディア］')),
      )
    case 13:
      return c.name || '［ファイル］'
    default:
      return lines([
        c.placeholder,
        ...(c.components || []).map(componentText),
        c.accessory && componentText(c.accessory),
      ])
  }
}
function embedText(e) {
  return (
    lines([
      e.author?.name,
      e.title,
      e.description,
      ...(e.fields || []).map((f) => [f.name, f.value].filter(Boolean).join('　')),
      e.footer?.text,
    ]) ||
    lines([e.provider?.name, e.url]) ||
    (e.video ? '［動画］' : e.image || e.thumbnail ? '［画像］' : '')
  )
}
// Both raw REST messages and discord.js Gateway messages come through here.
function messageParts(m, nested = false) {
  const embeds = (m.embeds || []).map(embedText).filter(Boolean)
  const card = lines((m.components || []).map((c) => componentText(c.toJSON?.() ?? c)))
  if (card) embeds.push(card)
  if (!nested) {
    const snapshots = m.message_snapshots?.map((s) => s.message) ?? m.messageSnapshots?.map((s) => s) ?? []
    for (const snapshot of snapshots) {
      if (!snapshot) continue
      const part = messageParts(snapshot, true)
      const text = lines([
        part.content,
        ...part.embeds,
        part.poll,
        ...part.stickers,
        ...part.files.map((f) => f.name),
      ])
      if (text) embeds.push('転送された投稿\n' + text)
    }
  }
  return {
    content: m.content || '',
    embeds,
    stickers: (m.sticker_items || m.stickers || []).map((s) => s.name),
    poll: m.poll
      ? lines([
          m.poll.question?.text,
          ...(m.poll.answers || []).map((a) => {
            const media = a.poll_media || a
            return '・' + [media.emoji?.name, media.text].filter(Boolean).join(' ')
          }),
        ])
      : '',
    files: (m.attachments || []).map((f) => ({
      name: f.filename || f.name || '添付ファイル',
      size: f.size,
      image:
        /^image\/(png|jpeg|gif|webp)$/i.test(f.content_type || f.contentType) &&
        /^https:\/\/cdn\.discordapp\.com\/attachments\//.test(f.url)
          ? f.url
          : null,
    })),
  }
}
function post(m, c, bot) {
  const a = m.author
  const display = m.member?.nick || c.guild.members.cache.get(a.id)?.nickname || a.global_name || a.username
  const reply = m.message_reference
  const avatar =
    a.avatar && /^\w+$/.test(a.avatar)
      ? 'https://cdn.discordapp.com/avatars/' + a.id + '/' + a.avatar + '.png?size=64'
      : null
  return {
    id: m.id,
    channel: c.id,
    author: a.id,
    tag: a.username,
    name: display,
    avatar,
    bot: !!a.bot,
    own: a.id === bot,
    time: Date.parse(m.timestamp),
    edited: !!m.edited_timestamp,
    ...messageParts(m),
    pinned: !!m.pinned,
    reply: reply?.message_id && (!reply.channel_id || reply.channel_id === c.id) ? reply.message_id : null,
    reactions: (m.reactions || []).map((r) => ({
      name: r.emoji.name,
      count: r.count,
      me: r.me,
      custom: !!r.emoji.id,
    })),
    type: m.type,
  }
}
async function readHistory(api, c, me, p, content) {
  checkPermissions(c, me)
  const q = p.query || {}
  let raw,
    more = false,
    total = null,
    next = null,
    indexing = false
  if (q.mode === 'search') {
    if (!content)
      throw Error(
        '検索には Developer Portal で Message Content Intent を有効にして「本文の設定」で再確認してください。',
      )
    const offset = q.offset ?? 0
    if (!Number.isInteger(offset) || offset < 0 || offset > 9975)
      throw Error('検索結果の上限です。日付で範囲を絞ってください。')
    const query = new URLSearchParams({
      channel_id: c.id,
      limit: '25',
      offset: String(offset),
      sort_by: 'timestamp',
      sort_order: 'desc',
    })
    if (q.term) query.set('content', String(q.term).trim().slice(0, 1024))
    if (q.author) query.set('author_id', id(q.author))
    if (q.from) query.set('min_id', String(BigInt(boundary(q.from)) - 1n))
    if (q.until) query.set('max_id', boundary(q.until))
    if (q.from && q.until && q.from >= q.until) throw Error('開始日と終了日を確認してください。')
    if (q.kind === 'pinned') query.set('pinned', 'true')
    if (['bot', 'user', 'webhook'].includes(q.kind)) query.set('author_type', q.kind)
    if (['file', 'image', 'link', 'video', 'sound', 'embed', 'poll', 'sticker'].includes(q.kind))
      query.set('has', q.kind)
    if (c.nsfw) query.set('include_nsfw', 'true')
    const data = await api.get(Routes.guildMessagesSearch(c.guild.id), { query })
    if (data.code === 110000)
      throw Error(
        'Discord が履歴の検索を準備中です。' +
          Math.max(2, Math.ceil(data.retry_after || 0)) +
          ' 秒ほど待ってから再検索してください。',
      )
    // Search results group each hit with surrounding context messages;
    // only the matched messages carry hit: true, so drop the context.
    raw = data.messages
      .flatMap((group) => {
        const hits = group.filter((m) => m.hit === true)
        return hits.length ? hits : group
      })
      .filter((m) => m.channel_id === c.id)
    total = data.total_results
    indexing = !!data.doing_deep_historical_index
    next = offset + 25
    more = next < total && next <= 9975
  } else if (q.mode === 'pins') {
    const query = new URLSearchParams({ limit: String(limit) })
    if (q.cursor) query.set('before', new Date(q.cursor).toISOString())
    const data = await api.get(Routes.channelMessagesPins(c.id), { query })
    raw = data.items.map((item) => item.message)
    next = data.items.at(-1)?.pinned_at
    more = !!data.has_more && !!next
  } else {
    const dir = q.dir || 'latest'
    const query = new URLSearchParams({ limit: String(limit + 1) })
    if (dir === 'date') query.set('before', boundary(q.until))
    else if (dir === 'first') query.set('after', '1')
    else if (['before', 'after', 'around'].includes(dir)) query.set(dir, id(q.cursor))
    else if (dir !== 'latest') throw Error('履歴の取得条件を確認してください。')
    raw = await api.get(Routes.channelMessages(c.id), { query })
    raw.sort((a, b) => (BigInt(a.id) > BigInt(b.id) ? -1 : 1))
    const forward = ['first', 'after'].includes(dir)
    const extra = raw.length > limit
    if (dir === 'around' && !raw.some((m) => m.id === q.cursor))
      throw Error('このチャンネルに指定の投稿が見つかりません。')
    if (dir !== 'around') raw = forward ? raw.slice(-limit) : raw.slice(0, limit)
    more = dir === 'around' || (forward ? dir !== 'first' : extra)
    next = dir === 'around' || (forward ? extra : dir !== 'latest')
  }
  const items = raw.filter((m) => m.channel_id === c.id && m.author).map((m) => post(m, c, me.id))
  return { items, more, total, next, indexing }
}
module.exports = { readHistory, checkPermissions, post, messageParts, historyAccess, emojis, boundary }
