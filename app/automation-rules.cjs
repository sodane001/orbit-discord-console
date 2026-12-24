const restricted = [
  'Administrator',
  'ManageGuild',
  'ManageRoles',
  'ManageChannels',
  'ManageWebhooks',
  'ManageMessages',
  'ManageThreads',
  'ManageGuildExpressions',
  'ManageEvents',
  'ManageNicknames',
  'BanMembers',
  'KickMembers',
  'ModerateMembers',
  'MuteMembers',
  'DeafenMembers',
  'MoveMembers',
  'ViewAuditLog',
  'MentionEveryone',
  'PinMessages',
  'BypassSlowmode',
  'ViewGuildInsights',
  'ViewCreatorMonetizationAnalytics',
]
const logLabels = {
  messages: '投稿の編集・削除',
  members: 'サーバーへの参加・退出',
  roles: 'ロールの付け外し',
  voice: 'VC への入退室',
  actions: '警告・チケット',
}
const defaults = {
  role: '',
  welcome: '',
  join: '',
  leave: '',
  logs: '',
  types: [],
  lobby: '',
  category: '',
  limit: 0,
  threshold: 0,
  minutes: 10,
}
function dangerous(mask, flags) {
  const value = BigInt(mask || 0)
  return restricted.some((k) => (value & BigInt(flags[k] || 0)) !== 0n)
}
function canOffer(g, r, flags) {
  return (
    r &&
    r.id !== g.id &&
    r.editable &&
    !r.managed &&
    !dangerous(r.permissions, flags) &&
    !g.channels.some((c) =>
      c.overwrites?.some((o) => o.type === 0 && o.id === r.id && dangerous(o.allow, flags)),
    )
  )
}
function autoSettings(p) {
  const v = { ...defaults }
  for (const key of ['role', 'welcome', 'join', 'leave', 'logs', 'lobby', 'category']) {
    if (p[key] !== undefined && typeof p[key] !== 'string') throw Error('自動管理の設定を確認してください。')
    v[key] = p[key]?.trim() || ''
  }
  for (const key of ['join', 'leave']) {
    if (v[key] && (!v.welcome || v[key].length > 1000))
      throw Error('案内先とメッセージ（1,000 文字まで）を指定してください。')
  }
  v.types = Object.keys(logLabels).filter((k) => p.types?.includes(k))
  if (!v.logs && v.types.length) throw Error('ログの送信先を指定してください。')
  for (const [key, min, max] of [
    ['limit', 0, 99],
    ['threshold', 0, 1000],
    ['minutes', 1, 40320],
  ]) {
    const n = p[key] ?? defaults[key]
    if (!Number.isInteger(n) || n < min || n > max)
      throw Error('人数・ポイント・タイムアウト時間を確認してください。')
    v[key] = n
  }
  return v
}
function welcomeText(s, member) {
  const g = member.guild
  const vars = {
    name: member.displayName || member.user?.username || member.id,
    user: '<@' + member.id + '>',
    server: g.name,
    count: g.memberCount,
    id: member.id,
  }
  return s
    .replace(/\{(name|user|server|count|id)\}/g, (_m, k) => String(vars[k]))
    .slice(0, 2000)
    .toWellFormed()
}
function warningEntry(old, p, now = Date.now()) {
  const reason = String(p.reason || '').trim()
  if (!reason || reason.length > 300) throw Error('理由を 1～300 文字で入力してください。')
  if (!p.reset && (!Number.isInteger(p.points) || p.points < 1 || p.points > 100))
    throw Error('追加ポイントは 1～100 で指定してください。')
  const previous = old[0]?.total || 0
  const points = p.reset ? -previous : p.points
  return { time: now, reason, points, reset: !!p.reset, total: previous + points }
}
// Discord can deliver many join events or button interactions before the
// first channel creation has returned. Include those in the per-guild limit.
function reserveSlot(inFlight, guild, available, message) {
  const count = inFlight.get(guild) || 0
  if (count >= available) throw Error(message)
  inFlight.set(guild, count + 1)
  return () => {
    const count = inFlight.get(guild)
    if (count > 1) inFlight.set(guild, count - 1)
    else inFlight.delete(guild)
  }
}
function roleUsage(sources) {
  const staff = new Set(),
    publicRoles = new Set()
  for (const { options, panels, tickets } of sources) {
    if (options.role) publicRoles.add(options.role)
    for (const panel of panels) {
      if (panel.kind === 'ticket') staff.add(panel.staff)
      if (panel.kind === 'role') for (const id of panel.roles) publicRoles.add(id)
    }
    for (const t of tickets) staff.add(t.staff)
  }
  return { staff: [...staff], publicRoles: [...publicRoles] }
}
module.exports = {
  defaults,
  logLabels,
  dangerous,
  canOffer,
  autoSettings,
  welcomeText,
  warningEntry,
  roleUsage,
  reserveSlot,
}
