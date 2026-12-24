const assert = require('node:assert/strict')
const test = require('node:test')
const { ConsoleBot } = require('../app/service.cjs')
const { postPayload, nextDate, scheduleItem } = require('../app/posts.cjs')
const { bulkDelete } = require('../app/publisher.cjs')
function world(t) {
  const sent = [],
    events = []
  const ch = {
    id: '2000000000000000001',
    viewable: true,
    isThread: () => false,
    isTextBased: () => true,
    isVoiceBased: () => false,
    permissionsFor: () => ({ has: () => true }),
    send: async (data) => sent.push(data),
  }
  const g = {
    id: '1000000000000000001',
    available: true,
    channels: { cache: new Map([[ch.id, ch]]) },
    members: { me: {} },
  }
  const bot = new ConsoleBot((...args) => events.push(args))
  bot.client = {
    isReady: () => true,
    user: { id: 'bot' },
    guilds: { cache: new Map([[g.id, g]]) },
    destroy: async () => {},
  }
  bot.publisher.start()
  t.after(() => bot.close())
  const run = (op, p = {}) => bot.run(op, { guild: g.id, channel: ch.id, ...p })
  return { bot, run, ch, g, sent, events, tick: (time) => bot.publisher.tick(time) }
}
const post = {
  content: '@everyone',
  title: 'タイトル',
  description: 'カード',
  image: 'https://cdn.discordapp.com/x.jpg',
  label: 'リンク',
  url: 'https://example.org',
  color: '#ef2356',
}
test('Embed and link payloads never enable mentions, file paths or arbitrary components', () => {
  const data = postPayload({ ...post, file: 'C:/secret', allowedMentions: { parse: ['everyone'] } })
  assert.deepEqual(data.allowedMentions.parse, [])
  assert.equal(data.embeds[0].color, 0xef2356)
  assert.equal(data.components[0].components[0].style, 5)
  assert.equal(data.files, undefined)
  for (const v of [
    { image: 'file:///c:/secret' },
    { url: 'javascript:alert(1)' },
    { url: 'https://name:pass@example.com' },
    { title: 'x'.repeat(257) },
    { label: '' },
    { description: 'x'.repeat(4050), footer: 'a'.repeat(2000) },
  ])
    assert.throws(() => postPayload({ ...post, ...v }))
  assert.throws(() => postPayload({}))
})
test('Drafts survive reload, never cross channels and are cleared after sending', async (t) => {
  const { run, bot, ch, g } = world(t)
  await run('draft', { text: 'hello' })
  assert.equal((await run('postLibrary')).drafts[ch.id], 'hello')
  bot.publisher.stop()
  assert.equal(bot.data(g.id).read('drafts')[ch.id], 'hello')
  await run('draft', { text: '' })
  assert.deepEqual((await run('postLibrary')).drafts, {})
  await assert.rejects(run('draft', { channel: 'missing', text: 'x' }))
  assert.deepEqual(await run('favorite', { enabled: true }), [ch.id])
  const items = await run('saveTemplate', { name: 'お知らせ', post })
  assert.equal(items[0].post.title, post.title)
  assert.deepEqual(await run('dropTemplate', { id: items[0].id }), [])
})
test('Local drafts survive an unavailable guild or a temporary gateway outage while sends stay blocked', async (t) => {
  const { run, bot, ch, g, sent } = world(t)
  g.available = false
  await run('draft', { text: '切断中' })
  await assert.rejects(run('sendPost', { post }))
  bot.client.isReady = () => false
  await run('draft', { text: '再接続待ち' })
  await assert.rejects(run('draft', { text: 'bad', guild: 'other' }))
  await assert.rejects(run('draft', { text: 'bad', channel: 'unknown' }))
  await assert.rejects(run('sendPost', { post }))
  g.available = true
  bot.client.isReady = () => true
  assert.equal((await run('postLibrary')).drafts[ch.id], '再接続待ち')
  assert.deepEqual(sent, [])
})
test('Scheduling validates time and preserves local hour and weekday after missed occurrences', () => {
  assert.throws(() => scheduleItem({ post, at: Date.now() - 1, repeat: 'once' }, 'id'))
  const date = new Date(2030, 1, 1, 15, 45)
  const item = scheduleItem({ post, at: +date, repeat: 'weekly' }, 'id', +date - 10000)
  const next = new Date(nextDate(item, +date + 17 * 86400000))
  assert.equal(next.getDate(), 22)
  assert.equal(next.getDay(), date.getDay())
  assert.equal(next.getHours(), 15)
  assert.equal(next.getMinutes(), 45)
})
test('A scheduled message is claimed once; pause, failure, late delivery and ambiguous restart handled safely', async (t) => {
  const { run, bot, ch, g, sent, tick } = world(t)
  const at = Date.now() + 5000
  const [first] = await run('schedule', { post, at, repeat: 'once' })
  const [second] = await run('schedule', { post, at, repeat: 'daily' })
  await run('pauseSchedule', { id: second.id })
  await Promise.all([tick(at), tick(at), tick(at)])
  await tick(at + 1000)
  assert.equal(sent.length, 1)
  assert.ok(sent[0].enforceNonce && sent[0].nonce.length <= 25)
  assert.equal((await run('schedules')).find((j) => j.id === first.id).state, 'sent')
  await run('pauseSchedule', { id: second.id })
  await tick(at + 610000)
  assert.equal(sent.length, 1)
  let job = (await run('schedules'))[0]
  assert.equal(job.last.state, 'missed')
  assert.ok(job.at > at + 610000)
  ch.send = async () => {
    throw Error('failed')
  }
  await tick(job.at)
  assert.equal((await run('schedules'))[0].state, 'failed')
  bot.data(g.id).write('schedules', [{ ...job, state: 'sending' }])
  bot.publisher.stop()
  bot.publisher.start()
  assert.equal((await run('schedules'))[0].state, 'unknown')
  assert.equal(sent.length, 1)
})
test('Editing and cancelling another schedule while Discord is slow is not overwritten', async (t) => {
  const { run, ch, sent, tick } = world(t)
  const at = Date.now() + 5000
  const [x] = await run('schedule', { at, post, repeat: 'daily' })
  const [y] = await run('schedule', { at, post, repeat: 'once' })
  let release
  ch.send = async (data) => {
    sent.push(data)
    await new Promise((resolve) => {
      release = resolve
    })
  }
  const task = tick(at)
  await run('dropSchedule', { id: x.id })
  await assert.rejects(run('dropSchedule', { id: y.id }), /送信中/)
  release()
  await task
  assert.equal(sent.length, 1)
  assert.equal((await run('schedules')).length, 1)
})
test('A stale completion after a reconnect cannot overwrite a rescheduled post', async (t) => {
  const { bot, run, ch, g, tick } = world(t)
  const at = Date.now() + 5000
  const [first] = await run('schedule', { at, post, repeat: 'once' })
  const finish = Promise.withResolvers()
  ch.send = () => finish.promise
  const old = tick(at)
  const data = bot.data(g.id)
  assert.equal(data.read('schedules')[0].state, 'sending')
  // A new session with the same bot and guild recovers a sending item,
  // then the user edits the recovered item before the old request settles.
  const edited = scheduleItem({ ...first, at: at + 86400000, post: { content: '明日に変更' } }, first.id)
  data.write('schedules', [edited])
  finish.resolve()
  await old
  assert.deepEqual(data.read('schedules'), [edited])
})
test('A storage failure after send recovers as unknown on the next tick without replay', async (t) => {
  const { bot, run, sent, tick } = world(t)
  const at = Date.now() + 5000
  await run('schedule', { at, post, repeat: 'once' })
  const write = bot.store.write.bind(bot.store)
  t.mock.method(bot.store, 'write', (key, value) => {
    if (value[0]?.state === 'sent') throw Error('no space')
    return write(key, value)
  })
  await tick(at)
  assert.equal((await run('schedules'))[0].state, 'sending')
  await tick(at + 15000)
  assert.equal((await run('schedules'))[0].state, 'unknown')
  assert.equal(sent.length, 1)
})
test('A queue delay beyond ten minutes skips the next expired message', async (t) => {
  const { ch, run, sent, tick } = world(t)
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const at = now + 5000
  const [later] = await run('schedule', { at, post, repeat: 'once' })
  await run('schedule', { at, post, repeat: 'once' })
  ch.send = async (data) => {
    sent.push(data)
    now += 601000
  }
  now = at
  await tick()
  assert.equal(sent.length, 1)
  assert.equal((await run('schedules')).find((item) => item.id === later.id).state, 'missed')
})
test('Bulk delete uses a single Discord bulk request for recent items and reports partial failures on older ones', async (t) => {
  const { ch, g } = world(t)
  const requests = []
  const id = (ms) => String(BigInt(Date.now() - ms - 1420070400000) * 4194304n)
  const ids = [id(10000), id(20000), id(20 * 86400000), id(30 * 86400000)]
  const api = {
    post: async (url, x) => requests.push(x.body.messages),
    delete: async (url) => {
      requests.push(url)
      if (url.endsWith(ids[3])) throw Error('missing')
    },
  }
  const result = await bulkDelete(api, g, { channel: ch.id, ids })
  assert.deepEqual(result.done, ids.slice(0, 3))
  assert.deepEqual(result.failed, [ids[3]])
  assert.deepEqual(requests[0], ids.slice(0, 2))
  assert.equal(requests.length, 3)
  await assert.rejects(bulkDelete(api, g, { channel: ch.id, ids: [ids[0], ids[0]] }))
  ch.archived = true
  await assert.rejects(bulkDelete(api, g, { channel: ch.id, ids }))
})
