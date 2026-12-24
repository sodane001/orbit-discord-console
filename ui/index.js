import { makeDemo } from './demo'
import { createStudio } from './studio'
import { createOutbox } from './outbox'
import { createWorkflows } from './workflows'
import { createManagement } from './management'
import { createStatistics } from './statistics'
import { DatabaseBackup } from 'lucide'
import { WandSparkles } from 'lucide'
import { createHistory } from './history'
import { postText, emptyPost, canReadHistory } from './message'
import { History, MessagesSquare as ThreadsIcon } from 'lucide'
import * as devices from './devices'
import {
  Mic,
  HeadphoneOff,
  Sun,
  Moon,
  Speech,
  ListMusic,
  SkipForward,
  Type,
  MessageCircle,
  ArrowLeftRight,
  FileAudio,
  CircleStop,
  LayoutDashboard,
  MessagesSquare,
  AudioLines,
  Hash,
  Users,
  Shield,
  Settings,
  ScrollText,
  LogOut,
  RefreshCw,
  Plus,
  Send,
  Volume2,
  Radio,
  ArrowRight,
  ExternalLink,
  KeyRound,
  ChevronRight,
  Headphones,
  DoorOpen,
  Paperclip,
  X,
  Trash2,
  Pencil,
  Pin,
  Play,
  Square,
  LockKeyhole,
  ShieldCheck,
  Search,
  Folder,
  Check,
  Eye,
  EyeOff,
  FlaskConical,
  CircleHelp,
  UserPlus,
  SlidersHorizontal,
  Megaphone,
  UserRound,
  Save,
  Ban,
  PhoneOff,
  MicOff,
  MonitorCog,
  ChevronDown,
  TriangleAlert,
} from 'lucide'
const $ = (s) => document.querySelector(s)
document.documentElement.classList.toggle('light', localStorage.theme === 'light')
document.documentElement.classList.toggle('big', localStorage.size === 'big')
function appearance() {
  return (
    '<div class="flex appearance">' +
    ib('desktop', 'アプリ設定', MonitorCog) +
    ib('size', '文字サイズを切り替え', Type) +
    ib('theme', 'ライト・ダークを切り替え', localStorage.theme === 'light' ? Moon : Sun) +
    '</div>'
  )
}
const root = $('#app'),
  modal = $('#modal'),
  toast = $('#toast')
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icon = (i, size = 18) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${i
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => k + '="' + esc(v) + '"')
          .join(' ')}/>`,
    )
    .join('')}</svg>`
const btn = (a, t, i, kind = '', id = '', disabled = false) =>
  `<button type="button" data-do="${a}" data-id="${esc(id)}" class="${kind}" ${disabled ? 'disabled' : ''}>${i ? icon(i) : ''}${t}</button>`
const ib = (a, t, i, id = '', kind = '') =>
  `<button type="button" data-do="${a}" data-id="${esc(id)}" class="ib ${kind}" aria-label="${t}" title="${t}">${icon(i, 17)}</button>`
const opts = (pairs, value) =>
  pairs
    .map(
      ([v, t]) =>
        `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`,
    )
    .join('')
const pairs = (xs) => xs.map((x) => [x.id, x.name])
const select = (id, xs, v, extra = '') => `<select id="${id}" ${extra}>${opts(xs, v)}</select>`
const field = (t, control) => `<label class="field"><span>${t}</span>${control}</label>`
const input = (id, v = '', extra = '') => `<input id="${id}" value="${esc(v)}" ${extra}>`
const num = (id, v, min, max) => input(id, v, `type="number" min="${min}" max="${max}" required`)
const check = (id, t, on = false) =>
  `<label class="check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}>${t}</label>`
const value = (id) => $('#' + id)?.value ?? '',
  on = (id) => !!$('#' + id)?.checked
const avatar = (x) =>
  x.avatar || x.icon
    ? `<img class="avatar" src="${esc(x.avatar || x.icon)}" alt="">`
    : `<span class="avatar">${esc(Array.from(x.name || '?')[0])}</span>`
const row = (left, right = '') =>
  `<div class="row"><div class="flex grow">${left}</div><div class="flex">${right}</div></div>`
const info = (name, detail = '') =>
  `<div class="grow"><b>${esc(name)}</b>${detail ? `<small>${esc(detail)}</small>` : ''}</div>`
const blank = (t) => `<div class="blank">${t}</div>`
const logo = '<div class="logo"><img src="mark.svg" alt="">Orbit</div>'
const date = (t) =>
  new Date(t).toLocaleString('ja-JP', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
let config,
  user,
  demo,
  g,
  server,
  tab = 'home',
  dest,
  query = '',
  members = [],
  bans = [],
  settings,
  online = true,
  busy = false,
  noticeTimer,
  voiceTimer
function notify(msg, error = false) {
  clearTimeout(noticeTimer)
  toast.textContent = msg
  toast.className = error ? 'error' : ''
  if (modal.open) modal.append(toast)
  else document.body.append(toast)
  toast.hidden = false
  noticeTimer = setTimeout(() => (toast.hidden = true), error ? 7000 : 3300)
}
async function call(op, p = {}) {
  if (demo) return demo.run(op, p)
  const res = await window.orbit.call(op, { guild: server, account: user?.id, ...p })
  if (res.error) throw Error(res.error)
  return res.data
}
let pendingGuilds
function syncGuilds() {
  if (busy || !pendingGuilds) return
  const account = pendingGuilds
  pendingGuilds = null
  if (user !== account || demo) return
  const selected = user.guilds.find((item) => item.id === server)
  if (!g || !selected) {
    if (modal.open) close()
    return run(() => switchTo(user.guilds[0]?.id))
  }
  g.name = selected.name
  g.icon = selected.icon
  if ($('#server')) $('#server').innerHTML = opts(pairs(user.guilds), server)
}
async function run(fn) {
  if (busy) return
  busy = true
  document.body.classList.add('busy')
  try {
    await fn()
  } catch (e) {
    notify(e.message, true)
  } finally {
    busy = false
    document.body.classList.remove('busy')
    syncGuilds()
  }
}
function close() {
  document.body.append(toast)
  modal.close()
  modal.innerHTML = ''
}
function dialog(title, body, foot = '', wide = false) {
  document.body.append(toast)
  toast.hidden = true
  modal.className = wide ? 'wide' : ''
  modal.innerHTML = `<header><h2>${esc(title)}</h2>${ib('close', '閉じる', X)}</header><section class="stack">${body}</section>${foot ? '<footer>' + foot + '</footer>' : ''}`
  if (!modal.open) modal.showModal()
  modal.querySelector('section').scrollTop = 0
}
function ask(text) {
  return window.confirm((demo ? '【デモ】' : '') + g.name + '\n\n' + text)
}
function login() {
  const saved = config.profiles.filter((p) => p.saved)
  root.innerHTML = `<main class="welcome"><section class="art">${logo}
    <div class="artcopy"><img src="sky.svg" alt=""><h1>サーバー管理を、ひとつに。</h1>
    <p>メッセージの送信からボイス接続、権限の管理まで。<br>Discord Bot をあなたのデスクトップから操作。</p></div>
    <small>ORBIT &nbsp; / &nbsp; DISCORD BOT CONSOLE</small></section>
    <section class="connect">${appearance()}<div class="connectBox stack">
    <div class="eyebrow"><i></i> GET STARTED</div>
    <div><h1>Bot に接続</h1><p>Discord の Bot トークンで接続します。</p></div>
    ${
      config.saved
        ? `<div class="saved stack tight">
    <div class="flex">${select(
      'profilePick',
      saved.map((p) => [p.id, p.name + (p.id === 'legacy' ? '' : ' ・ ' + p.id.slice(-6))]),
      saved[0]?.id,
      'aria-label="保存済みの Bot"',
    )}${ib('forget', '選択した接続情報を削除', Trash2, '', 'red')}</div>
    ${btn('saved', '保存済みの情報で接続', LockKeyhole, 'primary large')}
    ${saved.length > 1 ? btn('connectSaved', '保存した Bot すべてに接続', Radio, 'link') : ''}</div>`
        : ''
    }
    ${config.unreadable ? '<p class="note">保存した情報を読み取れません。' + btn('forget', '保存した情報を削除', Trash2, 'link red', 'invalid') + '</p>' : ''}
    <div class="stack tight"><div class="between"><label for="token">Bot トークン</label>${btn('portal', 'Developer Portal', ExternalLink, 'link')}</div>
      <div class="token">${icon(KeyRound)}${input('token', '', 'type="password" autocomplete="off" spellcheck="false" placeholder="トークンを入力"')}${ib('reveal', '表示を切り替え', Eye)}</div>
      ${check('save', 'この PC に暗号化して保存')}</div>
    <details><summary>${icon(SlidersHorizontal, 16)}追加のアクセス設定 ${icon(ChevronDown, 16)}</summary>
      <p>Developer Portal の Bot で有効にした項目だけ選択してください。</p>
      ${check('mi', 'メンバー一覧・名前検索（Server Members Intent）', config.members)}
      ${check('ci', '投稿の表示・自動読み上げ（Message Content Intent）', config.content)}</details>
    <div class="stack tight"><button data-do="connect" class="primary large">接続する ${icon(ArrowRight)}</button>
    ${btn('demo', 'デモを試す', FlaskConical, 'large')}</div>
    ${btn('help', '初めての方へ  ·  Bot の作成と招待', CircleHelp, 'link help')}</div></section></main>`
}
function help() {
  dialog(
    'Bot の作成と招待',
    `<ol>
    <li>Developer Portal で「New Application」を選び、アプリを作成します。</li>
    <li>「Bot」でトークンを取得し、このソフトの入力欄に貼り付けます。既存 Bot のトークンをリセットすると以前のトークンは無効になります。</li>
    <li>必要に応じて Privileged Gateway Intents を有効にし、接続画面の「追加のアクセス設定」でも同じ項目にチェックします。</li>
    <li>接続後の「Bot を招待」で対象サーバーを選びます。管理者権限は強力です。信頼できる Bot にだけ許可してください。</li>
    <li>Discord のサーバー設定で Bot のロールを管理対象のロールより上に移動します。</li></ol>
    <p class="note">トークンはパスワードと同様に扱い、チャットや第三者に送信しないでください。ソフトの終了時に Bot も切断されます。</p>`,
    btn('portal', 'Developer Portal を開く', ExternalLink, 'primary'),
  )
}
const tabs = {
  home: [LayoutDashboard, 'ダッシュボード'],
  messages: [MessagesSquare, '投稿履歴・送信'],
  voice: [AudioLines, 'ボイスチャット'],
  channels: [Hash, 'チャンネル'],
  roles: [Shield, 'ロールと権限'],
  members: [Users, 'メンバー'],
  safety: [ShieldCheck, '自動管理・招待'],
  workflows: [WandSparkles, '自動化・チケット'],
  management: [DatabaseBackup, '保護・復元'],
  settings: [Settings, 'サーバー設定'],
  audit: [ScrollText, '監査ログ'],
}
const texts = () => g.channels.filter((c) => c.text)
const voices = () => g.channels.filter((c) => c.voice)
const findCh = (id) => g?.channels.find((c) => c.id === id)
function layout() {
  const guilds = user.guilds
  root.innerHTML = `<main class="desk"><aside><div class="between brand">${logo}${ib('accounts', 'Bot の追加・切り替え', ArrowLeftRight)}</div>
    ${botStrip()}
    <div class="server">${g ? avatar(g) : icon(Radio)}${select('server', guilds.length ? pairs(guilds) : [['', '未参加']], server, 'aria-label="サーバー"')}</div>
    <nav>${Object.entries(tabs)
      .map(
        ([k, [i, t]], j) =>
          (j === 0 ? '<small>ワークスペース</small>' : j === 3 ? '<small>サーバー管理</small>' : '') +
          btn('tab', t, i, k === tab ? 'active' : '', k, !g),
      )
      .join('')}</nav>
    <div class="bottom">${!demo ? btn('invite', 'Bot を招待', UserPlus, 'invite') : ''}
    <div class="profile flex"><button class="link" title="Bot のステータス" data-do="presence">${avatar(user)}</button><div class="grow"><b>${esc(user.name)}</b><small id="online">${status()}</small></div>
    ${ib('logout', demo ? 'デモを終了' : '切断', LogOut)}</div></div>
    </aside><div class="content"><header><h2>${g ? tabs[tab][1] : 'サーバーに参加'}</h2>
    <div class="flex"><span id="roomBadge">${roomBadge()}</span>${demo ? btn('logout', 'デモを終了', FlaskConical, 'demo') : ''}
    ${g ? `<span class="tag ${g.admin ? 'green' : 'yellow'}">${icon(g.admin ? ShieldCheck : TriangleAlert, 16)}${g.admin ? '管理者' : '権限に制限あり'}</span>` : ''}
    ${appearance()}${ib('refresh', '更新', RefreshCw)}${ib('help', 'ヘルプ', CircleHelp)}</div></header>
    <div class="scroll"><div id="view" class="stack"></div></div></div></main>`
}
function status() {
  return `<i class="${online ? '' : 'off'}"></i>${demo ? 'デモモード' : online ? '接続中' : '再接続中'}`
}
async function render() {
  archive.reset()
  if (!g) {
    $('#view').innerHTML =
      `<div class="empty stack">${icon(UserPlus, 44)}<h2>Bot をサーバーに招待</h2><p>参加しているサーバーがありません。招待後に一覧を更新してください。</p>${btn('invite', 'Bot を招待', ExternalLink, 'primary')}${btn('refresh', '一覧を更新', RefreshCw, 'link')}</div>`
    return
  }
  $('#view').innerHTML = await {
    home,
    messages,
    voice,
    channels,
    roles,
    safety,
    workflows: flows.page,
    management: management.page,
    settings: settingsPage,
    audit,
    members: people,
  }[tab]()
  if (tab === 'voice' && g.room) drawRoom(g.room)
  if (tab === 'messages' && archive.active()) await archive.load()
}
async function go(next = tab) {
  if (tab === 'voice' && next !== 'voice') quiet(false)
  tab = next
  g = server ? await call('snapshot', { selected: tab === 'messages' ? dest : undefined }) : null
  if (g && !texts().some((c) => c.id === dest)) dest = texts()[0]?.id
  if (g) Object.assign(user.guilds.find((x) => x.id === g.id) || {}, { name: g.name, icon: g.icon })
  layout()
  try {
    await render()
  } catch (e) {
    $('#view').innerHTML = blank('情報を取得できませんでした。権限を確認して更新してください。')
    throw e
  }
}
async function switchTo(id) {
  quiet(true)
  outbox.clear()
  server = id
  query = ''
  dest = undefined
  g = null
  tab = 'home'
  layout()
  try {
    if (id) await outbox.load()
    await go('home')
  } catch (e) {
    $('#view').innerHTML = blank('サーバーに接続できません。右上の更新ボタンから再試行してください。')
    throw e
  }
}
const demos = new Map(),
  presences = new Map(),
  lastServers = new Map()
let demoDesktop
function profileList() {
  return demo
    ? [...demos.values()].map((d) => ({ ...d.who, connected: true, online: true, active: d === demo }))
    : user.profiles || []
}
function botStrip() {
  const list = profileList().filter((p) => p.connected)
  if (list.length < 2) return ''
  return (
    '<div class="botStrip">' +
    select(
      'botPick',
      list.map((p) => [p.id, (p.online ? '● ' : '○ ') + p.name + (demo ? '' : ' ・ ' + p.id.slice(-6))]),
      user.id,
      'aria-label="操作する Bot"',
    ) +
    '</div>'
  )
}
function accountDialog() {
  const profiles = profileList()
  dialog(
    'Bot の追加・切り替え',
    '<small>切り替え先以外の Bot も接続と自動化を維持します。マイクと受信は停止します。</small><div class="list">' +
      profiles
        .map((p) =>
          row(
            avatar(p) +
              info(
                p.name,
                (p.connected ? (p.online ? '接続中' : '再接続中') : '未接続') +
                  (p.saved ? ' ・ 保存済み' : '') +
                  ' ・ ' +
                  p.id,
              ),
            (p.active
              ? '<span class="tag green">操作中</span>'
              : btn('botActivate', p.connected ? '切り替え' : '接続', ArrowRight, 'soft', p.id)) +
              (p.connected && !demo ? ib('botDisconnect', 'この Bot を切断', LogOut, p.id, 'red') : '') +
              (p.saved ? ib('botForget', '保存情報を削除', Trash2, p.id, 'red') : ''),
          ),
        )
        .join('') +
      '</div>' +
      (demo
        ? '<p class="note">デモ用の 2 つの Bot を切り替えられます。実際には接続しません。</p>'
        : title('別の Bot を接続') +
          field(
            'Bot トークン',
            input('addToken', '', 'type="password" autocomplete="off" spellcheck="false"'),
          ) +
          check('addSave', 'この PC に暗号化して保存') +
          check('addMembers', 'Server Members Intent') +
          check('addContent', 'Message Content Intent')),
    demo
      ? btn('close', '閉じる')
      : btn('logoutAll', 'すべて切断', LogOut, 'link red') + btn('botAdd', '追加して接続', Plus, 'primary'),
    true,
  )
}
function releaseAccount() {
  clearTimeout(voiceTimer)
  if (user) {
    lastServers.set(user.id, server)
    presences.set(user.id, presence)
  }
  quiet(false)
  studio.clear()
  outbox.clear()
  if (modal.open) close()
  members = []
  archive.reset()
  chatLog = []
  bans = []
  settings = null
  g = server = null
}
async function useAccount(next) {
  releaseAccount()
  user = next
  if (!next) {
    user = demo = null
    demoDesktop = null
    demos.clear()
    presences.clear()
    lastServers.clear()
    config = await local('init')
    toast.hidden = true
    return login()
  }
  if (demos.has(next.id)) demo = demos.get(next.id)
  online = next.online !== false
  presence = presences.get(user.id) || { status: 'online', type: 0, name: '' }
  const saved = lastServers.get(next.id)
  await switchTo(next.guilds.find((s) => s.id === saved)?.id || next.guilds[0]?.id)
  if (next.warning) notify(next.warning, true)
}
async function connect(mode) {
  let next
  if (mode === 'demo') {
    demo = makeDemo(config.perm)
    const other = makeDemo(config.perm, 'luna', 'Luna Bot')
    demos.set(demo.who.id, demo)
    demos.set(other.who.id, other)
    next = demo.who
  } else if (mode === 'connectSaved') next = await local('connectSaved')
  else
    next = await local(
      'connect',
      mode === 'saved'
        ? { saved: true, id: value('profilePick'), members: on('mi'), content: on('ci') }
        : { token: value('token'), save: on('save'), members: on('mi'), content: on('ci') },
    )
  $('#token').value = ''
  return useAccount(next)
}
function title(t, action = '') {
  return `<div class="between"><h3>${t}</h3>${action}</div>`
}
const card = (body, kind = '') => `<section class="card stack ${kind}">${body}</section>`
const flows = createWorkflows({
  $,
  btn,
  ib,
  esc,
  title,
  field,
  input,
  num,
  select,
  check,
  on,
  value,
  icon,
  card,
  info,
  row,
  blank,
  ask,
  notify,
  dialog,
  close,
  call,
  context: () => ({ g, user, demo, members }),
  findCh,
  pairs,
  validate,
  go,
  date,
})
const management = createManagement({
  $,
  btn,
  ib,
  esc,
  title,
  field,
  input,
  select,
  num,
  check,
  on,
  value,
  icon,
  card,
  info,
  row,
  blank,
  ask,
  notify,
  dialog,
  close,
  call,
  context: () => ({ g, user, labels }),
  findCh,
  date,
  pairs,
  validate,
  go,
})
const outbox = createOutbox({
  $,
  btn,
  ib,
  esc,
  title,
  field,
  input,
  select,
  value,
  icon,
  card,
  info,
  row,
  blank,
  ask,
  notify,
  dialog,
  close,
  call,
  context: () => ({ g, user, archive }),
  findCh,
})
function compose(quick = false) {
  return card(
    title(
      quick ? 'クイック送信' : 'メッセージを作成',
      quick ? ib('tab', 'メッセージを開く', ChevronRight, 'messages') : '',
    ) +
      (texts().length
        ? `${select(
            'dest',
            texts().map((c) => [c.id, (c.voice ? '🔊 ' : '# ') + c.name]),
            dest,
            'aria-label="送信先"',
          )}
    <div class="composer"><textarea id="body" maxlength="2000" rows="${quick ? 4 : 3}" placeholder="メッセージを入力…" aria-label="メッセージ本文">${esc(outbox.draft(dest))}</textarea>
    <div class="between"><label class="file" title="ファイルを添付">${icon(Paperclip)}<span id="filename">添付</span><input type="file" id="file" hidden></label>
    <small id="count">${outbox.draft(dest).length.toLocaleString()} / 2,000</small></div></div>
    <div class="between wrap"><div id="quickTools" class="flex">${outbox.tools(dest)}</div>${btn('send', '送信', Send, 'primary')}</div>`
        : blank('送信できるチャンネルがありません。')),
    'compose',
  )
}
function vcList(short = false) {
  const vs = voices()
  return card(
    title(
      'ボイスチャンネル',
      short
        ? ib('tab', 'ボイスを開く', ChevronRight, 'voice')
        : `<span class="tag ${g.vc ? 'green' : ''}">${g.vc ? '接続中' : '未接続'}</span>`,
    ) +
      (!short && vs.length > 4 ? filterBox('チャンネル名・参加者名を検索') : '') +
      '<div class="list">' +
      (vs.length
        ? (short ? [...vs].sort((a, b) => Number(b.id === g.vc) - Number(a.id === g.vc)).slice(0, 3) : vs)
            .map((c) => {
              const active = c.id === g.vc
              const names = c.occupants.filter((x) => x.id !== user.id).map((x) => x.name)
              return row(
                `<span class="mini ${active ? 'green' : ''}">${icon(Volume2)}</span>` +
                  info(c.name, short ? names.length + ' 人が参加中' : names.join('、') || '参加者なし'),
                (!short ? btn('openHistory', '履歴', History, '', c.id) : '') +
                  (active
                    ? btn('leave', '退出', PhoneOff, 'red')
                    : btn('join', g.vc ? '移動' : '接続', null, 'soft', c.id)),
              )
            })
            .join('')
        : blank('ボイスチャンネルがありません。')) +
      '</div>' +
      (short
        ? btn(
            'tab',
            g.vc ? '通話・読み上げを開く' : 'すべてのボイスチャンネル',
            Headphones,
            'link more',
            'voice',
          )
        : ''),
  )
}
const statistics = createStatistics({ esc, select, call })
async function home() {
  const stats = [
    [Users, 'メンバー', g.count, 'purple'],
    [Hash, 'チャンネル', g.channels.length, 'blue'],
    [Shield, 'ロール', g.roles.length, 'pink'],
    [Headphones, 'ボイス参加中', voices().reduce((a, c) => a + c.occupants.length, 0), 'mint'],
  ]
  return `<section class="banner"><div class="eyebrow">SERVER OVERVIEW</div><h1 title="${esc(g.name)}">${esc(g.name)}</h1>
    <div class="flex">${icon(Radio, 16)} Bot の最上位ロール <span class="topRole" title="${esc(g.highest)}">${esc(g.highest)}</span></div></section>
    <div class="stats">${stats.map(([i, t, n, s]) => `<div class="card flex"><span class="mini ${s}">${icon(i, 21)}</span><div><small>${t}</small><strong class="${n >= 1000000 ? 'largeCount' : ''}">${n.toLocaleString('ja-JP')}</strong></div></div>`).join('')}</div>
    <div class="split">${compose(true)}<div id="quickVoice">${vcList(true)}</div></div>
    <div id="homeFavorites">${outbox.favorites()}</div>
    ${await statistics.page(!!demo)}`
}
const archive = createHistory({
  outbox,
  esc,
  icon,
  ib,
  btn,
  avatar,
  select,
  input,
  field,
  value,
  blank,
  notify,
  call,
  local,
  dialog,
  close,
  ask,
  context: () => ({
    g,
    demo,
    user,
    speech: () => ({ name: value('synthName') || preferred, rate: +value('rate') || speed }),
  }),
  setDest: (id) => {
    dest = id
  },
})
function messages() {
  return archive.template(dest)
}
let installed,
  chatLog = [],
  listenVol = 80,
  preferred = localStorage.orbitVoice || '',
  speed = 1
const studio = createStudio({
  $,
  esc,
  btn,
  ib,
  input,
  select,
  field,
  num,
  title,
  check,
  value,
  on,
  dialog,
  close,
  row,
  info,
  card,
  icon,
  call,
  voiceCall,
  notify,
  context: () => ({ g, user, demo, stopEpoch }),
  decodeTrack,
  quiet,
  ask,
})
let pressed,
  outputEpoch = 0,
  stopEpoch = 0,
  micEpoch = 0
function releasePTT() {
  if (!pressed) return
  pressed = null
  muteNow()
}
function filterBox(placeholder) {
  return (
    '<div class="finder">' +
    icon(Search) +
    input('filter', '', `type="search" placeholder="${placeholder}"`) +
    '</div><small id="emptyFilter" hidden>一致する項目がありません。</small>'
  )
}
function roomBadge() {
  if (g?.room?.mic && tab === 'voice')
    return btn('muteNow', demo ? 'マイクをオフ' : '送信中・マイクを切る', MicOff, 'red hotMic')
  if (!g?.vc || tab === 'voice') return ''
  return btn('tab', g.room?.auto ? '自動読み上げ中' : 'VC 接続中', AudioLines, 'liveLink', 'voice')
}
function muteNow() {
  pressed = null
  micEpoch++
  devices.closeMic()
  if (!g?.room) return
  if (demo) drawRoom(demo.run('mic', { enabled: false }))
  else window.orbit.quiet(g.id, g.room.session, 'mic')
}
function quiet(all) {
  pressed = null
  micEpoch++
  outputEpoch++
  if (all) stopEpoch++
  devices.closeMic()
  devices.closeOutput()
  devices.stopPreview()
  if (!g?.room) return
  if (!demo) window.orbit.quiet(g.id, g.room.session, all)
  else {
    demo.run('mic', { enabled: false })
    drawRoom(demo.run('monitor', { enabled: false }))
    if (all) {
      demo.run('auto', {})
      demo.run('stop', {})
    }
  }
}
async function local(op, p = {}) {
  const r = await window.orbit.call(op, p)
  if (r.error) throw Error(r.error)
  return r.data
}
function drawRoom(data) {
  if (!g?.room || data.session !== g.room.session) return
  g.room = data
  if ($('#roomBadge')) $('#roomBadge').innerHTML = roomBadge()
  if (!$('#studio')) return
  const { mic, listen, auto, current, queue, playing, tracks = [] } = data
  for (const [key, active, caption, onIcon, offIcon] of [
    ['monitor', listen, 'VC の音を聞く', Headphones, HeadphoneOff],
    ['mic', mic, 'マイクで話す', Mic, MicOff],
  ]) {
    const el = $('#' + key)
    el.setAttribute('aria-pressed', String(active))
    el.innerHTML = icon(active ? onIcon : offIcon, 20) + caption + '<b>' + (active ? 'オン' : 'オフ') + '</b>'
  }
  drawMicLabel(mic)
  studio.draw(data)
  if (!mic) $('#micLevel').value = 0
  if (!listen) $('#outLevel').value = 0
  $('#autoSwitch').innerHTML = btn(
    'auto',
    auto ? '自動読み上げを停止' : '自動読み上げを開始',
    auto ? Square : Play,
    auto ? 'red' : 'soft',
    '',
    !user.content,
  )
  $('#autoLabel').innerHTML = auto ? '<span class="tag green">有効</span>' : '<span class="tag">オフ</span>'
  $('#source').disabled = $('#names').disabled = !!auto
  $('#now').textContent = current || (tracks.length ? '音楽を再生中' : '再生待ちなし')
  $('#queued').textContent = queue ? '次に ' + queue + ' 件' : ''
  $('[data-do="stop"]').disabled = !playing
  $('[data-do="skip"]').disabled = !current
  $('#musicCount').textContent = tracks.length + ' / 4 曲'
  $('[data-do="stopMusic"]').disabled = !tracks.length
  $('[data-do="play"]').disabled = tracks.length >= 4
  const list = $('#musicList')
  const key = JSON.stringify(tracks)
  if (list.dataset.key !== key) {
    list.dataset.key = key
    list.innerHTML = tracks
      .map((t) => {
        const seconds = Math.ceil(t.duration)
        const pct = Math.round(t.volume * 100)
        return `<div class="track flex">${icon(Volume2, 16)}<b class="grow" title="${esc(t.name)}">${esc(t.name)}</b>
        <small>${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}</small>
        <input type="range" aria-label="${esc(t.name)} の音量" data-track="${esc(t.id)}" min="0" max="100" value="${pct}"><small>${pct}%</small>
        ${btn('stopTrack', '停止', Square, '', t.id)}</div>`
      })
      .join('')
  }
}
function drawMicLabel(mic) {
  const key = studio.ptt()
  $('#mic').disabled = !!key && !mic
  $('#micInfo').textContent = mic
    ? demo
      ? 'デモ中・マイク未使用'
      : 'マイクを VC に送信中'
    : key
      ? key + ' を押して話す'
      : localStorage.orbitInput
        ? '選択したマイク'
        : '既定のマイク'
}
function speakers() {
  const people = findCh(g.vc)?.occupants.filter((p) => p.id !== user.id) || []
  return (
    `<span class="flex">${icon(Users, 16)}${people.length} 人</span>` +
    people.map((p) => `<span id="speaker-${esc(p.id)}" class="chip">${esc(p.name)}</span>`).join('')
  )
}
function vcMessages() {
  return chatLog.length
    ? chatLog
        .map(
          (m) =>
            `<div><b>${esc(m.name)}</b><small class="inline">　${date(m.time)}</small><div class="message">${esc(postText(m)) || emptyPost(m, user, btn, 'vcOpen', demo)}</div></div>`,
        )
        .join('')
    : blank('メッセージはまだありません。')
}
async function voice() {
  if (!g.vc)
    return (
      card(
        `<div class="flex"><span class="mini mint">${icon(AudioLines, 24)}</span>${info('ボイスチャンネルを選択', '接続後に通話・読み上げ・チャットを利用できます。マイクと受信はオフで始まります。')}</div>`,
        'intro',
      ) + vcList()
    )
  if (!installed?.length) installed = await local('voiceNames').catch(() => [])
  const r = g.room
  const voiceList = installed.map((v) => [v.name, v.name.replace('Microsoft ', '') + ' ・ ' + v.language])
  voiceList.push(['bouyomi', '棒読みちゃん'])
  preferred = r.auto?.name || (voiceList.some(([name]) => name === preferred) ? preferred : voiceList[0][0])
  speed = r.auto?.rate || speed
  let chat
  try {
    chatLog = (await call('messages', { channel: g.vc })).slice(0, 15)
    chat = vcMessages()
  } catch {
    chatLog = []
    chat = blank('投稿履歴を取得できません。履歴の閲覧権限を確認してください。')
  }
  const source = r.auto?.source || g.vc
  const levels = [0.7, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2].map((v) => [v, v + ' 倍'])
  await studio.load(voiceList, levels)
  return `<div class="stack" id="studio">
 <section class="roomHead">
 <div class="between">
 <div class="flex grow"><span class="roomIcon">${icon(AudioLines, 26)}</span><div class="grow"><small><i></i>ボイス接続中</small><h2>${esc(findCh(g.vc)?.name)}</h2></div></div>
 <div class="flex">${btn('moveRoom', '移動', ArrowLeftRight, '', '', voices().length < 2)}${btn('leave', '退出', PhoneOff, 'red')}</div></div>
 <div class="participants" id="speakers">${speakers()}</div>
 <div class="split">
 <div><button id="monitor" data-do="monitor" class="device"></button>
 <div class="levels">${icon(Volume2, 16)}<input id="listenVol" aria-label="受信音量" type="range" min="0" max="150" value="${listenVol}"><span id="listenPct">${listenVol}%</span><meter id="outLevel" max="1" value="0" aria-label="受信レベル"></meter></div></div>
 <div><button id="mic" data-do="mic" class="device"></button>
 <div class="levels"><small id="micInfo"></small><meter id="micLevel" max="1" value="0" aria-label="マイク入力レベル"></meter></div></div>
 </div>${studio.tools()}</section>
 <div class="split speechPanel">
 ${card(
   title(icon(Speech, 21) + ' テキスト読み上げ', '<small id="length">0 / 300</small>') +
     `<textarea id="say" rows="3" maxlength="300" placeholder="VC で読み上げたい文章を入力…" aria-label="読み上げる文章"></textarea>
 ${btn('bouyomiHelp', '棒読みちゃん連携設定', Settings, 'link')}
 <div class="flex voiceOptions">${select('synthName', voiceList, preferred, 'aria-label="声"')}${select('rate', levels, speed, 'aria-label="読み上げ速度"')}</div>
 <div class="between">${btn('preview', '試聴', Headphones)}${btn('speak', 'VC で読み上げ', AudioLines, 'primary')}</div>`,
 )}
 ${card(
   title(icon(MessagesSquare, 20) + ' チャット自動読み上げ', '<span id="autoLabel"></span>') +
     field(
       '読み上げ元',
       select(
         'source',
         texts().map((c) => [c.id, (c.id === g.vc ? '接続中の VC　' : c.voice ? 'VC　' : '# ') + c.name]),
         source,
       ),
     ) +
     check('names', '投稿者の名前も読み上げる', r.auto?.names) +
     `<small>${!user.content ? '接続時に Message Content Intent をオンにしてください。' : '有効にした後の新着投稿が対象です。Bot の投稿は除きます。'}</small>
 <div id="autoSwitch"></div>`,
 )}
 </div>
 ${!installed.length ? '<p class="note">Windows の音声が見つかりません。「設定」→「時刻と言語」で日本語音声を追加してください。</p>' : ''}
 <div class="transport"><div class="flex grow">${icon(ListMusic, 20)}<b id="now"></b><small id="queued"></small></div>
 <div class="flex"><label for="sendVol">再生音量</label><input id="sendVol" aria-label="読み上げ・ファイル音量" type="range" min="0" max="150" value="${Math.round(r.volume * 100)}"><small id="sendPct">${Math.round(r.volume * 100)}%</small>
 ${ib('skip', '次の読み上げへ', SkipForward)}${btn('stop', 'すべて停止', Square)}</div></div>
 ${card(
   title(
     icon(FileAudio, 20) + ' 音楽の同時再生',
     '<div class="flex"><small id="musicCount"></small>' +
       btn('stopMusic', '音楽を全停止', Square, 'red') +
       '</div>',
   ) +
     `<div class="flex"><input type="file" multiple accept="audio/*" id="audio" aria-label="音楽ファイルを選択">${btn('play', '追加して再生', Play, 'soft')}</div>
    <small>複数選択で同時に開始します。1 曲 3 分以内・20 MB 以下。読み上げ中は音楽の音量を自動で下げます。</small><div id="musicList"></div>`,
 )}
 ${studio.music()}
 ${card(
   title(
     icon(MessageCircle, 19) + ' VC チャット',
     '<div class="flex">' +
       btn('vcHistory', '過去の投稿', History, 'soft') +
       ib('refreshChat', '投稿を更新', RefreshCw) +
       '</div>',
   ) +
     `<div class="flex">${input('vcText', '', 'maxlength="2000" placeholder="接続中の VC に文字で投稿…"')}${btn('vcSend', '送信', Send, 'primary')}</div><div class="chatLog" id="vcLog">${chat}</div>`,
 )}
 <div id="vcArchive" hidden></div>
 <small>${demo ? 'デモでは「試聴」だけがこの PC で鳴ります。マイクや VC には接続しません。' : '参加者に知らせてから受信してください。録音はしません。画面移動でマイクと受信がオフになります。'}</small>
 </div>`
}
function speechSettings() {
  return { name: value('synthName'), rate: +value('rate'), names: on('names') }
}
async function voiceCall(a, p = {}) {
  if (!g?.room) throw Error('VC が切断されました。')
  const session = g.room.session
  const result = await call(a, { ...p, session })
  if (g?.room?.session === session) drawRoom(result)
}
async function audioAction(a, id) {
  const r = g.room
  if (!r) throw Error('ボイスに接続してください。')
  const args = speechSettings()
  const output = outputEpoch,
    playback = stopEpoch
  const canOutput = () => output === outputEpoch && g?.room?.session === r.session && tab === 'voice'
  switch (a) {
    case 'mic':
      if (r.mic) {
        return muteNow()
      }
      if (studio.ptt() && !pressed) return
      const epoch = ++micEpoch
      const allowed = () => epoch === micEpoch && g?.room?.session === r.session && tab === 'voice'
      devices.stopPreview()
      if (!demo) {
        await call('prepareMic', { session: r.session })
        try {
          if (!allowed()) return
          await devices.openMic(
            server,
            r.session,
            () => {
              if (g?.room?.session === r.session) {
                quiet(false)
                notify('マイクの接続が切れたため、送受信を停止しました。', true)
              }
            },
            allowed,
          )
        } finally {
          try {
            await local('endProbe')
          } catch (e) {
            devices.closeMic()
            throw e
          }
        }
      }
      try {
        if (!allowed()) return devices.closeMic()
        await voiceCall(a, { enabled: true })
        if (!allowed()) muteNow()
      } catch (e) {
        devices.closeMic()
        throw e
      }
      return
    case 'monitor':
      if (r.listen) {
        devices.closeOutput()
        return voiceCall(a, { enabled: false })
      }
      if (!demo) {
        if (
          !confirm(
            'この PC で参加者の声を再生します。参加者に知らせてから開始してください。録音は行いません。',
          )
        )
          return
        try {
          await devices.openOutput(listenVol / 100)
        } catch (e) {
          if (!canOutput()) return
          throw e
        }
        if (!canOutput()) return devices.closeOutput()
      }
      try {
        await voiceCall(a, { enabled: true })
      } catch (e) {
        devices.closeOutput()
        throw e
      }
      return
    case 'preview':
    case 'speak': {
      const text = value('say').trim()
      if (a === 'preview') {
        if (r.mic) throw Error('試聴する前にマイクをオフにしてください。')
        const wav = await local('preview', {
          ...args,
          text: studio.read(text || 'こんにちは。読み上げ音声のテストです。'),
        })
        if (canOutput()) return devices.playPreview(wav)
        return
      }
      if (!text) throw Error('読み上げる文章を入力してください。')
      await voiceCall(a, { ...args, text })
      $('#say').value = ''
      $('#length').textContent = '0 / 300'
      return
    }
    case 'auto': {
      const channel = r.auto ? null : value('source')
      if (channel && !demo && args.name === 'bouyomi') await local('bouyomiCheck')
      if (playback !== stopEpoch || g?.room?.session !== r.session) return
      if (
        channel &&
        channel !== g.vc &&
        !ask(
          '「' +
            findCh(channel).name +
            '」の新着投稿を「' +
            findCh(g.vc).name +
            '」の参加者に読み上げます。公開範囲を確認しましたか？',
        )
      )
        return
      return voiceCall(a, { ...args, channel })
    }
    case 'vcSend': {
      const content = value('vcText').trim()
      if (!content) throw Error('投稿する文章を入力してください。')
      await call('send', { channel: g.vc, content })
      $('#vcText').value = ''
      notify('VC チャットに投稿しました。')
      if (!demo) return
    }
    case 'refreshChat':
      chatLog = (await call('messages', { channel: g.vc })).slice(0, 15)
      $('#vcLog').innerHTML = vcMessages()
      return
    case 'moveRoom':
      return dialog(
        '移動先を選択',
        '<p>移動すると送受信・自動読み上げ・再生を停止します。</p>' +
          voices()
            .filter((c) => c.id !== g.vc)
            .map((c) =>
              row(
                info(c.name, c.occupants.length + ' 人'),
                btn('join', '移動', ArrowLeftRight, 'soft', c.id),
              ),
            )
            .join(''),
      )
    case 'stop':
      devices.stopPreview()
      return voiceCall('stop')
    case 'skip':
      return voiceCall('skip')
    case 'stopMusic':
      return voiceCall(a)
    case 'stopTrack':
      return voiceCall(a, { id })
    case 'play':
      return play()
  }
}
async function play() {
  const el = $('#audio'),
    files = [...el.files],
    playback = stopEpoch,
    session = g.room.session
  if (!files.length || files.some((f) => f.size > 20 * 1024 * 1024))
    throw Error('1 曲 20 MB 以下の音声ファイルを選択してください。')
  if (files.length + (g.room.tracks?.length || 0) > 4) throw Error('同時に再生できる曲は 4 曲までです。')
  const ctx = new OfflineAudioContext(2, 1, 48000)
  const tracks = []
  for (const file of files) {
    tracks.push(await decodeTrack(ctx, file))
    if (playback !== stopEpoch) return
    if (g?.room?.session !== session) throw Error('VC が変更されたため再生を中止しました。')
  }
  await voiceCall('play', { tracks })
  el.value = ''
}
async function decodeTrack(ctx, file) {
  const audio = await ctx.decodeAudioData(await file.arrayBuffer()).catch(() => {
    throw Error('音声を読み込めません。MP3 または WAV をお試しください。')
  })
  if (audio.duration > 180) throw Error('音声は 3 分以内にしてください。')
  const pcm = new Int16Array(audio.length * 2)
  for (let j = 0; j < 2; j++) {
    const track = audio.getChannelData(Math.min(j, audio.numberOfChannels - 1))
    for (let i = 0; i < track.length; i++)
      pcm[i * 2 + j] = Math.round(Math.min(1, Math.max(-1, track[i])) * 32767)
  }
  return { name: file.name, pcm: new Uint8Array(pcm.buffer) }
}
const types = [
  [0, 'テキスト'],
  [2, 'ボイス'],
  [4, 'カテゴリー'],
  [5, 'アナウンス'],
  [13, 'ステージ'],
  [15, 'フォーラム'],
]
const typeName = (t) => types.find(([n]) => n === t)?.[1] || 'その他'
const saveBtn = (a, id) => btn('close', 'キャンセル') + btn(a, '保存', Save, 'primary', id)
function channels() {
  const list = g.channels.filter((c) => types.some(([t]) => t === c.type) || c.type === 16)
  return card(
    title('チャンネル一覧', btn('newChannel', '新規作成', Plus, 'primary')) +
      filterBox('チャンネル・カテゴリーを検索') +
      '<div class="list">' +
      list
        .map((c) =>
          row(
            icon(c.voice ? Volume2 : c.type === 4 ? Folder : c.type === 5 ? Megaphone : Hash) +
              info(c.name, [findCh(c.parent)?.name, typeName(c.type)].filter(Boolean).join(' / ')),
            (c.text ? outbox.star(c.id) + btn('openHistory', '履歴', History, '', c.id) : '') +
              ([0, 5, 15, 16].includes(c.type) ? ib('threads', 'スレッドの一覧', ThreadsIcon, c.id) : '') +
              btn('access', '権限', Shield, '', c.id) +
              ib('editChannel', '編集', Pencil, c.id) +
              ib('deleteChannel', '削除', Trash2, c.id, 'red'),
          ),
        )
        .join('') +
      '</div>',
  )
}
function channelEditor(id) {
  const c = findCh(id) || {}
  dialog(
    id ? 'チャンネルを編集' : 'チャンネルを作成',
    (!id ? field('種類', select('type', types, 0)) : '') +
      field('チャンネル名', input('name', c.name, 'maxlength="100" required')) +
      '<div id="extra" class="stack"></div>',
    saveBtn('saveChannel', id),
  )
  channelFields(c)
}
function channelFields(c = {}) {
  const t = c.type ?? Number(value('type'))
  const vc = [2, 13].includes(t)
  $('#extra').innerHTML =
    (t !== 4
      ? field(
          'カテゴリー',
          select('parent', [['', 'なし'], ...pairs(g.channels.filter((x) => x.type === 4))], c.parent),
        )
      : '') +
    (vc
      ? `<div class="split">${field('人数制限（0 で無制限）', num('limit', c.userLimit || 0, 0, t === 13 ? 10000 : 99))}
      ${field('ビットレート（kbps）', num('bitrate', (c.bitrate || 64000) / 1000, 8, 384))}</div>
      ${field('地域 ID（空欄で自動）', input('region', c.rtcRegion, 'placeholder="例　japan"'))}
      ${
        t === 2
          ? field(
              '映像品質',
              select(
                'quality',
                [
                  [1, '自動'],
                  [2, 'フル画質'],
                ],
                c.videoQualityMode,
              ),
            )
          : ''
      }`
      : t !== 4
        ? field('トピック', `<textarea id="topic" rows="3" maxlength="1024">${esc(c.topic)}</textarea>`)
        : '') +
    (t !== 4
      ? field('低速モード（秒）', num('rate', c.rateLimitPerUser || 0, 0, 21600)) +
        check('nsfw', '年齢制限あり', c.nsfw)
      : '') +
    (c.id ? field('表示位置（同じ種類内）', num('position', c.position ?? 0, 0, g.channels.length)) : '')
}
function channelData(id) {
  const c = findCh(id) || {}
  const data = { name: value('name').trim() }
  if ($('#parent')) data.parent = value('parent') || null
  if ($('#topic')) data.topic = value('topic')
  if ($('#limit'))
    Object.assign(data, {
      userLimit: +value('limit'),
      bitrate: +value('bitrate') * 1000,
      rtcRegion: value('region').trim() || null,
    })
  if ($('#quality')) data.videoQualityMode = +value('quality')
  if ($('#rate')) Object.assign(data, { rateLimitPerUser: +value('rate'), nsfw: on('nsfw') })
  if (id && +value('position') !== c.position) data.position = +value('position')
  if (!data.name) throw Error('名前を入力してください。')
  return { channel: id, type: c.type ?? Number(value('type')), data }
}
const labels = {
  CreateInstantInvite: '招待を作成',
  KickMembers: 'メンバーをキック',
  BanMembers: 'メンバーを BAN',
  Administrator: '管理者（全権限）',
  ManageChannels: 'チャンネルの管理',
  ManageGuild: 'サーバーの管理',
  AddReactions: 'リアクションを追加',
  ViewAuditLog: '監査ログを表示',
  PrioritySpeaker: '優先スピーカー',
  Stream: '配信',
  ViewChannel: 'チャンネルを見る',
  SendMessages: 'メッセージを送信',
  SendTTSMessages: '読み上げメッセージ',
  ManageMessages: 'メッセージの管理',
  EmbedLinks: 'リンクの埋め込み',
  AttachFiles: 'ファイルを添付',
  ReadMessageHistory: '投稿履歴を読む',
  MentionEveryone: '全体メンション',
  UseExternalEmojis: '外部絵文字',
  ViewGuildInsights: 'サーバー分析',
  Connect: 'ボイスに接続',
  Speak: '発言',
  MuteMembers: 'マイクをミュート',
  DeafenMembers: 'スピーカーをミュート',
  MoveMembers: 'メンバーの移動',
  UseVAD: '音声検出を使用',
  ChangeNickname: 'ニックネームの変更',
  ManageNicknames: 'ニックネームの管理',
  ManageRoles: 'ロールの管理',
  ManageWebhooks: 'ウェブフックの管理',
  ManageGuildExpressions: '絵文字・スタンプの管理',
  UseApplicationCommands: 'アプリコマンドの使用',
  RequestToSpeak: 'スピーカー参加を申請',
  ManageEvents: 'イベントの管理',
  ManageThreads: 'スレッドの管理',
  CreatePublicThreads: '公開スレッドの作成',
  CreatePrivateThreads: '非公開スレッドの作成',
  UseExternalStickers: '外部スタンプ',
  SendMessagesInThreads: 'スレッド内で送信',
  UseEmbeddedActivities: 'アクティビティを使用',
  ModerateMembers: 'タイムアウト',
  ViewCreatorMonetizationAnalytics: '収益化の分析',
  UseSoundboard: 'サウンドボード',
  CreateGuildExpressions: '絵文字・スタンプの作成',
  CreateEvents: 'イベントの作成',
  UseExternalSounds: '外部サウンド',
  SendVoiceMessages: 'ボイスメッセージを送信',
  SetVoiceChannelStatus: 'ボイスのステータス設定',
  SendPolls: '投票を作成',
  UseExternalApps: '外部アプリ',
  PinMessages: 'メッセージのピン留め',
  BypassSlowmode: '低速モードを免除',
}
const has = (mask, bit) => (BigInt(mask || 0) & BigInt(bit)) !== 0n
function roleOf(id) {
  return g.roles.find((r) => r.id === id)
}
function roles() {
  return card(
    title(
      'ロール一覧',
      '<div class="flex">' +
        btn('guardChoose', '権限シミュレーター', Eye) +
        btn('editRole', '新規作成', Plus, 'primary') +
        '</div>',
    ) +
      filterBox('ロールを検索') +
      '<p>Bot の最上位ロール「' +
      esc(g.highest) +
      '」より下のロールを編集できます。連携サービスが管理するロールは対象外です。</p><div class="list">' +
      g.roles
        .map((r) =>
          row(
            `<input type="color" disabled value="${esc(r.color)}" aria-label="色">` +
              info(
                r.name,
                r.managed ? '連携サービス' : has(r.permissions, 8) ? '管理者' : '位置 ' + r.position,
              ),
            (r.editable && r.id !== g.id ? ib('deleteRole', '削除', Trash2, r.id, 'red') : '') +
              btn('editRole', r.editable ? '編集' : '表示', r.editable ? Pencil : LockKeyhole, '', r.id),
          ),
        )
        .join('') +
      '</div>',
  )
}
const permEntries = () => Object.entries(user.perm)
function roleEditor(id) {
  const r = roleOf(id) || { editable: true, permissions: '0' }
  const everyone = id === g.id
  dialog(
    id ? 'ロールの権限と設定' : 'ロールを作成',
    `<fieldset class="stack" ${r.editable ? '' : 'disabled'}>
    ${
      everyone
        ? '<p class="note">@everyone の変更はサーバー全員に適用されます。</p>'
        : `<div class="flex">${field('ロール名', input('name', r.name, 'required maxlength="100"'))}
      ${field('色', input('color', r.color || '#000000', 'type="color"'))}
      ${id ? field('位置', num('position', r.position, 1, Math.max(1, g.botPosition - 1))) : ''}</div>
      ${check('hoist', 'メンバー一覧に分けて表示', r.hoist)}${check('mention', '誰でもメンション可能', r.mentionable)}`
    }
    <h3>権限</h3><div class="perms">${permEntries()
      .map(([k, b]) => check(k, esc(labels[k] || k), has(r.permissions, b)))
      .join('')}</div></fieldset>`,
    r.editable ? saveBtn('saveRole', id) : btn('close', '閉じる'),
    true,
  )
}
function roleData(id) {
  const r = roleOf(id) || {}
  let bits = BigInt(r.permissions || 0)
  for (const [key, b] of permEntries()) bits = on(key) ? bits | BigInt(b) : bits & ~BigInt(b)
  const data = { permissions: String(bits) }
  if (id !== g.id) {
    Object.assign(data, { name: value('name').trim(), hoist: on('hoist'), mentionable: on('mention') })
    if (!data.name) throw Error('ロール名を入力してください。')
    if (value('color') !== r.color) data.color = value('color')
    if (id && +value('position') !== r.position) data.position = +value('position')
  }
  return { data, role: id }
}
const guildOnly = new Set([
  'Administrator',
  'ManageGuild',
  'KickMembers',
  'BanMembers',
  'ViewAuditLog',
  'ViewGuildInsights',
  'ManageNicknames',
  'ChangeNickname',
  'ManageGuildExpressions',
  'CreateGuildExpressions',
  'ModerateMembers',
  'ViewCreatorMonetizationAnalytics',
])
const accessPerms = () => permEntries().filter(([k]) => !guildOnly.has(k))
function access(id) {
  const c = findCh(id)
  const targets = [
    ...g.roles.map((r) => [r.id, 'ロール　' + r.name]),
    ...c.overwrites.filter((o) => o.type === 1).map((o) => [o.id, 'ユーザー　' + o.id]),
    ['new', 'ユーザー ID を指定…'],
  ]
  dialog(
    c.name + ' の権限',
    field('対象', select('target', targets, g.id)) + '<div id="accessFields"></div>',
    btn('resetAccess', '上書きを削除', Trash2, 'red', id) +
      btn('saveAccess', '権限を保存', Save, 'primary', id),
    true,
  )
  $('#target').onchange = () => accessFields(c)
  accessFields(c)
}
function accessFields(c) {
  const o = c.overwrites.find((x) => x.id === value('target'))
  $('#accessFields').innerHTML =
    (value('target') === 'new'
      ? field('ユーザー ID', input('uid', '', 'required pattern="[0-9]{15,22}"'))
      : '') +
    '<div class="list">' +
    accessPerms()
      .map(([k, b]) =>
        row(
          esc(labels[k] || k),
          select(
            k,
            [
              ['', '継承'],
              ['a', '許可'],
              ['d', '拒否'],
            ],
            has(o?.allow, b) ? 'a' : has(o?.deny, b) ? 'd' : '',
          ),
        ),
      )
      .join('') +
    '</div>'
  $('[data-do="resetAccess"]').disabled = !o
}
function accessData(id, remove) {
  const target = value('target') === 'new' ? value('uid').trim() : value('target')
  const c = findCh(id),
    o = c.overwrites.find((x) => x.id === target)
  if (value('target') === 'new' && o) throw Error('既存のユーザーを一覧から選んでください。')
  let allow = BigInt(o?.allow || 0),
    deny = BigInt(o?.deny || 0)
  for (const [k, b] of accessPerms()) {
    const bit = BigInt(b)
    allow = value(k) === 'a' ? allow | bit : allow & ~bit
    deny = value(k) === 'd' ? deny | bit : deny & ~bit
  }
  return {
    channel: id,
    target,
    type: roleOf(target) ? 0 : 1,
    allow: String(allow),
    deny: String(deny),
    remove,
  }
}
async function people() {
  members = await call('members', { q: query })
  return card(
    title('メンバー管理', btn('bans', 'BAN 一覧', Ban)) +
      `<div class="flex">${input('query', query, 'placeholder="ユーザー名・表示名の先頭またはユーザー ID" maxlength="100"')}${btn('search', '検索', Search, 'primary')}</div>
    <small>${user.members ? '最大 100 人を表示します。' : '現在取得できるメンバーのみ表示しています。全体の検索には Server Members Intent を有効にするか、ID を入力してください。'}</small>
    <div class="list">${
      members
        .map((m) =>
          row(
            avatar(m) + info(m.name, '@' + m.tag + ' ・ ' + m.id),
            (m.bot ? '<span class="tag">BOT</span>' : '') +
              (m.until > Date.now() ? '<span class="tag yellow">タイムアウト中</span>' : '') +
              (m.voice ? icon(Volume2) : '') +
              btn('manage', '管理', SlidersHorizontal, '', m.id),
          ),
        )
        .join('') || blank('該当するメンバーがいません。')
    }</div>`,
  )
}
function manage(id) {
  const m = members.find((x) => x.id === id)
  const action = (a, t, i, disable = false, kind = '') => btn('member', t, i, kind, a, disable)
  const rs = g.roles.filter((r) => r.editable && r.id !== g.id)
  dialog(
    m.name + ' を管理',
    `<div id="person" data-id="${esc(id)}" class="flex">${avatar(m)}${info('@' + m.tag, m.id)}${btn('guardPerson', '権限を確認', Eye, '', m.id)}</div>
    ${field('監査ログに残す理由（任意）', input('reason', '', 'maxlength="300"'))}
    <div class="group stack">${title('ニックネームとロール')}
    <div class="flex">${input('nick', m.nick, 'maxlength="32" placeholder="ニックネーム"')}${action('nick', '変更', Pencil, !m.manageable && m.id !== user.id)}</div>
    <small>付与済み　${esc(
      g.roles
        .filter((r) => r.id !== g.id && m.roles.includes(r.id))
        .map((r) => r.name)
        .join('、') || 'なし',
    )}</small>
    <div class="flex">${select(
      'memberRole',
      rs.map((r) => [r.id, r.name + (m.roles.includes(r.id) ? '（付与済み）' : '')]),
    )}${action('addRole', '付与', Plus, !rs.length)}${action('removeRole', '解除', X, !rs.length)}</div></div>
    ${
      m.voice
        ? `<div class="group stack">${title('ボイス操作')}
    <div class="flex">${select('move', [['', 'ボイスから切断'], ...pairs(voices())], m.voice)}${action('move', '適用', Check)}</div>
    <div class="flex">${action('mute', m.mute ? 'マイクを解除' : 'マイクをミュート', MicOff)}${action('deaf', m.deaf ? 'スピーカーを解除' : 'スピーカーをミュート', Headphones)}</div></div>`
        : ''
    }
    <div class="group stack">${title('モデレーション', m.bot ? '' : btn('flowWarnings', '警告ポイント', TriangleAlert, 'soft', m.id))}
    ${m.until > Date.now() ? '<small>タイムアウト期限　' + date(m.until) + '</small>' : ''}
    <div class="flex">${select(
      'duration',
      [
        [1, '1 分'],
        [5, '5 分'],
        [10, '10 分'],
        [60, '1 時間'],
        [1440, '1 日'],
        [10080, '1 週間'],
        [40320, '28 日'],
        [0, '解除'],
      ],
      10,
    )}
    ${action('timeout', 'タイムアウトを適用', Shield, !m.moderatable)}</div></div>`,
    action('kick', 'キック', DoorOpen, !m.kickable, 'red') + action('ban', 'BAN', Ban, !m.bannable, 'red'),
  )
}
async function banList() {
  bans = await call('bans')
  dialog(
    'BAN 一覧（最大 100 件）',
    '<div class="list">' +
      (bans
        .map((b) => row(info(b.name, b.reason || b.id), btn('unban', 'BAN を解除', UserRound, '', b.id)))
        .join('') || blank('BAN されたユーザーはいません。')) +
      '</div>',
  )
}
async function audit() {
  const entries = await call('audit')
  return card(
    title('最近の操作（最大 50 件）') +
      '<div class="list">' +
      (entries
        .map((e) =>
          row(
            info((e.name || '不明') + ' ・ ' + e.action, [e.target, e.reason].filter(Boolean).join(' ／ ')),
            date(e.time),
          ),
        )
        .join('') || blank('記録はありません。')) +
      '</div>',
  )
}
const images = {
  icon: 'サーバーアイコン',
  banner: 'バナー',
  splash: '招待背景',
  discovery_splash: '発見ページの背景',
}
const features = {
  COMMUNITY: 'コミュニティを有効にする',
  DISCOVERABLE: 'サーバーをディスカバリーに公開する（条件あり）',
  INVITES_DISABLED: '招待を一時停止する',
  RAID_ALERTS_DISABLED: 'レイド警告を停止する',
}
const notices = [
  '参加時のメッセージ',
  'ブーストの通知',
  '設定のヒント',
  '歓迎ステッカーの返信ボタン',
  'サブスク購入の通知',
  'サブスク通知の返信ボタン',
]
function fields() {
  const tx = [['', 'なし'], ...pairs(g.channels.filter((c) => [0, 5].includes(c.type)))]
  const langs = new Intl.DisplayNames('ja', { type: 'language' })
  return [
    [
      'verification_level',
      '認証レベル',
      [
        [0, 'なし'],
        [1, '低'],
        [2, '中'],
        [3, '高'],
        [4, '最高'],
      ],
      true,
    ],
    [
      'explicit_content_filter',
      '不適切な画像のフィルター',
      [
        [0, '無効'],
        [1, 'ロールのないメンバー'],
        [2, '全メンバー'],
      ],
      true,
    ],
    [
      'default_message_notifications',
      '既定の通知',
      [
        [0, 'すべてのメッセージ'],
        [1, 'メンションのみ'],
      ],
      true,
    ],
    ['preferred_locale', '優先言語', user.locales.map((l) => [l, langs.of(l)])],
    ['afk_channel_id', 'AFK チャンネル', [['', 'なし'], ...pairs(voices().filter((c) => c.type === 2))]],
    ['afk_timeout', 'AFK までの時間', [1, 5, 15, 30, 60].map((n) => [n * 60, n + ' 分']), true],
    ['system_channel_id', 'システムチャンネル', tx],
    ['rules_channel_id', 'ルールチャンネル', tx],
    ['public_updates_channel_id', 'コミュニティの更新情報', tx],
    ['safety_alerts_channel_id', '安全に関する警告', tx],
  ]
}
async function settingsPage() {
  settings = await call('settings')
  const s = settings
  return (
    card(
      title('サーバープロフィール', btn('widget', 'ウィジェット', MonitorCog)) +
        field('サーバー名', input('name', s.name, 'minlength="2" maxlength="100" required')) +
        field('説明', `<textarea id="desc" rows="3" maxlength="120">${esc(s.description)}</textarea>`) +
        check('boost', 'ブーストの進捗バーを表示', s.premium_progress_bar_enabled) +
        `<details><summary>${icon(Pencil)}画像を変更${icon(ChevronDown)}</summary>
    <p>PNG・JPEG・GIF、各 10 MB まで。利用できる画像はサーバーの機能によって異なります。</p>
    ${Object.entries(images)
      .map(([k, t]) =>
        row(
          t,
          `<input type="file" id="${k}" accept="image/png,image/jpeg,image/gif">${s[k] ? check(k + 'Remove', '削除') : ''}`,
        ),
      )
      .join('')}</details>`,
    ) +
    card(
      title('セキュリティ・通知・チャンネル') +
        '<div class="split">' +
        fields()
          .map(([k, t, list]) => {
            if (s[k] && !list.some(([v]) => v === s[k]))
              list = [...list, [s[k], '現在の設定（' + s[k] + '）']]
            return field(t, select(k, list, s[k]))
          })
          .join('') +
        '</div>',
    ) +
    card(
      title('システムメッセージ') +
        '<div class="perms">' +
        notices.map((t, i) => check('notice' + i, t, !(s.system_channel_flags & (1 << i)))).join('') +
        '</div>',
    ) +
    card(
      title('サーバー機能') +
        '<p>コミュニティの有効化にはルール・更新情報チャンネル、認証やフィルターなど Discord の条件を満たす必要があります。</p>' +
        Object.entries(features)
          .map(([k, t]) => check(k, t, s.features.includes(k)))
          .join(''),
    ) +
    `<div class="actions">${btn('saveSettings', '変更を保存', Save, 'primary')}</div>`
  )
}
function dataURL(f) {
  if (f.size > 10 * 1024 * 1024) throw Error('画像は 10 MB 以下にしてください。')
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = () => reject(Error('画像を開けません。'))
    r.readAsDataURL(f)
  })
}
async function changedSettings() {
  const s = settings
  const body = {}
  const change = (k, v) => {
    if ((s[k] ?? null) !== v) body[k] = v
  }
  change('name', value('name').trim())
  if (value('name').trim().length < 2) throw Error('サーバー名は 2 文字以上で入力してください。')
  change('description', value('desc').trim() || null)
  if (!!s.premium_progress_bar_enabled !== on('boost')) body.premium_progress_bar_enabled = on('boost')
  for (const [k, , , numeric] of fields()) change(k, numeric ? Number(value(k)) : value(k) || null)
  for (const k in images) {
    const f = $('#' + k).files[0]
    if (on(k + 'Remove')) body[k] = null
    else if (f) body[k] = await dataURL(f)
  }
  let flags = s.system_channel_flags || 0
  notices.forEach((_, i) => {
    flags = on('notice' + i) ? flags & ~(1 << i) : flags | (1 << i)
  })
  change('system_channel_flags', flags)
  for (const k in features)
    if (on(k) !== s.features.includes(k)) {
      body.features ??= {}
      body.features[k] = on(k)
    }
  return body
}
async function widget() {
  const w = await call('widget')
  dialog(
    'サーバーウィジェット',
    check('enabled', 'ウィジェットを公開', w.enabled) +
      field(
        '招待用チャンネル',
        select(
          'widgetChannel',
          [['', 'なし'], ...pairs(g.channels.filter((c) => c.voice || c.type === 0))],
          w.channel_id,
        ),
      ) +
      '<p>有効にすると、サーバーやオンラインメンバーに関する一部の情報が外部から見えるようになります。</p>',
    saveBtn('saveWidget'),
  )
}
async function update(op, p, success = '変更を保存しました。') {
  await call(op, p)
  if (modal.open) close()
  notify(success)
  await go()
}
async function refresh() {
  user.guilds = await call('list')
  if (!user.guilds.some((x) => x.id === server)) return switchTo(user.guilds[0]?.id)
  await go()
}
function validate() {
  const area = modal.open ? modal : root
  const invalid = area.querySelector(':invalid')
  if (invalid) {
    invalid.reportValidity()
    return false
  }
  return true
}
let threadSource,
  threadActive = true,
  threadPages = [],
  threadNext
async function threadList(id, active = true, pages = []) {
  const choices = g.channels.filter((c) => [0, 5, 15, 16].includes(c.type))
  const source =
    choices.find((c) => c.id === id) || choices.find((c) => c.id === findCh(id)?.parent) || choices[0]
  if (!source) throw Error('スレッドを利用できるチャンネルがありません。')
  let error
  const data = await call('threads', { channel: source.id, active, before: pages.at(-1) }).catch((e) => {
    error = e.message
    return { items: [] }
  })
  threadSource = source.id
  threadActive = active
  threadPages = pages
  threadNext = data.next
  dialog(
    'スレッド・フォーラム',
    field(
      '親チャンネル',
      select(
        'threadSource',
        choices.map((c) => [c.id, ([15, 16].includes(c.type) ? 'フォーラム　' : '# ') + c.name]),
        threadSource,
      ),
    ) +
      '<div class="flex">' +
      btn('threadLive', '進行中', MessageCircle, active ? 'primary' : '') +
      btn('threadOld', '公開アーカイブ', History, active ? '' : 'primary') +
      '</div>' +
      (!active ? '<small>アーカイブ済みの公開スレッドは閲覧専用です。</small>' : '') +
      '<div class="list">' +
      (data.items
        .map((t) =>
          row(
            info(
              t.name,
              [t.time ? date(t.time) : '', t.count != null ? t.count + ' 件' : '']
                .filter(Boolean)
                .join(' ・ '),
            ),
            btn('openHistory', '履歴', History, 'soft', t.id),
          ),
        )
        .join('') || blank(esc(error || '該当するスレッドはありません。'))) +
      '</div>',
    active
      ? ''
      : btn('threadPrev', '前へ', null, '', '', !pages.length) +
          btn('threadNext', '次へ', null, '', '', !threadNext),
    true,
  )
}
function updateBox(status) {
  const version = esc(status.version)
  const descriptions = {
    disabled: demo ? 'デモでは実際の更新は行いません。' : '自動更新は Windows インストール版で利用できます。',
    idle: 'GitHub Releases の正式版を確認します。',
    checking: '更新を確認しています…',
    current: '現在のバージョンをお使いいただけます。新しい正式版はありません。',
    available: 'v' + version + ' が利用できます。',
    downloading: 'v' + version + ' をダウンロード中 ・ ' + (status.percent || 0) + '%',
    ready:
      'v' +
      version +
      ' の準備ができました。' +
      (status.auto ? 'アプリ終了時に適用します。' : '「更新して再起動」で適用できます。'),
    installing: '再起動の準備をしています…',
    invalid: '更新情報が正しくないため、ダウンロードを中止しました。',
    error: '更新できません。通信環境と配布状況を確認して再試行してください。',
    missing: '最新版の更新ファイルがまだ配布されていません。',
  }
  const { phase } = status
  return (
    '<small>' +
    descriptions[phase] +
    '</small>' +
    (phase === 'ready'
      ? btn('updateApp', '更新して再起動', RefreshCw, 'soft', 'install')
      : phase === 'available'
        ? btn('updateApp', 'ダウンロード', ArrowRight, 'soft', 'download')
        : ['checking', 'downloading', 'installing', 'disabled'].includes(phase)
          ? ''
          : btn('updateApp', '更新を確認', RefreshCw, 'soft', 'check'))
  )
}
async function action(a, id) {
  if (a.startsWith('guard')) return management.action(a, id)
  if (a === 'desktop') {
    const prefs = demo ? demoDesktop || { canStart: true, canConnect: true } : await local('desktop')
    const status = demo ? { phase: 'disabled' } : await local('updateStatus')
    dialog(
      'アプリ設定 ・ Orbit ' + config.version,
      (demo ? '<p class="note">デモでは Windows の設定は変更しません。</p>' : '') +
        check('tray', '閉じるボタンでタスクトレイに常駐する', prefs.tray) +
        '<small>閉じるとマイクと受信は停止します。投稿予約・自動管理・音楽・読み上げは継続します。終了するにはトレイの Orbit を右クリックしてください。</small>' +
        check('startup', 'Windows へのログイン時に Orbit を起動', prefs.startup) +
        (!prefs.canStart ? '<small>インストール版で利用できます。</small>' : '') +
        check('reconnect', '起動時に保存済みの Bot に自動接続', prefs.reconnect && prefs.canConnect) +
        (!prefs.canConnect
          ? '<small>接続画面で「この PC に暗号化して保存」を有効にして接続してください。</small>'
          : '') +
        check('notifications', 'Bot の通信が切れたら Windows に通知する', prefs.notifications) +
        check('shortcuts', 'グローバルショートカットを有効にする', prefs.shortcuts) +
        '<small>Ctrl + Alt + O で Orbit を表示、M で全マイクをミュート、S で全 Bot のマイク・受信・再生・自動読み上げを停止します。</small>' +
        check('updates', '最新版を自動でダウンロードして終了時に適用する', prefs.updates) +
        '<small>起動時と 6 時間ごとに GitHub を確認します。トレイ常駐時は終了するまで更新しません。</small>' +
        '<div id="updateStatus" class="between" aria-live="polite">' +
        updateBox(status) +
        '</div>',
      btn('saveDesktop', '設定を保存', Save, 'primary'),
    )
    $('#startup').disabled = !prefs.canStart
    $('#reconnect').disabled = !prefs.canConnect
    $('#updates').disabled = status.phase === 'disabled'
    return
  }
  if (a === 'updateApp' && !demo) {
    if (id === 'install' && !confirm('すべての Bot を切断し、更新して Orbit を再起動しますか？')) return
    const status = await local('updateApp', { action: id })
    if ($('#updateStatus')) $('#updateStatus').innerHTML = updateBox(status)
    return
  }
  if (a === 'saveDesktop') {
    const data = {
      tray: on('tray'),
      startup: on('startup'),
      reconnect: on('reconnect'),
      notifications: on('notifications'),
      shortcuts: on('shortcuts'),
      updates: on('updates'),
    }
    if (demo) demoDesktop = { ...data, canStart: true, canConnect: true }
    else config.desktop = await local('saveDesktop', data)
    close()
    return notify('アプリ設定を保存しました。')
  }
  if (a.startsWith('flow')) return flows.action(a, id)
  if (a.startsWith('out')) return outbox.action(a, id)
  if (a.startsWith('studio')) {
    await studio.action(a, id)
    if (a === 'studioSaveDevices' && g?.room) drawMicLabel(g.room.mic)
    return
  }
  if (a === 'bouyomiHelp') {
    return dialog(
      '棒読みちゃん連携',
      `<p>手入力、チャットの自動読み上げ、履歴からの読み上げに使えます。声質は棒読みちゃん側で選びます。</p>
       <ol><li>${btn('bouyomiSite', '公式配布ページ', ExternalLink, 'link')} から β21 を展開します。Windows の .NET Framework 3.5 が必要です。</li>
       <li>棒読みちゃんを終了し、「プラグインを追加」で <b>BouyomiChan.exe</b> を選びます。同じフォルダーに Plugin_Orbit.dll を作成します。</li>
       <li>棒読みちゃんを起動し、「その他」タブで <b>Orbit</b> を有効にします。</li>
       <li>「接続確認」を押し、テキスト読み上げの声で「棒読みちゃん」を選んで試聴します。</li></ol>
       <small>選択中は読み上げる文章をこの PC の棒読みちゃんに渡します。音声の受け渡しに一時 WAV ファイルを使います。</small>
       <div id="bouyomiStatus" role="status"></div>`,
      btn('bouyomiInstall', 'プラグインを追加', Plus) + btn('bouyomiCheck', '接続確認', Check, 'primary'),
    )
  }
  if (a === 'bouyomiSite') return local(a)
  if (a === 'bouyomiInstall' || a === 'bouyomiCheck') {
    const status = $('#bouyomiStatus')
    status.textContent = '処理中…'
    try {
      const success = await local(a)
      status.textContent = !success
        ? '選択をキャンセルしました。'
        : a === 'bouyomiInstall'
          ? '追加しました。棒読みちゃんを起動して Orbit を有効にしてください。'
          : '接続できました。声の一覧から「棒読みちゃん」を選べます。'
    } catch (e) {
      status.textContent = e.message
    }
    return
  }
  if (a === 'vcOpen') return call('openPost', { channel: g.vc, message: id })
  if (a === 'contentHelp') {
    return dialog(
      '投稿本文の設定',
      `<p>Orbit に接続中の <b>${esc(user.name)}</b> の設定を確認してください。</p>
      <div class="note">履歴の本文取得　${canReadHistory(user) ? '有効' : '未確認または無効'}<br>新着の本文受信　${user.content ? '有効' : 'オフ'}</div>
      <ol><li>下の「Bot 設定を開く」で Developer Portal を開きます。</li>
      <li>Privileged Gateway Intents の <b>Message Content Intent</b> をオンにして保存します。</li>
      <li>ここに戻って「再確認して更新」を押すと、表示中の履歴を取得し直します。</li></ol>
      <p>VC の新着表示や自動読み上げには、Orbit の接続画面でも「追加のアクセス設定」→「投稿の表示・自動読み上げ」にチェックを入れて再接続してください。</p>`,
      btn('botPortal', 'Bot 設定を開く', ExternalLink) +
        btn('recheckContent', '再確認して更新', RefreshCw, 'primary'),
    )
  }
  if (a === 'botPortal') return call('botPortal')
  if (a === 'recheckContent') {
    user.historyContent = await call('contentAccess')
    if (!user.historyContent) {
      notify('Message Content Intent が無効です。接続中の Bot の設定を保存してから再確認してください。', true)
      return
    }
    close()
    if (archive.active()) await archive.refreshAccess()
    if ($('#vcLog')) await audioAction('refreshChat')
    notify('Message Content Intent が有効です。履歴を更新しました。')
    return
  }
  if (a === 'threads') return threadList(id || dest)
  if (a === 'threadLive' || a === 'threadOld') return threadList(threadSource, a === 'threadLive')
  if (a === 'threadNext') return threadList(threadSource, false, [...threadPages, threadNext])
  if (a === 'threadPrev') return threadList(threadSource, false, threadPages.slice(0, -1))
  if (a === 'openHistory') {
    if (modal.open) close()
    dest = id
    return go('messages')
  }
  if (a === 'vcHistory') {
    const panel = $('#vcArchive')
    panel.innerHTML = archive.template(g.vc, true)
    panel.hidden = false
    $('#vcLog').closest('.card').hidden = true
    panel.scrollIntoView({ block: 'start' })
    return archive.load()
  }
  if (a === 'histExit') {
    archive.reset()
    $('#vcArchive').innerHTML = ''
    $('#vcArchive').hidden = true
    $('#vcLog').closest('.card').hidden = false
    $('.scroll').scrollTop = 0
    return
  }
  if (archive.active() && archive.handles(a)) return archive.execute(a, id)
  if (
    [
      'mic',
      'monitor',
      'auto',
      'preview',
      'speak',
      'vcSend',
      'refreshChat',
      'moveRoom',
      'stop',
      'skip',
      'play',
      'stopTrack',
      'stopMusic',
    ].includes(a)
  )
    return audioAction(a, id)
  if (a === 'size') {
    localStorage.size = document.documentElement.classList.toggle('big') ? 'big' : 'normal'
    return
  }
  if (a === 'theme') {
    localStorage.theme = document.documentElement.classList.toggle('light') ? 'light' : 'dark'
    $('.appearance').outerHTML = appearance()
    return
  }
  if (a.startsWith('save') && a !== 'saved' && !validate()) return
  const ch = findCh(id)
  switch (a) {
    case 'presence':
      return dialog(
        'Bot のステータス',
        field(
          '状態',
          select(
            'presence',
            [
              ['online', 'オンライン'],
              ['idle', '退席中'],
              ['dnd', '取り込み中'],
              ['invisible', 'オンライン状態を隠す'],
            ],
            presence.status,
          ),
        ) +
          field(
            'アクティビティ',
            select(
              'activity',
              [
                [0, 'プレイ中'],
                [2, '再生中'],
                [3, '視聴中'],
                [5, '競争中'],
              ],
              presence.type,
            ),
          ) +
          field('表示する内容（空欄で解除）', input('activityName', presence.name, 'maxlength="128"')) +
          '<small>再接続まで、参加しているすべてのサーバーに適用されます。</small>',
        saveBtn('savePresence'),
      )
    case 'savePresence': {
      const p = { status: value('presence'), type: +value('activity'), name: value('activityName').trim() }
      await call('presence', p)
      presence = p
      close()
      notify('ステータスを変更しました。')
      return
    }
    case 'rule':
      return ruleEditor(id)
    case 'saveRule': {
      const data = { rule: id, name: value('name').trim(), enabled: on('enabled') }
      if (!data.name) throw Error('ルール名を入力してください。')
      if ($('#keywords')) {
        const keys = [
          ...new Set(
            value('keywords')
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean),
          ),
        ]
        const old = rules.find((x) => x.id === id)?.trigger_metadata.keyword_filter || []
        if (!id || keys.join('\n') !== old.join('\n')) {
          if (!keys.length) throw Error('キーワードを入力してください。')
          data.keywords = keys
        }
      }
      if (ask('自動管理ルール「' + data.name + '」を保存しますか？')) return update('rule', data)
      return
    }
    case 'dropRule':
      if (ask('「' + rules.find((x) => x.id === id).name + '」を削除しますか？'))
        return update(a, { rule: id }, 'ルールを削除しました。')
      return
    case 'newInvite':
      return dialog(
        '招待リンクを作成',
        field(
          '招待先',
          select('inviteChannel', pairs(g.channels.filter((c) => [0, 2, 5, 13].includes(c.type)))),
        ) +
          field(
            '有効期限',
            select(
              'age',
              [
                [1800, '30 分'],
                [3600, '1 時間'],
                [86400, '1 日'],
                [604800, '7 日間'],
                [0, '無期限'],
              ],
              86400,
            ),
          ) +
          field('使用回数の上限（0 で無制限）', num('uses', 1, 0, 100)) +
          check('temporary', '一時的なメンバーとして招待する'),
        btn('createInvite', '作成', Plus, 'primary'),
      )
    case 'createInvite': {
      if (!validate()) return
      const code = await call(a, {
        channel: value('inviteChannel'),
        age: +value('age'),
        limit: +value('uses'),
        temporary: on('temporary'),
      })
      close()
      await render()
      return action('showInvite', code)
    }
    case 'showInvite':
      dialog(
        '招待リンク',
        input('url', demo ? 'デモ用サンプル　' + id : 'https://discord.gg/' + id, 'readonly') +
          '<p>Ctrl + C でコピーできます。共有先に注意してください。</p>',
        btn('close', '閉じる'),
      )
      $('#url').select()
      return
    case 'dropInvite':
      if (ask('招待「' + id + '」を無効にしますか？'))
        return update(a, { code: id }, '招待を無効にしました。')
      return
    case 'close':
      return close()
    case 'help':
      return help()
    case 'portal':
      return call('portal')
    case 'invite':
      if (
        confirm(
          '管理者権限をリクエストする招待ページをブラウザーで開きます。権限を確認してから招待してください。',
        )
      )
        return call('invite')
      return
    case 'reveal': {
      const el = $('#token')
      el.type = el.type === 'text' ? 'password' : 'text'
      $('[data-do="reveal"]').innerHTML = icon(el.type === 'text' ? EyeOff : Eye)
      return
    }
    case 'saved':
    case 'connectSaved':
    case 'connect':
    case 'demo':
      return connect(a)
    case 'forget':
    case 'botForget': {
      if (!confirm('選択した Bot の接続情報をこの PC から削除しますか？ 現在の接続は維持します。')) return
      const profiles = await local('forget', { id: id || value('profilePick') })
      if (user) {
        user.profiles = profiles
        return accountDialog()
      }
      config = await local('init')
      return login()
    }
    case 'accounts':
      if (!demo) user.profiles = await local('accounts')
      return accountDialog()
    case 'botAdd': {
      const next = await local('connect', {
        token: value('addToken'),
        save: on('addSave'),
        members: on('addMembers'),
        content: on('addContent'),
      })
      $('#addToken').value = ''
      return useAccount(next)
    }
    case 'botActivate': {
      if (demo) return useAccount(demos.get(id).who)
      const profile = profileList().find((t) => t.id === id)
      const next = await local(profile?.connected ? 'activate' : 'connect', { id, saved: true })
      return useAccount(next)
    }
    case 'botDisconnect':
    case 'logoutAll':
    case 'logout': {
      if (demo) return useAccount(null)
      const target = id || user.id
      const all = a === 'logoutAll'
      const name = profileList().find((p) => p.id === target)?.name || user.name
      if (!confirm((all ? 'すべての Bot' : '「' + name + '」') + ' を切断し、参加中の VC から退出しますか？'))
        return
      const result = await local(all ? 'logoutAll' : 'logout', { id: target })
      if (result && target !== user.id) {
        user.profiles = result.profiles
        if ($('#botPick')) $('.botStrip').outerHTML = botStrip()
        presences.delete(target)
        return accountDialog()
      }
      const prior = user.id
      await useAccount(result || null)
      presences.delete(prior)
      return
    }
    case 'tab':
      return go(id)
    case 'refresh':
      return refresh()
    case 'send': {
      const submitted = value('body'),
        content = submitted.trim(),
        f = $('#file').files[0]
      if (!content && !f) throw Error('本文またはファイルを指定してください。')
      if (f?.size === 0) throw Error('0 バイトのファイルは添付できません。')
      if (f?.size > 10 * 1024 * 1024) throw Error('添付は 10 MB 以下にしてください。')
      const p = { channel: dest, content }
      if (f) p.file = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }
      await call('send', p)
      outbox.clearSent(p.channel, submitted)
      if (f && $('#file')?.files[0] === f && dest === p.channel) {
        $('#file').value = ''
        $('#filename').textContent = '添付'
      }
      notify('# ' + (findCh(p.channel)?.name || p.channel) + ' に送信しました。')
      return
    }
    case 'leave':
    case 'join':
      if (modal.open) close()
      quiet(true)
      await call(a, { channel: id })
      await go(a === 'join' ? 'voice' : tab)
      notify(a === 'join' ? 'ボイスに接続しました。' : 'ボイスから退出しました。')
      return
    case 'newChannel':
    case 'editChannel':
      return channelEditor(id)
    case 'saveChannel':
      return update('channel', channelData(id))
    case 'deleteChannel':
      if (ask('「' + ch.name + '」を削除しますか？ この操作は元に戻せません。'))
        return update(a, { channel: id }, 'チャンネルを削除しました。')
      return
    case 'access':
      return access(id)
    case 'saveAccess':
    case 'resetAccess': {
      const data = accessData(id, a === 'resetAccess')
      if (
        ask(
          '「' +
            ch.name +
            '」で「' +
            (roleOf(data.target)?.name || data.target) +
            '」の個別権限を' +
            (data.remove ? '削除' : '変更') +
            'しますか？',
        )
      )
        return update('overwrite', data)
      return
    }
    case 'editRole':
      return roleEditor(id)
    case 'saveRole': {
      const p = roleData(id)
      if (
        (id === g.id || has(p.data.permissions, 8)) &&
        !ask(
          (id === g.id ? '全員に適用されるロールです。' : '') +
            (has(p.data.permissions, 8) ? '管理者権限が含まれます。' : '') +
            '保存しますか？',
        )
      )
        return
      return update('role', p)
    }
    case 'deleteRole':
      if (ask('ロール「' + roleOf(id).name + '」を全メンバーから削除しますか？'))
        return update(a, { role: id }, 'ロールを削除しました。')
      return
    case 'search':
      query = value('query').trim()
      return render()
    case 'manage':
      return manage(id)
    case 'member': {
      const person = members.find((x) => x.id === $('#person').dataset.id)
      const op = {
        addRole: 'ロール付与',
        removeRole: 'ロール解除',
        nick: 'ニックネーム変更',
        move: 'ボイスの移動・切断',
        mute: 'マイク状態の変更',
        deaf: 'スピーカー状態の変更',
        timeout: 'タイムアウト設定の変更',
        kick: 'キック',
        ban: 'BAN',
      }[id]
      const data = {
        action: id,
        member: person.id,
        role: value('memberRole'),
        reason: value('reason'),
        channel: value('move'),
        value: {
          nick: value('nick').trim(),
          timeout: +value('duration'),
          mute: !person.mute,
          deaf: !person.deaf,
        }[id],
      }
      const r = roleOf(data.role)
      const detail = id.endsWith('Role')
        ? '「' + r.name + '」' + (has(r.permissions, 8) ? '（管理者）' : '')
        : ''
      if (ask(person.name + ' に対して ' + op + detail + ' を実行しますか？'))
        return update('member', data, '操作を実行しました。')
      return
    }
    case 'bans':
      return banList()
    case 'unban':
      if (ask(bans.find((x) => x.id === id).name + ' の BAN を解除しますか？')) {
        await call('unban', { member: id })
        await banList()
      }
      return
    case 'saveSettings': {
      const data = await changedSettings()
      if (!Object.keys(data).length) return notify('変更はありません。')
      if (ask('サーバー設定の変更を保存しますか？')) return update('saveSettings', { data })
      return
    }
    case 'widget':
      return widget()
    case 'saveWidget':
      return update('saveWidget', { enabled: on('enabled'), channel_id: value('widgetChannel') || null })
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-do]')
  if (b?.dataset.do === 'muteNow') return muteNow()
  if (b && !b.disabled) run(() => action(b.dataset.do, b.dataset.id))
})
document.addEventListener('input', (e) => {
  const el = e.target
  if (el.closest('#outbox')) return outbox.preview()
  if (el.id === 'body') outbox.remember(dest, el.value)
  if (el.id === 'histBody') outbox.remember(archive.channel(), el.value)
  if (el.id === 'say') $('#length').textContent = el.value.length + ' / 300'
  if (el.id === 'listenVol') {
    listenVol = +el.value
    devices.setVolume(listenVol / 100)
    $('#listenPct').textContent = listenVol + '%'
  }
  if (el.id === 'sendVol') $('#sendPct').textContent = el.value + '%'
  if (el.dataset.track) el.nextElementSibling.textContent = el.value + '%'
  if (el.id === 'filter') {
    let found = false
    for (const row of document.querySelectorAll('#view .list .row')) {
      row.hidden = !row.firstElementChild.textContent.toLowerCase().includes(el.value.trim().toLowerCase())
      if (!row.hidden) found = true
    }
    $('#emptyFilter').hidden = found
  }
  if (e.target.id === 'body') $('#count').textContent = e.target.value.length.toLocaleString() + ' / 2,000'
})
document.addEventListener('change', (e) => {
  const el = e.target
  if (el.dataset.track)
    return run(() => voiceCall('trackVolume', { id: el.dataset.track, value: +el.value / 100 }))
  switch (el.id) {
    case 'statPeriod':
    case 'statMetric':
      return statistics.change(el)
    case 'profilePick': {
      const profile = config.profiles.find((p) => p.id === el.value)
      $('#mi').checked = !!profile?.members
      $('#ci').checked = !!profile?.content
      break
    }
    case 'botPick': {
      const id = el.value
      el.value = user.id
      return run(() => action('botActivate', id))
    }
    case 'threadSource':
      return run(() => threadList(el.value, threadActive))
    case 'historyChannel':
      return archive.switchChannel(el, run, busy)
    case 'histFile':
      return archive.showFile()
    case 'synthName':
    case 'rate':
      preferred = value('synthName')
      localStorage.orbitVoice = preferred
      speed = +value('rate')
      if (g?.room?.auto) run(() => voiceCall('auto', { ...speechSettings(), channel: g.room.auto.source }))
      break
    case 'sendVol':
      run(() => voiceCall('volume', { value: +el.value / 100 }))
      break
    case 'server': {
      const next = el.value
      el.value = server || ''
      return run(() => switchTo(next))
    }
    case 'dest':
      if (busy || ($('#file').files.length && !confirm('添付を解除してチャンネルを変更しますか？'))) {
        el.value = dest
        break
      }
      dest = el.value
      $('#body').value = outbox.draft(dest)
      $('#file').value = ''
      $('#filename').textContent = '添付'
      $('#count').textContent = outbox.draft(dest).length.toLocaleString() + ' / 2,000'
      $('#quickTools').innerHTML = outbox.tools(dest)
      break
    case 'type':
      channelFields()
      break
    case 'file':
      $('#filename').textContent = el.files[0]?.name || '添付'
      break
  }
})
window.addEventListener('blur', releasePTT)
document.addEventListener('keyup', (e) => {
  if (pressed && e.code === pressed) releasePTT()
})
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyM') {
    e.preventDefault()
    return muteNow()
  }
  if (tab === 'voice' && g?.room && !modal.open && !e.isComposing && !e.repeat) {
    if (studio.ptt() && e.code === studio.ptt() && !busy && !pressed && !g.room.mic) {
      e.preventDefault()
      pressed = e.code
      return run(() => audioAction('mic'))
    }
    if (e.altKey && !e.ctrlKey && !e.shiftKey && /^Digit[1-8]$/.test(e.code)) {
      e.preventDefault()
      return run(() => studio.action('studioPad', e.code.slice(-1)))
    }
  }
  if (e.key !== 'Enter' || e.isComposing) return
  const a = {
    histBody: e.ctrlKey ? 'histSend' : null,
    histTerm: 'histSearch',
    projectSearch: 'guardSearch',
    jumpId: 'histById',
    jumpDate: 'histByDate',
    histAuthor: 'histApply',
    token: 'connect',
    query: 'search',
    body: e.ctrlKey ? 'send' : null,
    say: e.ctrlKey ? 'speak' : null,
    vcText: 'vcSend',
  }[e.target.id]
  if (a) {
    e.preventDefault()
    run(() => action(a))
  }
})
modal.addEventListener('cancel', (e) => {
  e.preventDefault()
  if (!busy) close()
})
window.orbit.listen((event, data) => {
  if (event === 'updateStatus' && !demo) {
    if ($('#updateStatus')) $('#updateStatus').innerHTML = updateBox(data)
    else if (data.phase === 'ready')
      notify('Orbit v' + data.version + ' の準備ができました。アプリ設定で確認できます。')
    return
  }
  if (event === 'quiet') return data === 'mic' ? muteNow() : quiet(data === 'stop')
  if (!user || demo) return
  if (event === 'accounts') {
    user.profiles = data
    if ($('#botPick')) $('.botStrip').outerHTML = botStrip()
    return
  }
  if (event === 'newPost') return archive.changed(data)
  if (event === 'sound') {
    if (tab === 'voice' && data.guild === server && g?.room?.session === data.session && g.room.listen)
      devices.receive(data)
    return
  }
  if (event === 'vcChat' && $('#vcLog') && data.guild === server && g?.room?.session === data.session) {
    if (data.edited) {
      const index = chatLog.findIndex((x) => x.id === data.id)
      if (index < 0 || (!user.content && !data.own && !postText(data))) return
      chatLog[index] = data
    } else chatLog = [data, ...chatLog.filter((x) => x.id !== data.id)].slice(0, 15)
    $('#vcLog').innerHTML = vcMessages()
  }
  if (event === 'room' && data.guild === server && g?.room) {
    if (!data.mic && g.room.mic) devices.closeMic()
    if (!data.listen && g.room.listen) devices.closeOutput()
    if (data.session === g.room.session) drawRoom(data)
    else {
      outputEpoch++
      stopEpoch++
      micEpoch++
      pressed = null
      devices.closeMic()
      devices.closeOutput()
      devices.stopPreview()
      g.room = null
      refreshVoice()
    }
  }
  if (event === 'online') {
    online = data
    if ($('#online')) $('#online').innerHTML = status()
  }
  if (event === 'error') notify(data, true)
  if (event === 'notice') notify(data)
  if (event === 'guilds') {
    user.guilds = data
    pendingGuilds = user
    syncGuilds()
  }
  if (event === 'voice' && data === server) {
    refreshVoice()
  }
})
function refreshVoice() {
  const id = server
  clearTimeout(voiceTimer)
  voiceTimer = setTimeout(() => {
    if (!user || demo || server !== id) return
    if (busy) return refreshVoice()
    run(async () => {
      const old = g?.room?.session
      g = await call('snapshot', { selected: tab === 'messages' ? dest : undefined })
      if ($('#roomBadge')) $('#roomBadge').innerHTML = roomBadge()
      if (tab === 'home' && $('#quickVoice')) $('#quickVoice').innerHTML = vcList(true)
      if (tab === 'voice') {
        if (!g.room || old !== g.room.session || !$('#studio')) await render()
        else {
          $('#speakers').innerHTML = speakers()
          drawRoom(g.room)
        }
      }
    })
  }, 350)
}
run(async () => {
  config = await call('init')
  login()
  if (config.desktop.problem) notify(config.desktop.problem, true)
  if (config.saved && config.desktop.reconnect) await connect('connectSaved')
})

let presence,
  rules = []
const triggers = { 1: 'キーワード', 3: 'スパム', 4: 'プリセット', 5: 'メンションスパム', 6: 'プロフィール' }
async function safety() {
  const block = async (fn) => {
    try {
      return await fn()
    } catch (e) {
      return card(blank(esc(e.message)))
    }
  }
  return (
    (await block(async () => {
      rules = await call('rules')
      return card(
        title('自動管理（AutoMod）', btn('rule', 'キーワードを登録', Plus, 'primary')) +
          '<div class="list">' +
          (rules
            .map((r) =>
              row(
                info(r.name, triggers[r.trigger_type] || 'ルール'),
                '<span class="tag ' +
                  (r.enabled ? 'green' : '') +
                  '">' +
                  (r.enabled ? '有効' : '無効') +
                  '</span>' +
                  ib('rule', '編集', Pencil, r.id) +
                  ib('dropRule', '削除', Trash2, r.id, 'red'),
              ),
            )
            .join('') || blank('ルールはまだありません。')) +
          '</div>',
      )
    })) +
    (await block(async () => {
      const invites = await call('invites')
      return card(
        title('招待リンク', btn('newInvite', '招待を作成', UserPlus)) +
          '<div class="list">' +
          (invites
            .map((i) =>
              row(
                info(
                  i.name + ' ・ ' + i.code,
                  [
                    i.creator,
                    i.uses + ' / ' + (i.max || '∞') + ' 回',
                    i.expires ? date(i.expires) + ' まで' : '期限なし',
                  ].join('　'),
                ),
                btn('showInvite', '表示', Eye, '', i.code) +
                  ib('dropInvite', '無効にする', Trash2, i.code, 'red'),
              ),
            )
            .join('') || blank('招待リンクはありません。')) +
          '</div>',
      )
    }))
  )
}
function ruleEditor(id) {
  const r = rules.find((r) => r.id === id) || { enabled: true, trigger_type: 1, trigger_metadata: {} }
  dialog(
    id ? '自動管理ルールを編集' : 'キーワードの投稿をブロック',
    field('ルール名', input('name', r.name, 'required maxlength="100"')) +
      (r.trigger_type === 1
        ? field(
            'キーワード（1 行ずつ、各 60 文字まで）',
            `<textarea id="keywords" rows="7">${esc((r.trigger_metadata.keyword_filter || []).join('\n'))}</textarea>`,
          )
        : '') +
      check('enabled', 'このルールを有効にする', r.enabled) +
      (id
        ? '<p>既存のアクションや除外設定は維持されます。</p>'
        : '<p>一致した投稿を Discord が自動でブロックします。部分一致には前後に * を付けます。</p>'),
    saveBtn('saveRule', id),
  )
}
