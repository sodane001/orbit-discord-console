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
    1: 'メンバーを追加しました。',
    2: 'メンバーを削除しました。',
    3: '通話を開始しました。',
    4: 'チャンネル名を変更しました。',
    5: 'チャンネルのアイコンを変更しました。',
    6: 'メッセージをピン留めしました。',
    7: 'サーバーに参加しました。',
    8: 'サーバーをブーストしました。',
    9: 'サーバーがブーストレベル1に到達しました。',
    10: 'サーバーがブーストレベル2に到達しました。',
    11: 'サーバーがブーストレベル3に到達しました。',
    12: 'チャンネルをフォローしました。',
    14: 'サーバーが発見対象から外れました。',
    15: 'サーバーが発見対象に戻りました。',
    16: 'サーバー発見の猶予期間に関する警告です。',
    17: 'サーバー発見の猶予期間に関する最終警告です。',
    18: 'スレッドを作成しました。',
    21: 'スレッドの開始メッセージです。',
    22: 'サーバーへの招待に関するお知らせです。',
    24: 'AutoMod がメッセージを処理しました。',
    25: 'ロールサブスクリプションを購入しました。',
    26: 'プレミアム機能に関するお知らせです。',
    27: 'ステージを開始しました。',
    28: 'ステージを終了しました。',
    29: 'ステージのスピーカーになりました。',
    30: 'ステージへの参加をリクエストしました。',
    31: 'ステージのトピックを変更しました。',
    32: 'アプリのプレミアムサブスクリプションに関するお知らせです。',
    36: 'サーバーの警戒モードを有効にしました。',
    37: 'サーバーの警戒モードを無効にしました。',
    38: 'サーバーへの攻撃が報告されました。',
    39: 'サーバーへの攻撃報告は誤報でした。',
    44: '購入に関するお知らせです。',
    46: '投票が終了しました。',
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
