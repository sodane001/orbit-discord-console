import { validateVoiceSettings, shuffle } from '../app/voice-options.cjs'
import { normalizePost, saveTemplate, scheduleItem, nextDate } from '../app/posts.cjs'
import { autoSettings, warningEntry } from '../app/automation-rules.cjs'
import { demoManagement } from './demo-management'
export function makeDemo(perm, botId = 'bot', botName = 'Orbit Bot') {
  let voiceOptions = validateVoiceSettings({})
  const library = { templates: [], favorites: [], drafts: {} }
  let schedules = []
  const flows = { options: autoSettings({}), panels: [], tickets: [], temporary: [] }
  const warnings = new Map()
  const who = {
    id: botId,
    name: botName,
    guilds: [{ id: 'demo', name: '星空ラウンジ' }],
    perm,
    locales: ['ja', 'en-US', 'ko'],
    members: true,
    content: true,
  }
  const g = {
    ...who.guilds[0],
    admin: true,
    highest: botName,
    botPosition: 4,
    count: 128,
    vc: null,
    playing: false,
  }
  let seq = 100
  const uid = () => String(++seq)
  g.channels = [
    'お知らせ',
    '雑談',
    '写真・動画',
    'ゲーム募集',
    '質問・相談',
    '休憩室',
    '作業通話',
    'ゲーム部屋',
  ].map((name, i) => ({
    name,
    id: String(i),
    type: i < 5 ? 0 : 2,
    text: true,
    voice: i >= 5,
    position: i,
    overwrites: [],
    bitrate: 64000,
    occupants:
      i === 5
        ? [
            { name: 'Aoi', id: 'u1' },
            { name: 'Rei', id: 'u2' },
          ]
        : [],
  }))
  const forum = { id: 'forum', name: 'イベント相談', type: 15, overwrites: [], occupants: [] }
  const archived = {
    id: 'thread2',
    name: '前回の交流会',
    parent: 'forum',
    type: 11,
    text: true,
    archived: true,
    occupants: [],
    overwrites: [],
  }
  g.channels.push(forum, { ...archived, id: 'thread1', name: '次回の交流会', archived: false })
  g.roles = [botName, 'モデレーター', 'メンバー', 'ゲスト', '@everyone'].map((name, i) => ({
    name,
    id: i === 4 ? g.id : 'r' + i,
    position: 4 - i,
    editable: i > 0,
    managed: i === 0,
    color: ['#9880ff', '#45dabb', '#62b5ff', '#ff9980', '#000000'][i],
    permissions: ['8', '8198', '3072', '1024', '1024'][i],
  }))
  let members = ['Aoi', 'Rei', 'Koharu', 'Sora', 'Mika'].map((name, i) => ({
    name,
    tag: name.toLowerCase(),
    id: 'u' + (i + 1),
    roles: ['r' + (i === 0 ? 1 : 2)],
    voice: i < 2 ? '5' : null,
    manageable: true,
    kickable: true,
    bannable: true,
    moderatable: true,
  }))
  const samples = [
    '今週の交流会は土曜日の 21 時からです。休憩室に集合してください！',
    '参加します！ ボイスだけでも大丈夫ですか？',
    'もちろんです。聞き専でも歓迎です。',
    '当日のタイムテーブルを共有します。変更があれば教えてください。',
    '準備ありがとうございます！',
    '次回のゲーム会の候補を募集します。おすすめを教えてください。',
  ]
  let messages = [...g.channels.filter((c) => c.text), archived].flatMap((c) =>
    Array.from({ length: 128 }, (_, i) => {
      const author = members[i % members.length]
      const content = c.voice
        ? [
            'マイクの音量、大丈夫ですか？',
            'こちらはよく聞こえています！',
            '画面共有を始めます。',
            '今日の作業メモを置いておきます。',
            'お疲れさまでした！',
            'また夜に集まりましょう。',
          ][i % 6]
        : samples[i % 6]
      return {
        id: uid(),
        author: author.id,
        tag: author.tag,
        name: author.name,
        channel: c.id,
        own: false,
        content: i === 127 ? '最初の投稿です。' + c.name + 'へようこそ！' : content,
        time: Date.now() - (5 + i * 13 + Math.floor(i / 6) * 1380) * 60000,
        files: i % 6 === 3 ? [{ name: c.voice ? '作業メモ.txt' : '交流会の予定.pdf', size: 18302 }] : [],
        pinned: i % 9 === 0,
        edited: i % 11 === 3,
        reactions: i % 4 === 0 ? [{ name: '👍', count: 3, me: false }] : [],
      }
    }),
  )
  let bans = [],
    audit = [{ name: 'Aoi', action: 'ChannelCreate', target: '休憩室', time: Date.now() - 5000000 }]
  const settings = {
    name: g.name,
    description: '雑談やゲームを楽しむサーバーです。',
    features: [],
    preferred_locale: 'ja',
    afk_timeout: 300,
    verification_level: 1,
    default_message_notifications: 1,
    explicit_content_filter: 1,
    system_channel_flags: 0,
  }
  let widget = { enabled: false, channel_id: null }
  let invites = [],
    rules = []
  function execute(op, p) {
    const ch = g.channels.find((c) => c.id === p.channel)
    const msg = messages.find((m) => m.id === p.message)
    const m = members.find((m) => m.id === p.member)
    switch (op) {
      case 'statistics':
        return {
          memberEvents: true,
          days: Array.from({ length: 30 }, (_, i) => {
            const d = new Date()
            d.setDate(d.getDate() - 29 + i)
            const date = [
              d.getFullYear(),
              String(d.getMonth() + 1).padStart(2, '0'),
              String(d.getDate()).padStart(2, '0'),
            ].join('-')
            const n = botId === 'bot' ? i : i + 4
            return {
              date,
              members: g.count - Math.floor((29 - i) * 0.76),
              messages: 48 + ((n * 11) % 23) * 4 + (n % 7 === 3 ? 72 : 0),
              peak: 3 + ((n * 3) % 13),
              visits: 12 + ((n * 4) % 21),
              joins: (n * 7) % 5,
              leaves: (n * 2) % 3,
            }
          }),
        }
      case 'workflows':
        return flows
      case 'saveWorkflows':
        return (flows.options = autoSettings(p.settings))
      case 'createPanel': {
        execute('send', { channel: p.channel, content: p.content })
        flows.panels.unshift({ ...p, id: uid(), message: messages[0].id })
        const names = p.roles?.map((id) => g.roles.find((r) => r.id === id)?.name)
        messages[0].embeds =
          p.kind === 'role'
            ? p.menu
              ? ['選択メニュー　' + names.join('、')]
              : names.map((name) => '［' + name + '］')
            : ['［問い合わせを開く］']
        break
      }
      case 'tryPanel': {
        const panel = flows.panels.find((t) => t.id === p.id)
        const person = members.find((m) => m.id === 'u2')
        if (!person) throw Error('Rei がサーバーにいません。')
        if (panel.kind === 'ticket') {
          if (flows.tickets.some((t) => t.user === person.id)) throw Error('対応中のチケットがあります。')
          const channel = uid()
          g.channels.push({
            name: 'ticket-rei',
            id: channel,
            type: 0,
            text: true,
            occupants: [],
            overwrites: [
              { id: g.id, type: 0, deny: '1024', allow: '0' },
              { id: person.id, type: 1, allow: '3072', deny: '0' },
              { id: panel.staff, type: 0, allow: '3072', deny: '0' },
            ],
          })
          execute('send', { channel, content: 'こちらに問い合わせ内容を記入してください。' })
          flows.tickets.unshift({ id: uid(), channel, user: person.id, staff: panel.staff, time: Date.now() })
        } else {
          const r = panel.menu ? p.role : panel.roles[0]
          if (!panel.roles.includes(r) || !g.roles.some((item) => item.id === r))
            throw Error('選択したロールが見つかりません。')
          if (person.roles.includes(r)) person.roles = person.roles.filter((x) => x !== r)
          else person.roles.push(r)
        }
        break
      }
      case 'disablePanel': {
        const message = messages.find((m) => m.id === flows.panels.find((t) => t.id === p.id)?.message)
        if (message) message.embeds = []
        flows.panels = flows.panels.filter((t) => t.id !== p.id)
        return true
      }
      case 'closeTicket': {
        const ticket = flows.tickets.find((t) => t.id === p.id)
        const c = g.channels.find((c) => c.id === ticket.channel)
        if (c) {
          c.name = 'closed-rei'
          const access = c.overwrites.find((o) => o.id === ticket.user)
          if (access) Object.assign(access, { allow: '1024', deny: '2048' })
        }
        flows.tickets = flows.tickets.filter((t) => t.id !== p.id)
        break
      }
      case 'warnings':
        return {
          history: warnings.get(p.member) || [],
          threshold: flows.options.threshold,
          minutes: flows.options.minutes,
        }
      case 'warn': {
        const old = warnings.get(p.member) || []
        const entry = warningEntry(old, p)
        if (flows.options.threshold && entry.total >= flows.options.threshold && !p.reset) {
          m.until = Date.now() + flows.options.minutes * 60000
          entry.timeout = 'ok'
        }
        warnings.set(p.member, [entry, ...old].slice(0, 100))
        return warnings.get(p.member)
      }
      case 'postLibrary':
        return library
      case 'draft':
        library.drafts[p.channel] = p.text
        return
      case 'favorite':
        library.favorites = library.favorites.filter((x) => x !== p.channel)
        if (p.enabled) library.favorites.unshift(p.channel)
        return library.favorites
      case 'saveTemplate':
        return (library.templates = saveTemplate(library.templates, p, p.id || uid()))
      case 'dropTemplate':
        return (library.templates = library.templates.filter((t) => t.id !== p.id))
      case 'schedule': {
        const job = scheduleItem(p, p.id || uid())
        schedules = [job, ...schedules.filter((j) => j.id !== p.id)]
        return schedules
      }
      case 'schedules':
        return schedules
      case 'dropSchedule':
        return (schedules = schedules.filter((j) => j.id !== p.id))
      case 'pauseSchedule': {
        const job = schedules.find((j) => j.id === p.id)
        job.state = job.state === 'waiting' ? 'paused' : 'waiting'
        return schedules
      }
      case 'sendPost': {
        const post = normalizePost(p.post)
        execute('send', { channel: p.channel, content: post.content })
        messages[0].embeds = [
          post.title,
          post.description,
          post.image,
          post.footer,
          post.label && '［' + post.label + '］',
        ].filter(Boolean)
        return
      }
      case 'bulkDelete': {
        const done = messages.filter((m) => m.channel === p.channel && p.ids.includes(m.id)).map((m) => m.id)
        messages = messages.filter((m) => !done.includes(m.id))
        return { done, failed: [] }
      }
      case 'list':
        return who.guilds
      case 'presence':
        return
      case 'invites':
        return invites
      case 'createInvite': {
        const code = 'demo-' + uid()
        invites.unshift({
          code,
          name: ch.name,
          uses: 0,
          max: p.limit,
          expires: p.age ? Date.now() + p.age * 1000 : 0,
          creator: who.name,
        })
        return code
      }
      case 'dropInvite':
        invites = invites.filter((i) => i.code !== p.code)
        break
      case 'rules':
        return rules
      case 'rule': {
        const rule = {
          id: p.rule || uid(),
          name: p.name,
          enabled: p.enabled,
          trigger_type: 1,
          trigger_metadata: { keyword_filter: p.keywords },
        }
        rules = [rule, ...rules.filter((r) => r.id !== rule.id)]
        break
      }
      case 'dropRule':
        rules = rules.filter((r) => r.id !== p.rule)
        break
      case 'snapshot':
        return p.selected === archived.id ? { ...g, channels: [...g.channels, archived] } : g
      case 'threads':
        return {
          items: [...g.channels, archived]
            .filter((c) => c.parent === p.channel && !!c.archived !== p.active)
            .map((c) => ({ ...c, count: 128 })),
        }
      case 'history': {
        let rows = messages.filter((x) => x.channel === p.channel)
        const q = p.query || {},
          kind = q.kind
        if (q.mode === 'search' || q.mode === 'pins') {
          rows = rows.filter((x) => {
            if (q.term && !x.content.toLowerCase().includes(q.term.toLowerCase())) return false
            if (
              (q.author && q.author !== x.author) ||
              (q.from && x.time < q.from) ||
              (q.until && x.time >= q.until)
            )
              return false
            if (q.mode === 'pins' || kind === 'pinned') return x.pinned
            if (kind === 'file') return x.files.length
            if (kind === 'bot') return x.own
            if (kind === 'user') return !x.own
            if (kind === 'link') return /https?:/.test(x.content)
            return !kind
          })
          const start = Number(q.offset || q.cursor || 0),
            step = q.mode === 'pins' ? 50 : 25
          return {
            items: rows.slice(start, start + step),
            more: start + step < rows.length,
            next: start + step,
            total: rows.length,
          }
        }
        const index = rows.findIndex((x) => x.id === q.cursor)
        let start = 0,
          end = 50
        if (q.dir === 'date') {
          start = rows.findIndex((x) => x.time < q.until)
          if (start < 0) start = rows.length
          end = start + 50
        }
        if (q.dir === 'before') {
          start = index + 1
          end = start + 50
        }
        if (q.dir === 'first' || q.dir === 'after') {
          end = q.dir === 'first' ? rows.length : index
          start = Math.max(0, end - 50)
        }
        if (q.dir === 'around') {
          if (index < 0) throw Error('該当する投稿がありません。')
          start = Math.max(0, index - 24)
          end = start + 50
        }
        return { items: rows.slice(start, end), more: end < rows.length, next: start > 0, total: null }
      }
      case 'reaction': {
        const list = (msg.reactions ??= [])
        let reaction = list.find((r) => r.name === p.emoji)
        if (!reaction) {
          reaction = { name: p.emoji, me: false, count: 0 }
          list.push(reaction)
        }
        reaction.me = !p.remove
        reaction.count += p.remove ? -1 : 1
        msg.reactions = list.filter((r) => r.count)
        break
      }
      case 'messages':
        return messages.filter((x) => x.channel === p.channel)
      case 'send':
        messages.unshift({
          id: uid(),
          name: who.name,
          author: who.id,
          bot: true,
          reply: p.reply,
          own: true,
          channel: p.channel,
          content: p.content,
          time: Date.now(),
          files: p.file ? [{ name: p.file.name, size: p.file.bytes.length }] : [],
        })
        break
      case 'deleteMessage':
        messages = messages.filter((x) => x !== msg)
        break
      case 'editMessage':
        msg.content = p.content
        msg.edited = true
        break
      case 'pin':
        msg.pinned = p.value
        break
      case 'join':
        g.vc = p.channel
        g.playing = false
        g.room = {
          session: uid(),
          auto: null,
          mic: false,
          listen: false,
          volume: 1,
          playing: false,
          current: '',
          tracks: [],
          queue: 0,
        }
        break
      case 'leave':
        g.vc = null
        g.playing = false
        g.room = null
        break
      case 'mic':
        g.room.mic = p.enabled
        return g.room
      case 'voiceSettings':
        return voiceOptions
      case 'configureVoice':
        voiceOptions = validateVoiceSettings(p.settings, true)
        return voiceOptions
      case 'monitor':
        g.room.listen = p.enabled
        return g.room
      case 'auto':
        g.room.auto = p.channel ? { ...p, source: p.channel } : null
        return g.room
      case 'volume':
        g.room.volume = p.value
        return g.room
      case 'playlist': {
        const tracks = p.shuffle ? shuffle(p.tracks) : p.tracks
        const id = uid()
        g.room.playlist = {
          id,
          names: tracks.map((t) => t.name),
          durations: tracks.map((t) => t.pcm.length / 192000),
          index: 0,
          loop: p.loop,
          shuffle: p.shuffle,
          fade: p.fade,
        }
        g.room.tracks.push({ id, name: tracks[0].name, duration: g.room.playlist.durations[0], volume: 1 })
        g.room.playing = true
        return g.room
      }
      case 'nextMusic':
      case 'fadeMusic': {
        const list = g.room.playlist
        if (!list) return g.room
        if (op === 'fadeMusic' || (++list.index === list.names.length && !list.loop))
          return execute('stopTrack', { id: list.id })
        list.index %= list.names.length
        Object.assign(
          g.room.tracks.find((t) => t.id === list.id),
          { name: list.names[list.index], duration: list.durations[list.index] },
        )
        return g.room
      }
      case 'play':
        for (const t of p.tracks)
          g.room.tracks.push({ id: uid(), name: t.name, duration: t.pcm.length / 192000, volume: 1 })
        g.room.playing = true
        return g.room
      case 'trackVolume':
        g.room.tracks.find((t) => t.id === p.id).volume = p.value
        return g.room
      case 'stopTrack':
      case 'stopMusic':
        if (op === 'stopMusic' || g.room.playlist?.id === p.id) g.room.playlist = null
        g.room.tracks = g.room.tracks.filter((t) => op === 'stopTrack' && t.id !== p.id)
        g.room.playing = !!(g.room.current || g.room.tracks.length)
        return g.room
      case 'speak':
        if (g.room.current) g.room.queue++
        else g.room.current = '指定文を読み上げ中'
        g.room.playing = true
        return g.room
      case 'skip':
        if (g.room.queue) g.room.queue--
        else g.room.current = ''
        g.room.playing = !!(g.room.current || g.room.tracks.length)
        return g.room
      case 'stop':
        Object.assign(g.room, { playing: false, current: '', queue: 0, tracks: [], playlist: null })
        return g.room
      case 'channel':
        if (ch) Object.assign(ch, p.data)
        else
          g.channels.push({
            ...p.data,
            type: p.type,
            id: uid(),
            text: [0, 2, 5, 13].includes(p.type),
            voice: [2, 13].includes(p.type),
            occupants: [],
            overwrites: [],
          })
        break
      case 'overwrite':
        ch.overwrites = ch.overwrites.filter((o) => o.id !== p.target)
        if (!p.remove) ch.overwrites.push({ ...p, id: p.target })
        break
      case 'deleteChannel':
        g.channels = g.channels.filter((x) => x !== ch)
        if (g.vc === p.channel) g.vc = null
        break
      case 'role':
        if (p.role)
          Object.assign(
            g.roles.find((r) => r.id === p.role),
            p.data,
          )
        else g.roles.splice(1, 0, { ...p.data, id: uid(), editable: true, position: 1 })
        break
      case 'deleteRole':
        g.roles = g.roles.filter((r) => r.id !== p.role)
        break
      case 'members':
        return members.filter((x) => x.name.toLowerCase().includes(p.q.toLowerCase()) || x.id === p.q)
      case 'member':
        if (p.action === 'addRole') m.roles.push(p.role)
        if (p.action === 'removeRole') m.roles = m.roles.filter((id) => id !== p.role)
        if (p.action === 'nick') {
          m.nick = p.value
          m.name = p.value || m.tag
        }
        if (p.action === 'timeout') m.until = p.value ? Date.now() + p.value * 60000 : 0
        if (p.action === 'move') m.voice = p.channel
        if (['deaf', 'mute'].includes(p.action)) m[p.action] = p.value
        if (p.action === 'ban') bans.push({ ...m, reason: p.reason })
        if (['kick', 'ban'].includes(p.action)) {
          members = members.filter((x) => x !== m)
          g.count--
        }
        for (const c of g.channels) {
          c.occupants = members.filter((x) => x.voice === c.id).map((x) => ({ name: x.name, id: x.id }))
        }
        break
      case 'bans':
        return bans
      case 'unban':
        bans = bans.filter((b) => b.id !== p.member)
        break
      case 'settings':
        return settings
      case 'saveSettings': {
        const { features, ...other } = p.data
        Object.assign(settings, other)
        if (features)
          settings.features = [...new Set([...settings.features, ...Object.keys(features)])].filter(
            (k) => features[k] ?? true,
          )
        g.name = who.guilds[0].name = settings.name
        g.icon = settings.icon
        break
      }
      case 'widget':
        return widget
      case 'saveWidget':
        widget = p
        break
      case 'audit':
        return audit
      default:
        throw Error('この操作はデモでは使用できません。')
    }
    audit.unshift({
      name: who.name,
      time: Date.now(),
      action: op,
      target: ch?.name || m?.name || p.data?.name || g.name,
    })
  }
  const manage = demoManagement(g, uid, execute, flows, settings)
  return {
    who,
    run: (op, p) => {
      const now = Date.now()
      for (const job of schedules) {
        if (job.at > now || job.state !== 'waiting') continue
        execute('sendPost', job)
        const next = nextDate(job, now)
        job.last = { state: 'sent', time: now }
        if (next) job.at = next
        else job.state = 'sent'
      }
      return manage(op, p)
    },
  }
}
