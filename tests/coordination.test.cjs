const test = require('node:test')
const assert = require('node:assert/strict')
const { Accounts } = require('../app/accounts.cjs')
const { Store } = require('../app/store.cjs')
const { Events } = require('discord.js')
const { mockGateway, accounts, gid, cid, roleId } = require('./mock-gateway.cjs')

async function pair(t) {
  const gateway = mockGateway()
  const events = []
  const manager = new Accounts({ store: new Store(), emit: (...args) => events.push(args) })
  t.after(() => {
    manager.closeAll()
    gateway.reset()
  })
  const [first, second] = Object.values(accounts)
  for (const token of Object.keys(accounts)) await manager.connect({ token, members: true })
  const bot = (id) => manager.sessions.get(id).bot
  const run = (id, op, p = {}) => bot(id).run(op, { guild: gid, ...p })
  return { gateway, events, manager, first, second, bot, run }
}

test('Another connected Bot cannot give ticket staff roles to everyone through either self-service or automatic assignment', async (t) => {
  const { first, second, bot, run, gateway } = await pair(t)
  const ticket = { channel: cid, content: '受付', kind: 'ticket', staff: roleId }
  const self = { channel: cid, content: 'ロール', kind: 'role', roles: [roleId] }
  await run(first, 'saveWorkflows', { settings: { role: roleId } })
  await assert.rejects(run(second, 'createPanel', ticket), /自動付与/)
  assert.deepEqual(gateway.requests, [])
  await run(first, 'saveWorkflows', { settings: {} })
  await run(first, 'createPanel', self)
  await assert.rejects(run(second, 'createPanel', ticket), /ロール選択/)
  const posted = (await run(first, 'workflows')).panels[0]
  await run(first, 'disablePanel', { id: posted.id })
  await run(second, 'createPanel', ticket)
  assert.deepEqual((await run(first, 'workflows')).usage.staff, [roleId])
  await assert.rejects(run(first, 'saveWorkflows', { settings: { role: roleId } }), /担当ロール/)
  await assert.rejects(run(first, 'createPanel', self), /担当ロール/)
  const panel = (await run(second, 'workflows')).panels[0]
  bot(second)
    .data(gid)
    .write('tickets', [{ channel: cid, staff: roleId }])
  await run(second, 'disablePanel', { id: panel.id })
  await assert.rejects(run(first, 'createPanel', self), /担当ロール/)
  bot(second).data(gid).write('tickets', [])
  await run(first, 'createPanel', self)
})

test('The Discord client serializes a role menu and shares its approved IDs with the other Bot', async (t) => {
  const { first, second, run, gateway } = await pair(t)
  await run(first, 'createPanel', {
    kind: 'role',
    menu: true,
    content: 'ロール',
    channel: cid,
    roles: [roleId],
  })
  const [req] = gateway.requests
  assert.equal(req.bot, first)
  const control = JSON.parse(JSON.stringify(req.body)).components[0].components[0]
  assert.equal(control.type, 3)
  assert.ok(control.custom_id.startsWith('orbit:role:'))
  assert.ok(control.custom_id.length < 100)
  assert.deepEqual(control.options, [{ label: '参加者', value: roleId }])
  assert.deepEqual((await run(second, 'workflows')).usage.publicRoles, [roleId])
  await assert.rejects(
    run(second, 'createPanel', { kind: 'ticket', staff: roleId, channel: cid, content: '質問' }),
    /ロール選択/,
  )
})

test('Activating a bot refreshes guild cache and content permissions and ignores events from old sessions', async (t) => {
  const { first, second, bot, manager, events } = await pair(t)
  const client = bot(first).client
  const g = client.guilds.cache.get(gid)
  g.name = 'Changed'
  bot(first).intents.history = true
  const next = manager.activate(first)
  assert.equal(next.guilds[0].name, 'Changed')
  assert.equal(next.historyContent, true)
  g.available = false
  client.emit(Events.GuildUnavailable, g)
  assert.deepEqual(events.at(-1), ['guilds', []])
  g.available = true
  client.emit(Events.GuildAvailable, g)
  assert.equal(events.at(-1)[1][0].id, gid)
  manager.activate(second)
  manager.close(first)
  const before = events.length
  client.emit(Events.GuildDelete, g)
  assert.equal(events.length, before)
})

test('Guild interruption cancels the auto-leave countdown and recovery starts a full grace period', async (t) => {
  const { first, bot } = await pair(t)
  const instance = bot(first)
  const client = instance.client
  const g = client.guilds.cache.get(gid)
  const id = 'voice'
  g.channels.cache.set(id, { id, members: new Map([[first, g.members.me]]) })
  const room = { settings: { seconds: 10 }, channel: id }
  instance.voices.set(gid, room)
  const leave = t.mock.method(instance, 'leave', () => instance.voices.delete(gid))
  t.mock.timers.enable({ apis: ['setTimeout'] })
  instance.checkAlone(g)
  t.mock.timers.tick(9000)
  g.available = false
  client.emit(Events.GuildUnavailable, g)
  t.mock.timers.tick(3000)
  assert.equal(leave.mock.callCount(), 0)
  g.available = true
  client.emit(Events.GuildAvailable, g)
  t.mock.timers.tick(9000)
  assert.equal(leave.mock.callCount(), 0)
  t.mock.timers.tick(1000)
  assert.equal(leave.mock.callCount(), 1)
})
