// Message editor validation and calendar calculations are shared with the offline demo.
function textField(input, max, label) {
  const s = String(input ?? '').trim()
  if (s.length > max) throw Error(label + 'は ' + max.toLocaleString('ja-JP') + ' 文字までです。')
  return s
}
function link(input, max, label) {
  const raw = textField(input, max, label)
  if (!raw) return ''
  if (URL.canParse(raw)) {
    const u = new URL(raw)
    if (u.protocol === 'https:' && !u.username && !u.password && u.href.length <= max) return u.href
  }
  throw Error(label + 'は有効な HTTPS の URL で指定してください。')
}
function normalizePost(raw) {
  const content = textField(raw.content, 2000, '投稿本文')
  const title = textField(raw.title, 256, 'タイトル')
  const description = textField(raw.description, 4096, 'カード本文')
  const image = link(raw.image, 2048, '画像')
  const footer = textField(raw.footer, 2048, 'フッター')
  const color = raw.color || '#7760ed'
  const label = textField(raw.label, 80, 'ボタン名')
  const url = link(raw.url, 512, 'ボタンのリンク')
  if (!/^#[a-fA-F0-9]{6}$/.test(color)) throw Error('カードの色を確認してください。')
  if (!content && !title && !description && !image && !footer)
    throw Error('投稿する文章か画像を指定してください。')
  if (!!label !== !!url) throw Error('ボタン名とリンクを両方指定してください。')
  if (title.length + description.length + footer.length > 6000)
    throw Error('カードの文章は合計 6,000 文字までです。')
  return { content, title, description, image, color, footer, label, url }
}
function postPayload(raw) {
  const { content, title, description, image, color, footer, label, url } = normalizePost(raw)
  const data = { content, allowedMentions: { parse: [], repliedUser: false } }
  if (title || description || image || footer)
    data.embeds = [
      {
        color: parseInt(color.slice(1), 16),
        ...(title && { title }),
        ...(description && { description }),
        ...(image && { image: { url: image } }),
        ...(footer && { footer: { text: footer } }),
      },
    ]
  if (label) data.components = [{ type: 1, components: [{ type: 2, style: 5, label, url }] }]
  return data
}
function saveTemplate(templates, p, id) {
  const name = textField(p.name, 50, '定型文名')
  if (!name) throw Error('定型文の名前を入力してください。')
  const item = { id, name, post: normalizePost(p.post) }
  if (!templates.some((t) => t.id === id) && templates.length >= 50) throw Error('定型文は 50 件までです。')
  return [item, ...templates.filter((t) => t.id !== id)]
}
function scheduleItem(p, id, now = Date.now()) {
  if (!Number.isSafeInteger(p.at) || p.at <= now || p.at > now + 5 * 366 * 86400000)
    throw Error('予約日時は現在より後、5 年以内で指定してください。')
  if (!['once', 'daily', 'weekly'].includes(p.repeat)) throw Error('繰り返し設定を確認してください。')
  const d = new Date(p.at)
  return {
    id,
    channel: p.channel,
    post: normalizePost(p.post),
    at: p.at,
    repeat: p.repeat,
    hour: d.getHours(),
    minute: d.getMinutes(),
    state: 'waiting',
  }
}
function nextDate(item, now) {
  if (item.repeat === 'once') return null
  const d = new Date(item.at)
  const advance = item.repeat === 'weekly' ? 7 : 1
  do {
    d.setDate(d.getDate() + advance)
    d.setHours(item.hour, item.minute, 0, 0)
  } while (d.getTime() <= now)
  return d.getTime()
}
module.exports = { postPayload, normalizePost, saveTemplate, scheduleItem, nextDate }
