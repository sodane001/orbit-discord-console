// Bounded, local-only endurance exercise. All Discord I/O stays inside mock-gateway.cjs.
// Example: npm.cmd run test:soak -- --seconds=300
const assert = require('node:assert/strict')
const { setTimeout: delay, setImmediate: nextTurn } = require('node:timers/promises')
const { Events } = require('discord.js')
const { Store } = require('../app/store.cjs')
const { Accounts } = require('../app/accounts.cjs')
const { mockGateway, accounts: tokens, gid, cid, vid } = require('./mock-gateway.cjs')
const start = Date.now()
const argument = (name) =>
  process.argv
    .slice(2)
    .find((t) => t.startsWith('--' + name + '='))
    ?.split('=')[1]
const until = argument('until')
  ? Date.parse(argument('until'))
  : start + Number(argument('seconds') || 90) * 1000
if (!Number.isFinite(until) || until - start < 20000 || until - start > 86400000)
  throw Error('Specify a test duration between 20 seconds and 24 hours')
const ids = Object.values(tokens)
const clientToken = (id) => Object.keys(tokens).find((key) => tokens[key] === id)
const gateway = mockGateway()
const errors = []
const store = new Store()
const manager = new Accounts({
  store,
  emit: (event, text) => {
    if (event === 'error') errors.push(text)
  },
})
const totals = { cycles: 0, switches: 0, posts: 0, messages: 0, logs: 0, reconnects: 0 }
const records = new Map(ids.map((id) => [id, { expected: 0, day: null }]))
const pending = new Map()
const action = (id, op, p = {}) => manager.sessions.get(id).bot.run(op, { guild: gid, ...p })
const report = (state) => {
  global.gc?.()
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      state,
      seconds: Math.round((Date.now() - start) / 1000),
      ...totals,
      outstanding: pending.size,
      errors: errors.length,
      heapMB: Math.round(process.memoryUsage().heapUsed / 1048576),
      rssMB: Math.round(process.memoryUsage().rss / 1048576),
    }),
  )
}
async function connect(id) {
  await manager.connect({ token: clientToken(id), members: true, content: true })
  const data = await action(id, 'workflows')
  if (!data.options.logs) await action(id, 'saveWorkflows', { settings: { logs: cid, types: ['messages'] } })
  assert.equal((await action(id, 'workflows')).options.logs, cid)
}
async function schedule() {
  for (const id of ids) {
    const content = id + '-' + totals.cycles
    const jobs = await action(id, 'schedule', {
      channel: cid,
      at: Date.now() + 1200,
      repeat: 'once',
      post: { content, title: '動作確認', description: 'ローカルテスト' },
    })
    const job = jobs.find((s) => s.post.content === content)
    assert.ok(job)
    pending.set(content, { id, job: job.id, at: job.at })
  }
  totals.cycles++
}
async function collect() {
  await nextTurn()
  for (const { bot, body, url, method } of gateway.requests.splice(0)) {
    assert.equal(method, 'POST')
    assert.equal(url, '/channels/' + cid + '/messages')
    if (body.content.startsWith('**Orbit**')) {
      assert.ok(body.content.includes(vid))
      assert.ok(!body.content.includes('body-should-not-be-logged'))
      totals.logs++
      continue
    }
    const item = pending.get(body.content)
    assert.ok(item, 'Duplicate or unexpected post: ' + body.content)
    assert.equal(item.id, bot)
    assert.ok(Date.now() >= item.at)
    assert.equal(body.enforce_nonce, true)
    assert.equal(body.embeds[0].title, '動作確認')
    const jobs = await action(bot, 'schedules')
    assert.equal(jobs.find((s) => s.id === item.job)?.state, 'sent')
    await action(bot, 'dropSchedule', { id: item.job })
    pending.delete(body.content)
    totals.posts++
  }
  for (const item of pending.values())
    assert.ok(Date.now() - item.at < 45000, 'Scheduled post delayed more than 45 seconds')
  assert.deepEqual(errors, [])
}
async function step(i) {
  const id = ids[i % ids.length]
  manager.activate(id)
  totals.switches++
  const bot = manager.current
  const record = records.get(id)
  const g = bot.client.guilds.cache.get(gid)
  const date = new Date().toDateString()
  if (date !== record.day) {
    record.expected = 0
    record.day = date
  }
  const author = { id: '1390000000000000020', username: 'Tester', bot: false }
  const message = {
    author,
    guild: g,
    guildId: gid,
    channelId: vid,
    content: 'body-should-not-be-logged',
    id: String(1400000000000000100n + BigInt(i)),
  }
  for (let n = 0; n < 5; n++) bot.client.emit(Events.MessageCreate, message)
  totals.messages += 5
  record.expected += 5
  bot.client.emit(Events.MessageCreate, { ...message, author: { ...author, bot: true } })
  bot.client.emit(Events.MessageDelete, message)
  const stats = await action(id, 'statistics')
  assert.equal(stats.days.at(-1).messages, record.expected)
  assert.equal(stats.days.length, 30)
  await action(id, 'draft', { channel: cid, text: 'draft-' + id })
  const library = await action(id, 'postLibrary')
  assert.equal(library.drafts[cid], 'draft-' + id)
  assert.equal((await action(id, 'snapshot')).id, gid)
  await collect()
  assert.equal(totals.logs, totals.switches)
}
async function run() {
  for (const id of ids) await connect(id)
  report('start')
  let nextSchedule = start,
    nextLog = start + 60000,
    nextReconnect = start + 300000,
    stepNo = 0
  while (Date.now() < until) {
    const now = Date.now()
    if (now >= nextSchedule && until - now > 18000 && !pending.size) {
      await schedule()
      nextSchedule = now + 60000
    }
    await step(stepNo++)
    if (now >= nextReconnect && !pending.size) {
      const id = ids[totals.reconnects % ids.length]
      manager.close(id)
      assert.equal(gateway.sessions.size, 1)
      await connect(id)
      assert.equal(gateway.sessions.size, 2)
      assert.equal((await action(id, 'postLibrary')).drafts[cid], 'draft-' + id)
      totals.reconnects++
      nextReconnect = now + 300000
    }
    if (now >= nextLog) {
      report('ok')
      nextLog = now + 60000
    }
    await delay(Math.max(1, Math.min(2000, until - Date.now())))
  }
  await collect()
  assert.equal(pending.size, 0)
  assert.ok(totals.cycles > 0)
  assert.equal(totals.posts, totals.cycles * 2)
  manager.closeAll()
  assert.equal(gateway.sessions.size, 0)
  assert.equal(manager.list().length, 0)
  report('passed')
}
run()
  .catch((e) => {
    report('failed')
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => {
    manager.closeAll()
    gateway.reset()
  })
