const { Readable } = require('node:stream')
const { randomUUID } = require('node:crypto')
const V = require('@discordjs/voice')
const Opus = require('opusscript')
const speech = require('./speech.cjs')
const { pronounce, shuffle } = require('./voice-options.cjs')
const frame = 960 // 20 ms
function tracksFrom(files) {
  return files.map(({ pcm, name }) => {
    if (!(pcm instanceof Uint8Array) || !pcm.length || pcm.length % 4 || pcm.length > 192000 * 180)
      throw Error('音声は 1 曲あたり 3 分以内にしてください。')
    return {
      id: randomUUID(),
      name: String(name || '音声ファイル').slice(0, 160),
      pcm: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength),
      offset: 0,
      volume: 1,
    }
  })
}
function chatText(m, names) {
  if (m.author.bot || m.webhookId || m.system || !m.content) return ''
  const content = String(m.cleanContent || m.content)
    .replace(/```[\s\S]*?```/g, ' コード ')
    .replace(/\|\|[\s\S]*?\|\|/g, ' ［スポイラー］ ')
    .replace(/<t:\d+(?::[tTdDfFR])?>/g, ' 時刻 ')
    .replace(/\[([^[\]]+)\]\(<?https?:\/\/(?:[^\s()<>]|\([^\s()<>]*\))+>?\)/gi, ' $1 リンク ')
    // Japanese text often follows a URL without a space, so stop at the first non-ASCII character.
    .replace(/<?https?:\/\/[!-;=?-~]+>?/gi, ' リンク ')
    .replace(/<a?:(\w+):\d+>/g, ' $1 ')
    .replace(/<[@#][!&]?\d+>/g, ' メンション ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!content) return ''
  // Truncate by code point so surrogate pairs are never split.
  const chars = Array.from(content)
  return (
    (names
      ? Array.from(String(m.member?.displayName || m.author.username))
          .slice(0, 32)
          .join('') + 'さん、'
      : '') +
    chars.slice(0, 120).join('') +
    (chars.length > 120 ? '、以下省略' : '')
  )
}
class VoiceRoom {
  constructor(connection, guild, emit, canSpeak) {
    this.connection = connection
    this.guild = guild
    this.emit = emit
    this.canSpeak = canSpeak
    this.channel = connection.joinConfig.channelId
    this.player = V.createAudioPlayer()
    connection.subscribe(this.player)
    this.encoder = new Opus(48000, 2, Opus.Application.AUDIO)
    this.player.on('error', () => {
      this.stop()
      this.setMic(false)
      this.error('音声送信に失敗しました。')
    })
    this.pending = []
    this.tracks = []
    this.playlist = null
    this.settings = {}
    this.frames = []
    this.inputs = new Map()
    this.listen = false
    this.mic = false
    this.auto = null
    this.current = null
    this.session = randomUUID()
    this.volume = 1
    this.subscribe = this.subscribe.bind(this)
  }
  state() {
    return {
      session: this.session,
      listen: this.listen,
      mic: this.mic,
      auto: this.auto,
      volume: this.volume,
      current: this.current?.label || '',
      queue: this.pending.length,
      playing: !!this.current || !!this.tracks.length,
      playlist: this.playlist && {
        names: this.playlist.items.map((t) => t.name),
        index: this.playlist.index,
        loop: this.playlist.loop,
        shuffle: this.playlist.shuffle,
        fade: this.playlist.fade,
        fading: !!this.playlist.fading,
      },
      tracks: this.tracks.map(({ id, name, volume, pcm }) => ({
        id,
        name,
        volume,
        duration: pcm.length / 192000,
      })),
    }
  }
  update() {
    if (!this.closed) this.emit('room', { guild: this.guild, channel: this.channel, ...this.state() })
  }
  error(msg) {
    if (!this.closed) this.emit('error', msg)
  }
  setListen(enabled) {
    if (this.listen === enabled) return
    const { receiver } = this.connection
    if (enabled) {
      if (!this.connection.rejoin({ selfDeaf: false })) throw Error('ボイスの受信を開始できません。')
      this.listen = true
      receiver.speaking.on('start', this.subscribe)
      for (const id of receiver.speaking.users.keys()) this.subscribe(id)
    } else {
      this.listen = false
      receiver.speaking.off('start', this.subscribe)
      for (const stream of this.inputs.values()) stream.destroy()
      this.inputs.clear()
      if (!this.closed && this.connection.state.status === V.VoiceConnectionStatus.Ready)
        this.connection.rejoin({ selfDeaf: true })
      else this.connection.joinConfig.selfDeaf = true
    }
    this.update()
  }
  subscribe(id) {
    if (!this.listen || this.inputs.has(id) || this.inputs.size >= 16) return
    const source = this.connection.receiver.subscribe(id, {
      end: { behavior: V.EndBehaviorType.AfterSilence, duration: 650 },
    })
    const decoder = new Opus(48000, 1, Opus.Application.AUDIO)
    this.inputs.set(id, source)
    source.on('data', (packet) => {
      if (!this.listen || this.inputs.get(id) !== source) return
      try {
        const pcm = decoder.decode(packet)
        if (pcm.length) this.emit('sound', { guild: this.guild, session: this.session, id, pcm })
      } catch {
        source.destroy(Error('decode'))
      }
    })
    source.on('error', () => {
      if (this.listen && (!this.lastError || Date.now() - this.lastError > 10000)) {
        this.lastError = Date.now()
        this.error('受信音声を復号できません。続く場合は再接続してください。')
      }
    })
    source.once('close', () => {
      if (this.inputs.get(id) === source) this.inputs.delete(id)
      decoder.delete()
    })
  }
  setMic(enabled) {
    if (enabled && !this.canSpeak()) throw Error('マイクを送信できません。発言権限を確認してください。')
    const discard = this.mic && !enabled && this.connection.state.status !== V.VoiceConnectionStatus.Ready
    this.mic = enabled
    this.frames.length = 0
    clearInterval(this.watch)
    if (enabled) {
      this.lastMic = Date.now()
      this.watch = setInterval(() => {
        if (Date.now() - this.lastMic > 3500 || !this.canSpeak()) this.setMic(false)
      }, 1000)
    } else if (discard && this.stream) {
      // An auto-paused player retains its next packet. A reconnect must
      // never replay a packet mixed with an already released microphone.
      this.stream = null
      this.player.stop(true)
      if (this.current?.pcm || this.tracks.length) this.start()
    } else this.stopIfIdle()
    this.update()
  }
  accept(data) {
    if (!this.mic || this.closed || !(data instanceof Uint8Array) || data.length !== frame * 2) return
    this.lastMic = Date.now()
    if (this.frames.length >= 5) this.frames.shift()
    this.frames.push(Buffer.from(data))
    this.start()
  }
  setAuto(source, opts = {}) {
    this.auto = source ? { source, names: !!opts.names, ...speech.options(opts) } : null
    this.pending = this.pending.filter((j) => !j.auto)
    if (this.current?.auto) this.skip()
    this.update()
  }
  chat(m) {
    if (!this.auto || m.guildId !== this.guild || m.channelId !== this.auto.source || !this.canSpeak()) return
    const text = chatText(m, this.auto.names)
    if (text && this.pending.length < 8)
      this.add({ auto: true, text, ...this.speaker(m.author.id, this.auto), label: 'チャットを読み上げ中' })
  }
  speaker(id, fallback) {
    return speech.options(this.settings.people?.find((p) => p.id === id) || fallback)
  }
  announce(member, joined) {
    if (
      this.closed ||
      !this.settings.announce ||
      !member ||
      member.user?.bot ||
      !this.canSpeak() ||
      this.pending.length >= 8
    )
      return
    const name = member.displayName || member.user?.username
    if (!name) return
    this.add({
      arrival: true,
      text: name + (joined ? 'さんが参加しました。' : 'さんが退出しました。'),
      ...this.speaker(member.id, this.settings),
      label: joined ? '参加をお知らせ中' : '退出をお知らせ中',
    })
  }
  configure(settings) {
    this.settings = settings
    if (!settings.announce) {
      this.pending = this.pending.filter((j) => !j.arrival)
      if (this.current?.arrival) this.skip()
    }
  }
  add(job) {
    if (!this.canSpeak()) throw Error('発言権限、サーバーミュート、ステージの状態を確認してください。')
    if (this.pending.length >= 10) throw Error('再生待ちがいっぱいです。少しお待ちください。')
    if (job.text) job.text = pronounce(job.text, this.settings.dictionary)
    this.pending.push(job)
    this.next()
    this.update()
  }
  async next() {
    if (this.closed || this.current || !this.pending.length) return
    const job = (this.current = this.pending.shift())
    job.abort = new AbortController()
    job.offset = 0
    this.update()
    try {
      if (!job.pcm) {
        const wav = await speech.synth(job, job.abort.signal)
        if (this.current !== job) return
        job.pcm = speech.convert(wav)
      }
      if (!this.canSpeak()) throw Error('音声を送信できません。接続状態と発言権限を確認してください。')
      this.start()
    } catch (e) {
      if (this.current !== job) return
      if (job.auto) this.setAuto(null)
      else this.skip()
      this.error(e.message)
    }
  }
  skip() {
    const last = this.current
    this.current = null
    last?.abort.abort()
    this.next()
    this.update()
  }
  playMusic(files) {
    if (this.closed || !this.canSpeak()) throw Error('音楽を送信できません。発言権限を確認してください。')
    if (!Array.isArray(files) || !files.length || files.length + this.tracks.length > 4)
      throw Error('音楽は同時に 4 曲まで再生できます。')
    // Validate the entire selection before starting its first 20 ms frame.
    const tracks = tracksFrom(files)
    this.tracks.push(...tracks)
    this.start()
    this.update()
  }
  startPlaylist({ tracks, loop, shuffle: random, fade }) {
    if (this.closed || !this.canSpeak()) throw Error('発言権限を確認してください。')
    if (this.playlist || this.tracks.length >= 4)
      throw Error('再生中のプレイリストまたは曲を停止してください。')
    if (
      !Array.isArray(tracks) ||
      !tracks.length ||
      tracks.length > 12 ||
      tracks.reduce((n, t) => n + t.pcm?.byteLength, 0) > 192000 * 600
    )
      throw Error('プレイリストは 12 曲・合計 10 分までです。')
    if (!Number.isFinite(fade) || fade < 0 || fade > 10) throw Error('フェード時間を確認してください。')
    const items = tracksFrom(random ? shuffle(tracks) : tracks)
    this.playlist = { items, index: 0, loop: !!loop, shuffle: !!random, fade }
    this.tracks.push(items[0])
    this.start()
    this.update()
  }
  advancePlaylist() {
    const list = this.playlist
    if (!list) return
    const old = list.items[list.index]
    this.tracks = this.tracks.filter((t) => t !== old)
    if (list.fading || (++list.index === list.items.length && !list.loop)) {
      this.playlist = null
    } else {
      if (list.index === list.items.length) {
        if (list.shuffle) list.items = shuffle(list.items)
        list.index = 0
      }
      const next = list.items[list.index]
      next.offset = 0
      next.volume = old.volume
      this.tracks.push(next)
    }
    this.update()
  }
  fadePlaylist() {
    const list = this.playlist
    if (!list || list.fading) return
    list.fading = { at: list.items[list.index].offset, length: (list.fade || 2) * 192000 }
    this.update()
  }
  stopMusic(id) {
    if (id === undefined || this.playlist?.items[this.playlist.index].id === id) this.playlist = null
    this.tracks = id === undefined ? [] : this.tracks.filter((t) => t.id !== id)
    this.stopIfIdle()
    this.update()
  }
  stopIfIdle() {
    if (!this.tracks.length && !this.mic && !this.current?.pcm) {
      this.stream = null
      this.player.stop(true)
    }
  }
  trackVolume(id, value) {
    const track = this.tracks.find((t) => t.id === id)
    if (!track || !Number.isFinite(value)) throw Error('再生中の曲を確認してください。')
    track.volume = Math.min(1, Math.max(0, value))
    this.update()
  }
  stop() {
    this.pending.length = 0
    this.skip()
    this.stopMusic()
  }
  // The audio player requests a single Opus packet every 20 ms. Do not pre-buffer microphone input.
  start() {
    if (this.stream || this.closed) return
    const room = this
    const stream = (this.stream = new Readable({
      objectMode: true,
      highWaterMark: 1,
      read() {
        if (room.closed || room.stream !== this || (!room.current?.pcm && !room.mic && !room.tracks.length)) {
          if (room.stream === this) room.stream = null
          this.push(null)
          return
        }
        try {
          this.push(room.mix())
        } catch (err) {
          room.stream = null
          this.destroy(err)
        }
      },
    }))
    this.player.play(V.createAudioResource(stream, { inputType: V.StreamType.Opus }))
  }
  mix() {
    const job = this.current,
      pcm = job?.pcm
    const mic = this.frames.shift()
    const output = Buffer.alloc(frame * 4)
    const list = this.playlist
    const active = list?.items[list.index]
    const end = list?.fading ? list.fading.at + list.fading.length : Infinity
    for (const t of this.tracks) {
      t.gain = t.volume
      if (t === active) {
        if (list.fade) t.gain *= Math.min(1, (t.pcm.length - t.offset) / (192000 * list.fade))
        if (list.fading) t.gain *= Math.max(0, (end - t.offset) / list.fading.length)
      }
    }
    const musicGain =
      (pcm ? 0.35 : 1) /
      Math.max(
        1,
        this.tracks.reduce((n, t) => n + t.volume, 0),
      )
    for (let i = 0; i < frame; i++) {
      const input = mic ? mic.readInt16LE(i * 2) : 0
      for (let k = 0; k < 2; k++) {
        const offset = i * 4 + k * 2
        const voice = pcm && job.offset + offset + 2 <= pcm.length ? pcm.readInt16LE(job.offset + offset) : 0
        let music = 0
        for (const t of this.tracks) {
          if (t.offset + offset < t.pcm.length) music += t.pcm.readInt16LE(t.offset + offset) * t.gain
        }
        const sample = (voice + music * musicGain) * this.volume + input
        output.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sample))), offset)
      }
    }
    let ended = false
    for (const t of this.tracks) if ((t.offset += frame * 4) >= t.pcm.length) ended = true
    if (active && (active.offset >= active.pcm.length || active.offset >= end)) this.advancePlaylist()
    if (ended) {
      this.tracks = this.tracks.filter((t) => t.offset < t.pcm.length)
      this.update()
    }
    if (pcm && (job.offset += frame * 4) >= pcm.length) this.skip()
    return this.encoder.encode(output, frame)
  }
  reset(channel) {
    clearTimeout(this.alone)
    this.alone = null
    this.channel = channel
    this.session = randomUUID()
    this.auto = null
    this.setMic(false)
    this.setListen(false)
    this.stop()
    this.update()
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.reset(null)
    this.encoder.delete()
  }
}
module.exports = { VoiceRoom, chatText }
