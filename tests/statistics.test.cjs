const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { Events } = require('discord.js')
const { Store } = require('../app/store.cjs')
const { Statistics, dates } = require('../app/statistics.cjs')

function setup({ store = new Store(), id = 'bot', members = true } = {}) {
  const g = { id: 'g', available: true, memberCount: 13, voiceStates: { cache: new Map() } }
  const client = Object.assign(new EventEmitter(), {
    user: { id },
    isReady: () => true,
    guilds: { cache: new Map([[g.id, g]]) },
  })
  const errors = []
  const bot = {
    intents: { members },
    data: (guild) => store.scope(id, guild),
    emit: (...args) => errors.push(args),
  }
  let now = new Date(2024, 1, 29, 23, 59).getTime()
  const stats = new Statistics(bot, () => now)
  stats.start(client)
  const message = { guild: g, author: { id: 'sensitive-id', bot: false }, content: 'sensitive content' }
  return {
    store,
    g,
    client,
    bot,
    errors,
    stats,
    message,
    setDate: (d) => {
      now = d.getTime()
    },
  }
}
test('Only aggregate values are persisted. Filter bot, system and webhook traffic and count VC arrivals, not moves', () => {
  const { store, stats, client, g, message } = setup()
  try {
    for (const overrides of [
      { author: { bot: true } },
      { system: true },
      { webhookId: 'hook' },
      { guild: null },
      {},
    ])
      client.emit(Events.MessageCreate, { ...message, ...overrides })
    client.emit(Events.GuildMemberAdd, { guild: g })
    client.emit(Events.GuildMemberRemove, { guild: g })
    for (const [id, from, to, bot] of [
      ['h', null, 'a', false],
      ['h', 'a', 'b', false],
      ['s', null, 'a', true],
      ['h', 'b', null, false],
    ]) {
      const next = { guild: g, id, channelId: to, member: { user: { bot } } }
      g.voiceStates.cache.set(id, next)
      client.emit(Events.VoiceStateUpdate, { channelId: from }, next)
    }
    const day = stats.report(g).days.at(-1)
    assert.deepEqual(day, {
      date: '2024-02-29',
      members: 13,
      messages: 1,
      visits: 1,
      peak: 2,
      joins: 1,
      leaves: 1,
    })
    stats.stop()
    assert.equal(client.listenerCount(Events.MessageCreate), 0)
    assert.doesNotMatch(JSON.stringify([...store.cache]), /sensitive/)
    const restarted = setup({ store })
    assert.deepEqual(restarted.stats.report(restarted.g).days.at(-1), day)
    restarted.stats.stop()
    const second = setup({ store, id: 'other' })
    assert.equal(second.stats.report(second.g).days.at(-1).messages, 0)
    second.stats.stop()
  } finally {
    stats.stop()
  }
})
test('Local calendar, missing days, disabled member events and retention across month and leap day', () => {
  const { stats, client, g, message, setDate, bot } = setup({ members: false })
  try {
    client.emit(Events.MessageCreate, message)
    setDate(new Date(2024, 2, 2, 1))
    g.memberCount = 14
    const days = stats.report(g).days
    assert.equal(days.length, 30)
    assert.equal(days.at(-3).messages, 1)
    assert.deepEqual(days.at(-2), { date: '2024-03-01' })
    assert.equal(days.at(-1).members, 14)
    assert.equal(days.at(-1).joins, null)
    setDate(new Date(2024, 3, 1))
    stats.report(g)
    stats.flush()
    assert.deepEqual(Object.keys(bot.data(g.id).read('statistics')), ['2024-04-01'])
    assert.equal(dates(new Date(2025, 0, 1)).at(-2), '2024-12-31')
  } finally {
    stats.stop()
  }
})
test('Unresolved voice events use the user cache without treating unknown or bot IDs as human visits', (t) => {
  const { stats, g, client } = setup()
  t.after(() => stats.stop())
  client.users = {
    cache: new Map([
      ['person', { bot: false }],
      ['otherBot', { bot: true }],
    ]),
  }
  for (const id of ['person', 'otherBot', 'unknown', 'bot']) {
    const next = { guild: g, id, channelId: 'lounge', member: null }
    g.voiceStates.cache.set(id, next)
    client.emit(Events.VoiceStateUpdate, { channelId: null }, next)
  }
  const day = stats.report(g).days.at(-1)
  assert.equal(day.visits, 1)
  assert.equal(day.peak, 4)
})
test('A temporary failure is retried after one minute in a quiet guild and closing clears the retry', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { stats, g, client, store, bot, message, errors } = setup()
  t.after(() => stats.stop())
  const original = store.write
  store.write = () => {
    throw Error('disk')
  }
  client.emit(Events.MessageCreate, message)
  t.mock.timers.tick(15001)
  assert.equal(errors.length, 1)
  store.write = original
  t.mock.timers.tick(60001)
  assert.equal(bot.data(g.id).read('statistics', {})['2024-02-29']?.messages, 1)
  assert.equal(stats.report(g).problem, false)
  store.write = () => {
    throw Error('disk')
  }
  client.emit(Events.MessageCreate, message)
  t.mock.timers.tick(15001)
  stats.stop()
  store.write = original
  t.mock.timers.tick(60001)
  assert.equal(bot.data(g.id).read('statistics', {})['2024-02-29'].messages, 1)
})
test('A write failure can recover without losing counts or flooding notifications', () => {
  const { store, stats, g, client, message, errors, bot } = setup()
  const write = store.write
  try {
    store.write = () => {
      throw Error('disk')
    }
    client.emit(Events.MessageCreate, message)
    stats.flush()
    stats.flush()
    assert.equal(errors.length, 1)
    assert.ok(stats.report(g).problem)
    store.write = write
    stats.flush()
    assert.equal(stats.report(g).problem, false)
    assert.equal(bot.data(g.id).read('statistics')['2024-02-29'].messages, 1)
  } finally {
    stats.stop()
  }
})
