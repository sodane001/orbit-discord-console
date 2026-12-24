// Store only the edited settings and explicit identifiers. No post bodies, tokens or attachments.
const labels = {
  channel: 'チャンネル設定',
  deleteChannel: 'チャンネル削除',
  role: 'ロール設定',
  deleteRole: 'ロール削除',
  overwrite: '個別権限',
  member: 'メンバー管理',
  unban: 'BAN 解除',
  saveSettings: 'サーバー設定',
  saveWidget: 'ウィジェット',
  createInvite: '招待作成',
  dropInvite: '招待の失効',
  rule: '自動管理ルール',
  dropRule: '自動管理ルール削除',
  saveWorkflows: '自動化設定',
  configureVoice: '音声設定',
  warn: '警告',
  createPanel: 'パネル公開',
  disablePanel: 'パネル停止',
  closeTicket: 'チケット終了',
  releaseTemporary: '一時 VC の管理解除',
  bulkDelete: '投稿の一括削除',
  deleteMessage: '投稿削除',
  restoreBackup: 'バックアップ復元',
  startRaid: '荒らし対策の適用',
  stopRaid: '荒らし対策の解除',
  forgetRaid: '解除記録を破棄',
  backup: 'バックアップ作成',
  dropBackup: 'バックアップ削除',
  schedule: '予約を保存',
  dropSchedule: '予約を削除',
  pauseSchedule: '予約の一時停止・再開',
}
function changeSet(before, after) {
  if (!before || !after) return null
  const keys = Object.keys(before).filter(
    (k) => Object.hasOwn(after, k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]),
  )
  if (!keys.length) return null
  const select = (o) => Object.fromEntries(keys.map((k) => [k, o[k]]))
  return { before: select(before), after: select(after) }
}
function verifyUndo(entry, current) {
  if (!entry || entry.undone || !entry.before || !entry.after || !current)
    throw Error('この操作は取り消せません。')
  if (Object.keys(entry.after).some((k) => JSON.stringify(entry.after[k]) !== JSON.stringify(current[k])))
    throw Error('操作後に別の変更がありました。現在の値を上書きせずに中止しました。')
}
function historyItem(op, p, id, change) {
  return {
    id,
    op,
    time: Date.now(),
    label: labels[op],
    target: p.member || p.channel || p.role || p.data?.name || p.name || p.id || '',
    ...(change
      ? {
          ref: Object.fromEntries(
            ['member', 'role', 'channel', 'type', 'target', 'action']
              .filter((k) => p[k] !== undefined)
              .map((k) => [k, p[k]]),
          ),
          ...change,
        }
      : {}),
  }
}
module.exports = { labels, changeSet, verifyUndo, historyItem }
