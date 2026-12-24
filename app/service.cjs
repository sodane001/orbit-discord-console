const {
  Client,
  Events,
  GatewayIntentBits: I,
  PermissionFlagsBits: P,
  Routes,
  AuditLogEvent,
  Locale,
} = require('discord.js')
const V = require('@discordjs/voice')
const { VoiceRoom } = require('./room.cjs')
const { Store } = require('./store.cjs')
const { Publisher } = require('./publisher.cjs')
const { Workflows } = require('./workflows.cjs')
const { Statistics } = require('./statistics.cjs')
const { Management, labels: journalLabels } = require('./management.cjs')
const { validateVoiceSettings, voiceMembers } = require('./voice-options.cjs')
const { readHistory, checkPermissions, post, messageParts, historyAccess, emojis } = require('./history.cjs')
const speech = require('./speech.cjs')
const reason = 'Orbit Desktop'
const settings = [
  'name',
  'description',
  'verification_level',
  'default_message_notifications',
  'explicit_content_filter',
  'afk_channel_id',
  'afk_timeout',
  'system_channel_id',
  'system_channel_flags',
  'rules_channel_id',
  'public_updates_channel_id',
  'preferred_locale',
  'premium_progress_bar_enabled',
  'safety_alerts_channel_id',
]
const images = ['icon', 'splash', 'discovery_splash', 'banner']
const features = ['COMMUNITY', 'DISCOVERABLE', 'INVITES_DISABLED', 'RAID_ALERTS_DISABLED']
const perm = Object.fromEntries(
  Object.entries(P)
    .filter(([k]) => k !== 'ManageEmojisAndStickers')
    .map(([k, v]) => [k, String(v)]),
)
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => Object.hasOwn(o, k)).map((k) => [k, o[k]]))
function check(ok, msg = '入力内容を確認してください。') {
  if (!ok) throw Error(msg)
}
function snow(id) {
  check(/^\d{15,22}$/.test(id), 'Discord ID を確認してください。')
  return id
}
function readableError(e) {
  const messages = {
    TokenInvalid: 'Bot トークンが無効です。Developer Portal で確認してください。',
    4004: 'Bot トークンが無効です。',
    401: '認証に失敗しました。トークンを確認してください。',
    4014: '追加の Intent が許可されていません。Developer Portal の Bot 設定と一致させてください。',
    50013: '権限がありません。Bot の権限とロールの順序を確認してください。',
    50001: 'アクセスできません。Bot の権限や Intent を確認してください。',
    50035: '入力値が Discord の条件を満たしていません。',
    10007: '指定したメンバーが見つかりません。',
    10008: 'このメッセージは見つかりません。',
    10003: 'チャンネルが見つかりません。',
    50007: 'このユーザーにはメッセージを送信できません。',
    40005: 'ファイルのサイズが大きすぎます。',
  }
  if (/disallowed intent/i.test(e.message)) return messages[4014]
  if (messages[e.code] || messages[e.status]) return messages[e.code] || messages[e.status]
  return /[ぁ-んァ-ン一-龥]/.test(e.message) && !e.requestBody
    ? e.message.slice(0, 220)
    : 'Discord で処理できませんでした。接続・権限・入力内容を確認してください。' +
        (e.code ? ' (' + String(e.code).slice(0, 32) + ')' : '')
}
function guildPatch(input, existing) {
  const body = pick(input, settings)
  for (const k of images) {
    if (Object.hasOwn(input, k)) {
      const v = input[k]
      check(
        v === null ||
          (typeof v === 'string' && v.length < 14000000 && /^data:image\/(png|jpeg|gif);base64,/.test(v)),
        '画像は 10 MB 以下の PNG・JPEG・GIF を選択してください。',
      )
      body[k] = v
    }
  }
  if (input.features) {
    const next = new Set(existing)
    for (const k of features)
      if (Object.hasOwn(input.features, k)) {
        if (input.features[k]) next.add(k)
        else next.delete(k)
      }
    body.features = [...next]
  }
  return body
}
function messageData(p) {
  const content = String(p.content ?? '').trim()
  check(
    content.length <= 2000 && (content || p.file),
    '本文または添付を指定してください。本文の上限は 2,000 文字です。',
  )
  const data = { content, allowedMentions: { parse: [], repliedUser: false } }
  if (p.file) {
    const f = p.file
    check(f.bytes instanceof Uint8Array, '添付ファイルを確認してください。')
    check(f.bytes.length > 0, '0 バイトのファイルは添付できません。')
    check(f.bytes.length <= 10 * 1024 * 1024, '添付は 10 MB 以下にしてください。')
    check(typeof f.name === 'string' && f.name.trim(), '添付ファイル名を確認してください。')
    data.files = [{ attachment: Buffer.from(f.bytes), name: f.name.replace(/[\\/]/g, '_') }]
  }
  return data
}
function member(m) {
  return {
    id: m.id,
    name: m.displayName,
    tag: m.user.username,
    avatar: m.displayAvatarURL({ size: 64 }),
    roles: [...m.roles.cache.keys()],
    nick: m.nickname,
    voice: m.voice.channelId,
    mute: m.voice.serverMute,
    deaf: m.voice.serverDeaf,
    manageable: m.manageable,
    kickable: m.kickable,
    bannable: m.bannable,
    moderatable: m.moderatable,
    until: m.communicationDisabledUntilTimestamp,
    pending: !!m.pending,
    bot: m.user.bot,
  }
}
function channel(c) {
  return {
    id: c.id,
    type: c.type,
    name: c.name,
    parent: c.parentId,
    position: c.position,
    rawPosition: c.rawPosition,
    defaultAutoArchiveDuration: c.defaultAutoArchiveDuration,
    defaultThreadRateLimitPerUser: c.defaultThreadRateLimitPerUser,
    defaultForumLayout: c.defaultForumLayout,
    defaultSortOrder: c.defaultSortOrder,
    viewable: c.viewable,
    topic: c.topic,
    nsfw: c.nsfw,
    text: c.isTextBased(),
    voice: c.isVoiceBased(),
    archived: !!c.archived,
    rateLimitPerUser: c.rateLimitPerUser,
    userLimit: c.userLimit,
    bitrate: c.bitrate,
    rtcRegion: c.rtcRegion,
    videoQualityMode: c.videoQualityMode,
    occupants: c.isVoiceBased()
      ? [...voiceMembers(c.guild, c)].map(([id, m]) => ({
          id,
          name: m?.displayName || '参加者 ・ ' + id.slice(-6),
        }))
      : [],
    overwrites:
      c.permissionOverwrites?.cache.map((o) => ({
        id: o.id,
        type: o.type,
        allow: String(o.allow.bitfield),
        deny: String(o.deny.bitfield),
      })) || [],
  }
}
function role(r) {
  return {
    id: r.id,
    name: r.name,
    color: r.colors ? r.hexColor : '#000000',
    colors: r.colors
      ? {
          primaryColor: r.colors.primaryColor,
          secondaryColor: r.colors.secondaryColor,
          tertiaryColor: r.colors.tertiaryColor,
        }
      : undefined,
    position: r.position,
    hoist: r.hoist,
    mentionable: r.mentionable,
    permissions: String(r.permissions.bitfield),
    editable: r.editable,
    managed: r.managed,
  }
}
class ConsoleBot {
  constructor(emit, store = new Store()) {
    this.emit = emit
    this.store = store
    this.publisher = new Publisher(this)
    this.flows = new Workflows(this, readableError)
    this.statistics = new Statistics(this)
    this.management = new Management(this, { channel, role, settings, error: readableError })
    this.voices = new Map()
  }
  data(guild) {
    return this.store.scope(this.client.user.id, guild)
  }
  voiceSettings(guild) {
    return validateVoiceSettings(this.data(guild).read('voice', {}))
  }
  checkAlone(g) {
    const room = this.voices.get(g.id)
    if (!room) return
    const seconds = room.settings.seconds
    const alone = () => {
      const ch = g.channels.cache.get(room.channel)
      if (!ch || !this.client?.isReady() || !g.available) return false
      const present = voiceMembers(g, ch)
      const self = this.client.user.id
      if (!present.has(self)) return false
      // Multiple bots may share a VC. Keep the connection if any participant's
      // identity is unknown, even when the GuildMember cache is incomplete.
      for (const [id, member] of present) {
        if (id !== self && (member?.user ?? this.client.users?.cache.get(id))?.bot !== true) return false
      }
      return true
    }
    if (!seconds || !alone()) {
      clearTimeout(room.alone)
      room.alone = null
    } else if (!room.alone) {
      room.alone = setTimeout(() => {
        room.alone = null
        if (this.voices.get(g.id) === room && alone()) {
          this.leave(g.id)
          this.emit('notice', g.name + ' で Bot だけになったため、VC から退出しました。')
        }
      }, seconds * 1000)
      room.alone.unref()
    }
  }
  close() {
    this.management.preview = null
    this.statistics.stop()
    this.flows.stop()
    this.publisher.stop()
    this.watching = null
    for (const id of this.voices.keys()) this.leave(id)
    const client = this.client
    this.client = null
    client?.destroy().catch(() => {})
  }
  async connect(token, members, content) {
    this.close()
    const intents = [I.Guilds, I.GuildVoiceStates, I.GuildMessages]
    if (members) intents.push(I.GuildMembers)
    if (content) intents.push(I.MessageContent)
    const c = (this.client = new Client({
      intents,
      partials: Workflows.partials,
      allowedMentions: { parse: [] },
    }))
    this.intents = { members, content }
    let timer
    c.on(Events.Error, () => {})
    try {
      const ready = new Promise((resolve, reject) => {
        timer = setTimeout(
          () => reject(Error('接続がタイムアウトしました。通信環境と Bot の設定を確認してください。')),
          30000,
        )
        c.once(Events.ClientReady, resolve)
        c.on(Events.ShardDisconnect, (e) => {
          if (this.client !== c) return
          if ([4004, 4014].includes(e.code)) reject(Object.assign(Error(), { code: e.code }))
          for (const room of this.voices.values()) room.reset(room.channel)
          this.emit('online', false)
        })
      })
      await Promise.race([ready, c.login(token).then(() => ready)])
      this.intents.history = historyAccess(c.application?.flags?.bitfield, content)
      const refresh = () => {
        if (this.client === c) this.emit('guilds', this.list())
      }
      const availability = (g) => {
        if (this.client !== c) return
        this.checkAlone(g)
        refresh()
      }
      c.on(Events.GuildCreate, refresh)
        .on(Events.GuildAvailable, availability)
        .on(Events.GuildUnavailable, availability)
        .on(Events.GuildUpdate, (before, after) => {
          if (before.name !== after.name || before.icon !== after.icon) refresh()
        })
        .on(Events.GuildDelete, (g) => {
          if (this.client !== c) return
          this.leave(g.id)
          refresh()
        })
      for (const event of [Events.ShardReady, Events.ShardResume])
        c.on(event, () => {
          if (this.client === c) {
            this.emit('online', true)
            for (const id of this.voices.keys()) {
              const guild = c.guilds.cache.get(id)
              if (guild) this.checkAlone(guild)
            }
          }
        })
      const publishChat = (m, edited = false) => {
        if (this.client !== c) return
        if (!edited && m.channelId === this.watching)
          this.emit('newPost', { channel: m.channelId, guild: m.guildId, id: m.id })
        const room = this.voices.get(m.guildId)
        if (!room) return
        if (!edited) room.chat(m)
        if (m.channelId === room.channel)
          this.emit('vcChat', {
            guild: m.guildId,
            session: room.session,
            id: m.id,
            name: m.member?.displayName || m.author.username,
            ...messageParts(m),
            type: m.type,
            own: m.author.id === c.user.id,
            live: true,
            edited,
            time: m.createdTimestamp,
          })
      }
      c.on(Events.MessageCreate, (m) => publishChat(m))
      c.on(Events.MessageUpdate, (_, m) => {
        if (m.author) publishChat(m, true)
      })
      c.on(Events.VoiceStateUpdate, (a, b) => {
        if (this.client !== c) return
        if (b.id === c.user.id && !b.channelId && a.channelId && this.voices.has(b.guild.id))
          this.leave(b.guild.id)
        const room = this.voices.get(b.guild.id)
        if (room && b.id === c.user.id && b.channelId && room.channel !== b.channelId) room.reset(b.channelId)
        if (room && a.channelId !== b.channelId) {
          if (b.id !== c.user.id && [a.channelId, b.channelId].includes(room.channel))
            room.announce(b.member || a.member, b.channelId === room.channel)
          this.checkAlone(b.guild)
        }
        this.emit('voice', b.guild.id)
      })
      this.publisher.start()
      this.flows.start(c)
      this.statistics.start(c)
      return {
        id: c.user.id,
        name: c.user.username,
        avatar: c.user.displayAvatarURL({ size: 64 }),
        guilds: this.list(),
        perm,
        locales: Object.values(Locale),
        members,
        content,
        historyContent: this.intents.history,
      }
    } catch (e) {
      this.close()
      throw e
    } finally {
      clearTimeout(timer)
    }
  }
  list() {
    return [...this.client.guilds.cache.values()]
      .filter((g) => g.available)
      .map((g) => ({ id: g.id, name: g.name, icon: g.iconURL?.({ size: 128 }) }))
  }
  leave(id) {
    const current = this.voices.get(id)
    if (!current) return
    this.voices.delete(id)
    current.close()
    this.emit('room', { guild: id, channel: null })
    if (current.connection.state.status !== V.VoiceConnectionStatus.Destroyed) current.connection.destroy()
    this.emit('voice', id)
  }
  async join(g, ch) {
    check(
      ch.isVoiceBased() && ch.joinable,
      'このボイスチャンネルには接続できません。接続権限と人数制限を確認してください。',
    )
    const id = g.id
    const settings = this.voiceSettings(id)
    const old = this.voices.get(id)
    if (old) old.reset(ch.id)
    const connection = V.joinVoiceChannel({
      guildId: id,
      channelId: ch.id,
      group: this.client.user.id,
      adapterCreator: g.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: false,
    })
    if (!old || old.connection !== connection) {
      old?.close()
      const room = new VoiceRoom(connection, id, this.emit, () => {
        const me = g.members.me
        return (
          !!me &&
          me.voice.channelId === room.channel &&
          connection.state.status === V.VoiceConnectionStatus.Ready &&
          !!me.voice.channel?.permissionsFor(me)?.has(P.Speak) &&
          !me.voice.suppress &&
          !me.voice.serverMute
        )
      })
      room.configure(settings)
      this.voices.set(id, room)
      connection.on(V.VoiceConnectionStatus.Ready, () => {
        if (this.voices.get(id) === room) this.checkAlone(g)
      })
      connection.on('error', () => this.emit('error', 'ボイス接続でエラーが発生しました。'))
      connection.on(V.VoiceConnectionStatus.Disconnected, async () => {
        if (!room.closed) room.reset(room.channel)
        try {
          await Promise.race(
            [
              V.VoiceConnectionStatus.Signalling,
              V.VoiceConnectionStatus.Connecting,
              V.VoiceConnectionStatus.Ready,
            ].map((s) => V.entersState(connection, s, 5000)),
          )
        } catch {
          if (this.voices.get(id)?.connection === connection) this.leave(id)
        }
      })
    }
    try {
      await V.entersState(connection, V.VoiceConnectionStatus.Ready, 20000)
      this.checkAlone(g)
    } catch {
      this.leave(id)
      throw Error('ボイスに接続できません。権限・通信環境を確認して再試行してください。')
    }
  }
  snapshot(g, selected) {
    const me = g.members.me
    const vc = this.voices.get(g.id)
    return {
      id: g.id,
      name: g.name,
      icon: g.iconURL({ size: 128 }),
      count: g.memberCount,
      ownerId: g.ownerId,
      admin: me.permissions.has(P.Administrator),
      highest: me.roles.highest.name,
      botPosition: me.roles.highest.position,
      channels: g.channels.cache
        .filter((c) => !c.isThread() || !c.archived || c.id === selected)
        .sort((a, b) => a.rawPosition - b.rawPosition)
        .map(channel),
      roles: [...g.roles.cache.values()].sort((a, b) => b.comparePositionTo(a)).map(role),
      vc: vc?.channel || null,
      room: vc?.state(),
      playing: !!vc?.current || !!vc?.tracks.length,
    }
  }
  async run(op, p) {
    if (Object.hasOwn(journalLabels, op) && this.client?.isReady()) {
      const g = this.client.guilds.cache.get(p.guild)
      if (g?.available) return this.management.change(g, op, p)
    }
    return this.perform(op, p)
  }
  async perform(op, p) {
    // Local drafts can still be edited (or cleared after an acknowledged
    // send) while the gateway or the selected guild is temporarily offline.
    if (op === 'draft') {
      const guild = this.client?.guilds.cache.get(p.guild)
      check(guild && this.client?.user?.id, '下書きの保存先を確認してください。')
      return this.publisher.draft(guild, p)
    }
    check(this.client?.isReady(), 'Bot が未接続です。再接続してください。')
    if (op === 'list') return this.list()
    if (op === 'presence') {
      check(['online', 'idle', 'dnd', 'invisible'].includes(p.status))
      check([0, 2, 3, 5].includes(p.type))
      this.client.user.setPresence({
        status: p.status,
        activities: p.name ? [{ type: p.type, name: p.name.slice(0, 128) }] : [],
      })
      return
    }
    const g = this.client.guilds.cache.get(p.guild)
    check(g?.available, 'サーバーを利用できません。サーバー一覧を更新してください。')
    const api = this.client.rest
    const channelOf = () => {
      const ch = g.channels.cache.get(p.channel)
      check(ch, 'チャンネルを選択してください。')
      return ch
    }
    const roleOf = () => {
      const r = g.roles.cache.get(p.role)
      check(r?.editable, 'Bot より下にある編集可能なロールを選択してください。')
      return r
    }
    switch (op) {
      case 'snapshot':
        return this.snapshot(g, p.selected)
      case 'statistics':
        return this.statistics.report(g)
      case 'management':
      case 'undo':
      case 'backup':
      case 'dropBackup':
      case 'reviewBackup':
      case 'restoreBackup':
      case 'startRaid':
      case 'stopRaid':
      case 'forgetRaid':
        return this.management.run(g, op, p)
      case 'workflows':
      case 'saveWorkflows':
      case 'createPanel':
      case 'disablePanel':
      case 'closeTicket':
      case 'releaseTemporary':
      case 'warnings':
      case 'warn':
        return this.flows.run(g, op, p)
      case 'postLibrary':
      case 'favorite':
      case 'saveTemplate':
      case 'dropTemplate':
      case 'sendPost':
      case 'bulkDelete':
      case 'schedules':
      case 'schedule':
      case 'dropSchedule':
      case 'pauseSchedule':
        return this.publisher.run(g, op, p)
      case 'join':
        return this.join(g, channelOf())
      case 'leave':
        return this.leave(g.id)
      case 'voiceSettings':
        return this.voiceSettings(g.id)
      case 'configureVoice': {
        const settings = validateVoiceSettings(p.settings)
        this.data(g.id).write('voice', settings)
        const room = this.voices.get(g.id)
        if (room) {
          const resetDelay = room.settings.seconds !== settings.seconds
          room.configure(settings)
          if (resetDelay) {
            clearTimeout(room.alone)
            room.alone = null
          }
          this.checkAlone(g)
        }
        return settings
      }
      case 'mic':
      case 'monitor':
      case 'auto':
      case 'speak':
      case 'volume':
      case 'skip':
      case 'stop':
      case 'trackVolume':
      case 'stopTrack':
      case 'stopMusic':
      case 'playlist':
      case 'nextMusic':
      case 'fadeMusic':
      case 'play': {
        const v = this.voices.get(g.id)
        check(
          v && v.session === p.session && v.connection.state.status === V.VoiceConnectionStatus.Ready,
          'ボイスチャンネルに接続してください。',
        )
        switch (op) {
          case 'mic':
            v.setMic(!!p.enabled)
            break
          case 'monitor':
            v.setListen(!!p.enabled)
            break
          case 'auto':
            if (p.channel) {
              check(this.intents.content, 'Message Content Intent を有効にして接続してください。')
              check(
                channelOf().isTextBased() && channelOf().viewable,
                '読み取り可能なチャンネルを選択してください。',
              )
              check(v.canSpeak(), 'Bot の発言権限を確認してください。')
            }
            v.setAuto(p.channel || null, p)
            break
          case 'speak':
            check(
              typeof p.text === 'string' && p.text.trim() && p.text.length <= 300,
              '読み上げは 1～300 文字で入力してください。',
            )
            v.add({ ...speech.options(p), text: p.text, label: '指定文を読み上げ中' })
            break
          case 'volume':
            check(Number.isFinite(p.value))
            v.volume = Math.max(0, Math.min(1.5, p.value))
            break
          case 'play':
            v.playMusic(p.tracks)
            break
          case 'playlist':
            v.startPlaylist(p)
            break
          case 'nextMusic':
            v.advancePlaylist()
            break
          case 'fadeMusic':
            v.fadePlaylist()
            break
          case 'trackVolume':
            v.trackVolume(p.id, p.value)
            break
          case 'stopTrack':
            check(typeof p.id === 'string')
            v.stopMusic(p.id)
            break
          case 'stopMusic':
            v.stopMusic()
            break
          case 'stop':
            v.stop()
            break
          case 'skip':
            v.skip()
            break
        }
        return v.state()
      }
      case 'threads': {
        const c = channelOf()
        check(
          [0, 5, 15, 16].includes(c.type) &&
            c.threads &&
            c.viewable &&
            c.permissionsFor(g.members.me)?.has(P.ReadMessageHistory),
          'このチャンネルのスレッドを閲覧できません。',
        )
        if (p.active) {
          const active = g.channels.cache.filter(
            (t) => t.parentId === c.id && t.isThread() && !t.archived && t.viewable,
          )
          return { items: active.map((t) => ({ id: t.id, name: t.name, count: t.messageCount })) }
        }
        const data = await c.threads.fetchArchived({
          type: 'public',
          limit: 50,
          before: p.before ? new Date(p.before) : undefined,
        })
        return {
          items: data.threads
            .filter((t) => t.viewable)
            .map((t) => ({ id: t.id, name: t.name, count: t.messageCount, time: t.archiveTimestamp })),
          next: data.hasMore ? data.threads.last()?.archiveTimestamp : null,
        }
      }
      case 'contentAccess': {
        const intents = this.intents
        const application = await api.get(Routes.currentApplication())
        const enabled = historyAccess(application.flags)
        check(enabled !== undefined, 'Discord から本文の設定を取得できませんでした。')
        intents.history = enabled
        return enabled
      }
      case 'history': {
        const c = channelOf()
        const result = await readHistory(
          api,
          c,
          g.members.me,
          p,
          this.intents.history ?? this.intents.content,
        )
        this.watching = c.id
        return result
      }
      case 'messages': {
        const c = channelOf()
        checkPermissions(c, g.members.me)
        const rows = await api.get(Routes.channelMessages(c.id), {
          query: new URLSearchParams({ limit: '15' }),
        })
        return rows.filter((m) => m.channel_id === c.id && m.author).map((m) => post(m, c, g.members.me.id))
      }
      case 'send': {
        check(!channelOf().archived, 'アーカイブ済みスレッドは閲覧専用です。')
        const data = messageData(p)
        if (p.reply) {
          checkPermissions(channelOf(), g.members.me)
          data.reply = { messageReference: snow(p.reply), failIfNotExists: true }
        }
        await channelOf().send(data)
        return
      }
      case 'reaction': {
        const c = channelOf()
        check(!c.archived, 'アーカイブ済みスレッドは閲覧専用です。')
        checkPermissions(c, g.members.me)
        check(emojis.includes(p.emoji), 'この絵文字には対応していません。')
        const route = Routes.channelMessageOwnReaction(c.id, snow(p.message), encodeURIComponent(p.emoji))
        if (p.remove) await api.delete(route)
        else await api.put(route)
        return
      }
      case 'editMessage':
      case 'deleteMessage':
      case 'pin': {
        check(!channelOf().archived, 'アーカイブ済みスレッドは閲覧専用です。')
        const m = await channelOf().messages.fetch(snow(p.message))
        if (op === 'deleteMessage') await m.delete()
        else if (op === 'pin') await (p.value ? m.pin(reason) : m.unpin(reason))
        else {
          check(m.author.id === this.client.user.id, 'Bot 自身の投稿のみ編集できます。')
          await m.edit(messageData({ content: p.content }))
        }
        return
      }
      case 'channel': {
        const data = pick(p.data, [
          'name',
          'parent',
          'topic',
          'nsfw',
          'bitrate',
          'userLimit',
          'rateLimitPerUser',
          'rtcRegion',
          'videoQualityMode',
          'position',
        ])
        data.reason = reason
        if (data.parent) check(g.channels.cache.get(data.parent)?.type === 4)
        if (p.channel) await channelOf().edit(data)
        else {
          check([0, 2, 4, 5, 13, 15].includes(p.type))
          await g.channels.create({ ...data, type: p.type })
        }
        return
      }
      case 'deleteChannel':
        await channelOf().delete(reason)
        return
      case 'overwrite': {
        const c = channelOf()
        const id = snow(p.target)
        if (p.type === 0) check(g.roles.cache.has(id), 'ロールがありません。')
        else {
          check(p.type === 1)
          await g.members.fetch(id)
        }
        const path = Routes.channelPermission(c.id, id)
        if (p.remove) await api.delete(path, { reason })
        else
          await api.put(path, {
            body: { type: p.type, allow: String(BigInt(p.allow)), deny: String(BigInt(p.deny)) },
            reason,
          })
        await g.channels.fetch(c.id, { force: true }).catch(() => {})
        return
      }
      case 'role': {
        const data = pick(p.data, ['name', 'hoist', 'mentionable', 'position'])
        data.reason = reason
        if (p.data.colors) {
          const colors = pick(p.data.colors, ['primaryColor', 'secondaryColor', 'tertiaryColor'])
          const valid = (n) => Number.isInteger(n) && n >= 0 && n <= 0xffffff
          check(
            valid(colors.primaryColor) && Object.values(colors).every((n) => n == null || valid(n)),
            'ロールの色を確認してください。',
          )
          data.colors = colors
        } else if (p.data.color) data.colors = { primaryColor: p.data.color }
        if (p.data.permissions !== undefined) data.permissions = BigInt(p.data.permissions)
        if (p.role) await roleOf().edit(data)
        else await g.roles.create(data)
        await g.roles.fetch().catch(() => {})
        return
      }
      case 'deleteRole':
        check(p.role !== g.id)
        await roleOf().delete(reason)
        return
      case 'members': {
        const q = p.q.trim()
        if (/^\d{15,22}$/.test(q)) return [member(await g.members.fetch({ user: q, force: true }))]
        if (!this.intents.members)
          return g.members.cache
            .filter((m) =>
              [m.displayName, m.user.username].some((n) => n.toLowerCase().includes(q.toLowerCase())),
            )
            .first(100)
            .map(member)
        return (await (q ? g.members.search({ query: q, limit: 100 }) : g.members.list({ limit: 100 }))).map(
          member,
        )
      }
      case 'member': {
        const m = await g.members.fetch({ user: snow(p.member), force: true })
        const why = p.reason?.trim() || reason
        switch (p.action) {
          case 'addRole':
          case 'removeRole': {
            const r = roleOf()
            check(r.id !== g.id)
            await (p.action === 'addRole' ? m.roles.add(r, why) : m.roles.remove(r, why))
            break
          }
          case 'nick':
            await m.setNickname(p.value || null, why)
            break
          case 'kick':
            check(m.kickable, 'このメンバーはキックできません。')
            await m.kick(why)
            break
          case 'ban':
            check(m.bannable, 'このメンバーは BAN できません。')
            await m.ban({ reason: why })
            break
          case 'timeout':
            check(m.moderatable, 'タイムアウトできないメンバーです。')
            await m.timeout(p.value ? Number(p.value) * 60000 : null, why)
            break
          case 'mute':
            await m.voice.setMute(!!p.value, why)
            break
          case 'deaf':
            await m.voice.setDeaf(!!p.value, why)
            break
          case 'move':
            await m.voice.setChannel(p.channel ? channelOf() : null, why)
            break
          default:
            throw Error('無効な操作です。')
        }
        return
      }
      case 'bans':
        return (await g.bans.fetch({ limit: 100 })).map((b) => ({
          id: b.user.id,
          name: b.user.username,
          reason: b.reason,
        }))
      case 'unban':
        await g.members.unban(snow(p.member), reason)
        return
      case 'settings':
        return pick(await api.get(Routes.guild(g.id)), [...settings, ...images, 'features'])
      case 'invites':
        return (await g.invites.fetch()).map((i) => ({
          code: i.code,
          name: i.channel?.name,
          uses: i.uses,
          max: i.maxUses,
          expires: i.expiresTimestamp,
          creator: i.inviter?.username,
        }))
      case 'createInvite': {
        const inv = await g.invites.create(channelOf(), {
          maxAge: p.age,
          maxUses: p.limit,
          temporary: p.temporary,
          unique: true,
          reason,
        })
        return inv.code
      }
      case 'dropInvite': {
        check((await g.invites.fetch()).has(p.code), 'この招待は無効です。')
        await g.invites.delete(p.code, reason)
        return
      }
      case 'rules':
        return api.get(Routes.guildAutoModerationRules(g.id))
      case 'rule': {
        const body = { name: p.name, enabled: p.enabled }
        if (p.keywords) {
          check(
            p.keywords.length > 0 && p.keywords.length <= 1000 && p.keywords.every((k) => k.length <= 60),
            'キーワードは各 60 文字以内、合計 1～1,000 件です。',
          )
          body.trigger_metadata = { keyword_filter: p.keywords }
        }
        if (p.rule) {
          const path = Routes.guildAutoModerationRule(g.id, snow(p.rule))
          if (p.keywords) {
            const old = await api.get(path)
            check(old.trigger_type === 1)
            body.trigger_metadata = {
              ...pick(old.trigger_metadata, ['regex_patterns', 'allow_list']),
              ...body.trigger_metadata,
            }
          }
          await api.patch(path, { body, reason })
        } else {
          check(p.keywords)
          Object.assign(body, { trigger_type: 1, event_type: 1, actions: [{ type: 1 }] })
          await api.post(Routes.guildAutoModerationRules(g.id), { body, reason })
        }
        return
      }
      case 'dropRule':
        await api.delete(Routes.guildAutoModerationRule(g.id, snow(p.rule)), { reason })
        return
      case 'saveSettings': {
        const existing = p.data.features ? (await api.get(Routes.guild(g.id))).features : []
        await api.patch(Routes.guild(g.id), { body: guildPatch(p.data, existing), reason })
        await g.fetch().catch(() => {})
        return
      }
      case 'widget':
        return api.get(Routes.guildWidgetSettings(g.id))
      case 'saveWidget':
        await api.patch(Routes.guildWidgetSettings(g.id), {
          body: pick(p, ['enabled', 'channel_id']),
          reason,
        })
        return
      case 'audit':
        return (await g.fetchAuditLogs({ limit: 50 })).entries.map((e) => ({
          id: e.id,
          name: e.executor?.username || e.executorId,
          action: AuditLogEvent[e.action] || String(e.action),
          target: e.target?.name || e.target?.username || e.targetId,
          reason: e.reason,
          time: e.createdTimestamp,
        }))
      default:
        throw Error('操作を確認してください。')
    }
  }
}
module.exports = { ConsoleBot, readableError, guildPatch, messageData, perm }
