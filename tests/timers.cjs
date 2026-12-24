// Real wall-clock checks. No microphone, output device, network or installer is used.
// Run with --seconds=30 for a smoke test or --seconds=21700 to cover a six-hour auto check.
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')
const { VoiceRoom } = require('../app/room.cjs')
const { ConsoleBot } = require('../app/service.cjs')
const { Updates } = require('../app/updates.cjs')
const start = Date.now()
const arg = (name) =>
  process.argv
    .slice(2)
    .find((v) => v.startsWith('--' + name + '='))
    ?.split('=')[1]
const end = arg('until') ? Date.parse(arg('until')) : start + Number(arg('seconds') || 30) * 1000
if (!Number.isFinite(end) || end - start < 22000 || end - start > 86400000)
  throw Error('Test length must be 22 seconds to 24 hours')
const elapsed = () => Date.now() - start
const counters = {
  cycles: 0,
  autoLeaves: 0,
  withOtherBots: 0,
  deletions: 0,
  muted: 0,
  packets: 0,
  checks: 0,
  downloads: 0,
}
const errors = []
function report(state) {
  global.gc?.()
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      state,
      seconds: Math.round(elapsed() / 1000),
      ...counters,
      errors: errors.length,
      heapMB: Math.round(process.memoryUsage().heapUsed / 1048576),
      rssMB: Math.round(process.memoryUsage().rss / 1048576),
    }),
  )
}
// The first check is up-to-date. Supply a local fixture for the next six-hour poll.
const fixture = Object.assign(new EventEmitter(), {
  checkForUpdates: async () => {
    counters.checks++
    report('check')
    if (counters.checks === 1) return { isUpdateAvailable: false }
    return {
      isUpdateAvailable: true,
      updateInfo: {
        version: '2.0.1',
        files: [{ url: 'Orbit-Setup-2.0.1.exe', sha512: Buffer.alloc(64, 3).toString('base64') }],
      },
    }
  },
  downloadUpdate: async () => {
    counters.downloads++
    fixture.emit('download-progress', { percent: 100 })
    return ['virtual-file']
  },
  quitAndInstall: () => errors.push('Unexpected restart'),
})
const updates = new Updates(fixture, '2.0.0', (_, event) => {
  if (event.phase === 'error' || event.phase === 'invalid') errors.push(event.phase)
  if (event.phase === 'ready') report('ready')
})
const me = { id: 'orbit' }
const g = {
  id: 'guild',
  name: 'ローカル試験',
  available: true,
  channels: { cache: new Map() },
  voiceStates: { cache: new Map() },
}
const emit = (kind, message) => {
  if (kind === 'error') errors.push(message)
  if (kind === 'notice' && message.includes('退出しました')) counters.autoLeaves++
}
const bot = new ConsoleBot(emit)
bot.client = Object.assign(new EventEmitter(), {
  user: me,
  guilds: { cache: new Map([[g.id, g]]) },
  isReady: () => true,
  destroy: async () => {},
})
bot.flows.start(bot.client)
const data = bot.data(g.id)
const temp = bot.flows.voice
function newRoom(channel) {
  const connection = {
    state: { status: 'ready' },
    joinConfig: { channelId: channel.id },
    subscribe(player) {
      this.subscription = player.subscribe(this)
    },
    onSubscriptionRemoved() {},
    setSpeaking() {},
    dispatchAudio() {},
    prepareAudioPacket(packet) {
      if (!packet.length) errors.push('empty packet')
      counters.packets++
    },
    destroy() {
      this.state.status = 'destroyed'
      this.subscription.unsubscribe()
    },
  }
  const room = new VoiceRoom(connection, g.id, emit, () => connection.state.status === 'ready')
  room.configure({ seconds: 10 })
  bot.voices.set(g.id, room)
  bot.checkAlone(g)
  return room
}
async function cycle() {
  const n = counters.cycles + 1
  const alone = { id: 'voice' + n, members: new Map([[me.id, me]]) }
  if (n % 2 === 1) {
    alone.members.set('second-bot', { user: { bot: true } })
    alone.members.set('third-bot', { user: { bot: true } })
  }
  const empty = {
    id: 'temporary' + n,
    type: 2,
    name: '部屋',
    members: new Map(),
    delete: async () => {
      assert.equal(g.voiceStates.cache.size, 0)
      assert.ok(g.channels.cache.delete(empty.id))
      counters.deletions++
    },
  }
  g.channels.cache.set(alone.id, alone)
  g.channels.cache.set(empty.id, empty)
  data.write('temporary', [{ id: empty.id, name: empty.name, parent: null, owner: 'visitor' }])
  temp.reconcile(g)
  const room = newRoom(alone)
  const startPackets = counters.packets
  room.setMic(true)
  // Silent frames exercise Opus framing and the microphone inactivity timeout.
  for (let i = 0; i < 12; i++) room.accept(Buffer.alloc(1920))
  assert.equal(room.frames.length, 5)
  await delay(900)
  // An uncached member is present. Both timers must be cancelled.
  g.voiceStates.cache.set('one', { channelId: alone.id })
  g.voiceStates.cache.set('two', { channelId: empty.id })
  bot.checkAlone(g)
  temp.inspect(g, empty.id)
  assert.equal(room.alone, null)
  assert.equal(temp.cleanup.size, 0)
  await delay(5000)
  assert.equal(room.mic, false)
  assert.equal(room.frames.length, 0)
  assert.equal(room.player.state.status, 'idle')
  assert.ok(counters.packets > startPackets)
  counters.muted++
  g.voiceStates.cache.clear()
  bot.checkAlone(g)
  temp.inspect(g, empty.id)
  assert.ok(room.alone)
  assert.equal(temp.cleanup.size, 1)
  await delay(5100)
  // Original timeout would have expired now, replacement timeout is still pending.
  assert.equal(bot.voices.get(g.id), room)
  assert.ok(g.channels.cache.has(empty.id))
  await delay(6200)
  assert.equal(bot.voices.size, 0)
  assert.equal(room.connection.state.status, 'destroyed')
  assert.equal(room.closed, true)
  assert.equal(g.channels.cache.has(empty.id), false)
  assert.equal(data.read('temporary').length, 0)
  assert.equal(temp.cleanup.size, 0)
  assert.equal(counters.autoLeaves, n)
  assert.equal(counters.deletions, n)
  if (alone.members.size > 1) counters.withOtherBots++
  g.channels.cache.delete(alone.id)
  counters.cycles++
  assert.deepEqual(errors, [])
  assert.ok(counters.checks >= 1 && counters.checks <= 2)
  report('ok')
}
async function run() {
  updates.configure(true)
  report('start')
  while (Date.now() + 19000 < end) {
    const next = Date.now() + 60000
    await cycle()
    await delay(Math.max(0, Math.min(next, end) - Date.now()))
  }
  await delay(Math.max(0, end - Date.now()))
  assert.ok(counters.cycles > 0)
  assert.equal(counters.withOtherBots, Math.ceil(counters.cycles / 2))
  if (elapsed() >= 21630000) assert.equal(counters.checks, 2)
  if (counters.checks === 2) {
    assert.ok(elapsed() >= 21599000)
    assert.equal(counters.downloads, 1)
    assert.equal(updates.status().phase, 'ready')
  } else {
    assert.equal(counters.downloads, 0)
    assert.equal(updates.status().phase, 'current')
  }
  assert.deepEqual(errors, [])
  updates.configure(false)
  assert.equal(fixture.autoInstallOnAppQuit, false)
  report('passed')
}
run()
  .catch((e) => {
    report('failed')
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => {
    bot.close()
    updates.dispose()
  })
