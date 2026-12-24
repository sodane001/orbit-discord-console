const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { validateVoiceSettings, pronounce, shuffle } = require('../app/voice-options.cjs')
const { Store } = require('../app/store.cjs')
const { ConsoleBot } = require('../app/service.cjs')

test('User data is separated by bot, guild and feature. Failed saves do not replace the old document', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-store-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const codec = { encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() }
  const data = new Store(dir, codec)
  const a = data.scope('bot', 'server')
  const obj = { value: 1 }
  a.write('voice', obj)
  obj.value++
  assert.equal(a.read('voice').value, 1)
  assert.equal(data.scope('other', 'server').read('voice'), undefined)
  assert.equal(data.scope('bot', 'other').read('voice'), undefined)
  assert.equal(a.read('notes', null), null)
  assert.throws(() => data.scope('..', 'server'))
  assert.throws(() => a.read('../escape'))
  codec.encryptString = () => {
    throw Error('failed')
  }
  assert.throws(() => a.write('voice', obj), /保存/)
  assert.equal(a.read('voice').value, 1)
  assert.equal(new Store(dir, codec).scope('bot', 'server').read('voice').value, 1)
})

test('Pronunciation matching is literal and greedy; no second substitution or invalid emoji', () => {
  assert.equal(
    pronounce('Orbit☆ VC @ +', [
      ['Or', 'fail'],
      ['Orbit', 'VC'],
      ['VC', '通話'],
      ['+', '$&'],
    ]),
    'VC☆ 通話 @ $&',
  )
  const a = pronounce('a'.repeat(300), [['a', '😀😀']])
  assert.ok(a.isWellFormed() && a.length <= 300 && a.endsWith('以下省略'))
  const named = pronounce('🐾'.repeat(32) + 'さん、' + '🎧'.repeat(120))
  assert.ok(named.length <= 300 && named.isWellFormed() && named.endsWith('以下省略'))
  assert.throws(() => validateVoiceSettings({ seconds: 3 }))
  assert.throws(() => validateVoiceSettings({ people: [{ id: 'u', rate: 1, name: 'x' }] }))
  assert.throws(() =>
    validateVoiceSettings({
      dictionary: [
        ['a', '1'],
        ['a', '2'],
      ],
    }),
  )
  assert.throws(() => validateVoiceSettings({ dictionary: [['', 'b']] }))
  const old = [1, 2, 3]
  assert.deepEqual(
    shuffle(old, () => 0),
    [2, 3, 1],
  )
  assert.deepEqual(old, [1, 2, 3])
})

test('Auto-leave waits for a continuously empty VC and rechecks membership at timeout', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const bot = new ConsoleBot(() => {})
  bot.client = { isReady: () => true, user: { id: 'bot' } }
  const members = new Map([['bot', {}]])
  const g = { id: 'g', available: true, channels: { cache: new Map([['c', { id: 'c', members }]]) } }
  const room = { settings: { seconds: 10 }, channel: 'c' }
  bot.voices.set('g', room)
  const leave = t.mock.method(bot, 'leave', () => {})
  bot.checkAlone(g)
  t.mock.timers.tick(9000)
  members.set('u', {})
  bot.checkAlone(g)
  members.delete('u')
  bot.checkAlone(g)
  t.mock.timers.tick(9000)
  members.set('u', {})
  t.mock.timers.tick(2000)
  assert.equal(leave.mock.callCount(), 0)
  members.delete('u')
  g.voiceStates = { cache: new Map([['guest', { channelId: 'c', member: null }]]) }
  bot.checkAlone(g)
  t.mock.timers.tick(11000)
  assert.equal(leave.mock.callCount(), 0)
  g.voiceStates.cache.clear()
  bot.checkAlone(g)
  t.mock.timers.tick(10000)
  assert.equal(leave.mock.callCount(), 1)
})

test('Auto-leave counts other known bots as bots, but never assumes an unknown participant is a bot', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const bot = new ConsoleBot(() => {})
  const others = new Map()
  bot.client = { isReady: () => true, user: { id: 'self' }, users: { cache: others } }
  const members = new Map([
    ['self', { user: { bot: true } }],
    ['second-bot', { user: { bot: true } }],
  ])
  const states = new Map([['third', { channelId: 'c', member: null }]])
  const g = {
    id: 'g',
    available: true,
    channels: { cache: new Map([['c', { id: 'c', members }]]) },
    voiceStates: { cache: states },
  }
  const room = { settings: { seconds: 10 }, channel: 'c' }
  bot.voices.set('g', room)
  const leave = t.mock.method(bot, 'leave', () => {})
  bot.checkAlone(g)
  t.mock.timers.tick(12000)
  assert.equal(leave.mock.callCount(), 0)
  others.set('third', { bot: true })
  bot.checkAlone(g)
  t.mock.timers.tick(9000)
  members.set('listener', { user: { bot: false } })
  bot.checkAlone(g)
  t.mock.timers.tick(2000)
  assert.equal(leave.mock.callCount(), 0)
  members.delete('listener')
  bot.checkAlone(g)
  t.mock.timers.tick(10000)
  assert.equal(leave.mock.callCount(), 1)
})
