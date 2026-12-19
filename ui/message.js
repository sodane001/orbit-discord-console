export const canReadHistory = (user) => user.historyContent ?? user.content
export const isSpoilerAttachment = (file) =>
  typeof file?.name === 'string' && file.name.startsWith('SPOILER_')
export const canPreviewAttachment = (file, revealed = false) =>
  !!file?.image && (!isSpoilerAttachment(file) || revealed)

function visible(text) {
  return /[^\s\u200B-\u200D\u2060]/u.test(text || '') ? text : ''
}
export function bodyText(m) {
  return [visible(m.content), m.poll, ...(m.stickers || []).map((s) => 'スタンプ　' + s)]
    .filter(Boolean)
    .join('\n')
}
export function postText(m) {
  return [bodyText(m), ...(m.embeds || []), ...(m.files || []).map((f) => f.name || f)]
    .filter(Boolean)
    .join('\n')
}
export function emptyPost(m, user, btn, open, demo) {
  const system = {
    6: 'メッセージをピン留めしました。',
    7: 'サーバーに参加しました。',
    8: 'サーバーをブーストしました。',
    18: 'スレッドを作成しました。',
    21: 'スレッドの開始メッセージです。',
    30: 'ステージへの参加をリクエストしました。',
    27: 'ステージを開始しました。',
    28: 'ステージを終了しました。',
  }[m.type]
  if (system) return system
  const restricted = !m.own && !canReadHistory(user)
  const liveOnly = !m.own && m.live && !user.content && !restricted
  const reason = restricted
    ? 'Discord から本文が届いていません。'
    : liveOnly
      ? '新着の本文受信がオフです。'
      : '表示できる本文や添付がありません。'
  return (
    '<div class="missingBody"><small>' +
    reason +
    '</small>' +
    (liveOnly ? btn('refreshChat', '履歴から取得', null, 'link') : '') +
    (!m.own && !demo ? btn('contentHelp', '本文の設定', null, 'link') : '') +
    (!demo ? btn(open, 'Discord で開く', null, 'link', m.id) : '') +
    '</div>'
  )
}
