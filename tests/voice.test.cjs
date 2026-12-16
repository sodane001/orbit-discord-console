const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { PassThrough } = require('node:stream')
const { setTimeout: pause } = require('node:timers/promises')
const { VoiceRoom, chatText } = require('../app/room.cjs')
const { voices, synth, convert } = require('../app/speech.cjs')
const Opus = require('opusscript')
const sample = { guildId: 'g', channelId: 'chat', author: { username: 'みき' }, content: '参加します' }
function roomFixture(t) {
  const packets = [],
    events = []
  const receiver = {
    speaking: Object.assign(new EventEmitter(), { users: new Map() }),
    subscribe() {
      this.input = new PassThrough({ objectMode: true })
      return this.input
    },
  }
  const fake = {
    receiver,
    joinConfig: { channelId: 'vc', selfDeaf: true },
    state: { status: 'ready' },
    rejoin(p) {
      Object.assign(this.joinConfig, p)
      return true
    },
    subscribe(player) {
      player.subscribe(this)
    },
    prepareAudioPacket(buf) {
      packets.push(buf)
    },
    setSpeaking() {},
    dispatchAudio() {},
  }
  const room = new VoiceRoom(
    fake,
    'g',
    (k, p) => events.push([k, p]),
    () => true,
  )
  t.after(() => room.close())
  return { room, packets, events, fake, receiver }
}
test('Windows local synthesis returns non-silent 48 kHz stereo for each installed Japanese voice', async () => {
  const list = await voices()
  assert.ok(list.length)
  for (const v of list.filter((v) => v.language.startsWith('ja'))) {
    const pcm = convert(await synth({ text: 'テスト', name: v.name, rate: 1.15 }))
    assert.equal(pcm.length % 4, 0)
    assert.ok(pcm.length > 20000 && pcm.some((x) => x))
  }
  await assert.rejects(synth({ text: 'a'.repeat(301) }))
})
test('Reader ignores bots, webhooks, system messages, empty content and shortens links', () => {
  for (const change of [{ author: { bot: true } }, { webhookId: 'id' }, { system: true }, { content: '' }]) {
    assert.equal(chatText({ ...sample, ...change }, true), '')
  }
  assert.equal(chatText({ ...sample, content: '確認 https://example.org' }, true), 'みきさん、確認 リンク')
  assert.match(chatText({ ...sample, content: 'あ'.repeat(200) }), /以下省略$/)
})
test('Reader hides spoiler text and timestamp markup instead of reading them aloud', () => {
  assert.equal(
    chatText({ ...sample, content: '秘密は ||答えは42|| です' }, true),
    'みきさん、秘密は ［スポイラー］ です',
  )
  assert.equal(
    chatText({ ...sample, content: '開始は <t:1767225600:R> です' }, true),
    'みきさん、開始は 時刻 です',
  )
  assert.equal(chatText({ ...sample, content: '<t:1767225600>' }), '時刻')
})
test('Reader truncation never splits a surrogate pair', () => {
  const body = chatText({ ...sample, content: 'あ'.repeat(119) + '😀' + 'い'.repeat(10) })
  assert.equal(body, 'あ'.repeat(119) + '😀、以下省略')
  const name = chatText(
    { ...sample, member: { displayName: 'あ'.repeat(31) + '😀x' }, content: 'hi' },
    true,
  )
  assert.equal(name, 'あ'.repeat(31) + '😀さん、hi')
})
test('Chat is scoped, encrypted channel session switches reset queue and inputs', async (t) => {
  const { room, fake } = roomFixture(t)
  room.setAuto('chat', { names: true })
  room.chat({ ...sample, channelId: 'other' })
  room.chat({ ...sample, guildId: 'other' })
  assert.equal(room.current, null)
  room.chat(sample)
  room.chat(sample)
  assert.equal(room.current.text, 'みきさん、参加します')
  assert.equal(room.pending.length, 1)
  const session = room.session
  room.setMic(true)
  room.setListen(true)
  room.reset('new-vc')
  assert.notEqual(room.session, session)
  assert.equal(room.current, null)
  assert.equal(room.pending.length, 0)
  assert.equal(room.mic || room.listen || room.auto !== null, false)
  assert.equal(fake.joinConfig.selfDeaf, true)
})
test('Automatic speech is actually encoded by the Discord audio player, stop cancels pending jobs', async (t) => {
  const { room, packets, events } = roomFixture(t)
  room.setAuto('chat')
  room.chat(sample)
  for (let i = 0; packets.length < 12 && i < 100; i++) await pause(50)
  assert.ok(packets.length >= 12, JSON.stringify(events.filter((e) => e[0] === 'error')))
  assert.ok(packets.some((p) => p.length > 5))
  room.add({ label: 'next', text: '次のメッセージ' })
  room.stop()
  assert.equal(room.current, null)
  assert.equal(room.pending.length, 0)
  assert.equal(room.auto.source, 'chat')
})
test('Receive opt-in gates Opus decoding and microphone input is bounded', async (t) => {
  const { room, receiver, events, fake } = roomFixture(t)
  receiver.speaking.emit('start', 'u')
  assert.equal(room.inputs.size, 0)
  room.setListen(true)
  assert.equal(fake.joinConfig.selfDeaf, false)
  receiver.speaking.emit('start', 'u')
  const e = new Opus(48000, 2)
  const data = Buffer.alloc(3840)
  for (let i = 0; i < 1920; i++) data.writeInt16LE(Math.trunc(5500 * Math.sin(i * 0.035)), i * 2)
  receiver.input.write(e.encode(data, 960))
  e.delete()
  const sound = events.find((x) => x[0] === 'sound')[1]
  assert.equal(sound.pcm.length, 1920)
  assert.ok(sound.pcm.some((x) => x))
  room.setListen(false)
  assert.equal(room.inputs.size, 0)
  room.accept(sound.pcm)
  assert.equal(room.frames.length, 0)
  room.setMic(true)
  for (let i = 0; i < 50; i++) room.accept(sound.pcm)
  assert.ok(room.frames.length <= 5)
  room.setMic(false)
  assert.equal(room.frames.length, 0)
})
function music(name, left, right, frames = 10) {
  const pcm = Buffer.alloc(frames * 3840)
  for (let i = 0; i < pcm.length; i += 4) {
    pcm.writeInt16LE(left, i)
    pcm.writeInt16LE(right, i + 2)
  }
  return { name, pcm }
}
test('Multiple stereo tracks mix with speech and stop separately or as a group', (t) => {
  const { room } = roomFixture(t)
  t.mock.method(room, 'start', () => {})
  t.mock.method(room.encoder, 'encode', (buf) => buf)
  room.playMusic([music('曲A', 12000, 0), music('曲B', 0, 8000)])
  const [a, b] = room.state().tracks
  assert.notEqual(a.id, b.id)
  assert.equal('pcm' in a, false)
  let mix = room.mix()
  assert.equal(mix.readInt16LE(0), 6000)
  assert.equal(mix.readInt16LE(2), 4000)
  room.trackVolume(a.id, 0)
  mix = room.mix()
  assert.equal(mix.readInt16LE(0), 0)
  assert.equal(mix.readInt16LE(2), 8000)
  room.stopMusic(a.id)
  assert.deepEqual(room.state().tracks, [b])
  room.add({ label: 'speech', pcm: music('voice', 1000, 1000).pcm })
  mix = room.mix()
  assert.equal(mix.readInt16LE(0), 1000)
  assert.equal(mix.readInt16LE(2), 3800)
  room.stopMusic()
  assert.equal(room.state().current, 'speech')
  assert.equal(room.mix().readInt16LE(2), 1000)
  room.playMusic([music('曲C', 1, 2)])
  room.stop()
  assert.equal(room.state().playing, false)
  assert.equal(room.tracks.length, 0)
})
test('Track limits are atomic. Natural completion and moving VCs clear active tracks', (t) => {
  const { room } = roomFixture(t)
  t.mock.method(room, 'start', () => {})
  const a = music('same.wav', 12000, 0, 2)
  assert.throws(() => room.playMusic([a, { pcm: new Uint8Array(3) }]), /音声/)
  assert.equal(room.state().playing, false)
  room.playMusic([a, a, a, music('short', 0, 1, 1)])
  assert.throws(() => room.playMusic([a]), /4 曲/)
  room.mix()
  assert.equal(room.tracks.length, 3)
  room.mix()
  assert.equal(room.state().playing, false)
  room.playMusic([a])
  room.reset('new')
  assert.equal(room.tracks.length, 0)
})
test('Opus playback continues when stopping just one track', async (t) => {
  const { room, packets } = roomFixture(t)
  room.playMusic([music('1', 1200, 0, 100), music('2', 0, 1500, 100)])
  await pause(150)
  assert.ok(packets.length > 0)
  const count = packets.length
  room.stopMusic(room.tracks[0].id)
  await pause(150)
  assert.ok(packets.length > count)
  room.stopMusic()
  assert.equal(room.state().playing, false)
})
