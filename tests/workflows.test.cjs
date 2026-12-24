const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { Events, PermissionFlagsBits: P } = require('discord.js')
const { ConsoleBot } = require('../app/service.cjs')
const { assignable } = require('../app/panels.cjs')
const { autoSettings, warningEntry } = require('../app/automation-rules.cjs')
const flush = () => new Promise((resolve) => setImmediate(resolve))

function fixture(t) {
  const sent = [],
    created = [],
    deleted = [],
    events = [],
    timeouts = []
  const id = '1400000000000000011',
    uid = '1400000000000000012'
  const r = { id: 'role', name: '読者', editable: true, permissions: { bitfield: P.SendMessages } }
  const staff = { id: 'staff', name: 'Staff', permissions: { bitfield: P.ManageChannels } }
  const me = { id: 'bot' }
  const g = {
    id,
    name: 'Guild',
    available: true,
    memberCount: 100,
    roles: {
      cache: new Map([
        [r.id, r],
        [staff.id, staff],
      ]),
    },
    members: { me },
  }
  let seq = 0
  function channel(name, type = 0) {
    const ch = {
      guild: g,
      name,
      id: name,
      type,
      viewable: true,
      permissionsFor: () => ({ has: () => true }),
      members: new Map(),
      permissionOverwrites: {
        cache: new Map(),
        edit: async (user, details) => {
          ch.edited = { user, details }
        },
      },
      send: async (data) => {
        const message = { id: String(++seq), ...data, author: me, channelId: name }
        sent.push(message)
        return message
      },
      messages: { edit: async () => {} },
      setName: async (s) => {
        ch.name = s
      },
      delete: async () => {
        deleted.push(ch.id)
        g.channels.cache.delete(ch.id)
      },
    }
    return ch
  }
  const welcome = channel('welcome'),
    logs = channel('logs'),
    lobby = channel('lobby', 2)
  g.channels = {
    cache: new Map([
      [welcome.id, welcome],
      [logs.id, logs],
      [lobby.id, lobby],
    ]),
    create: async (p) => {
      created.push(p)
      const ch = channel(p.name, p.type)
      g.channels.cache.set(ch.id, ch)
      return ch
    },
  }
  const m = {
    id: uid,
    user: { id: uid, username: 'Alice', bot: false },
    guild: g,
    displayName: 'Alice',
    moderatable: true,
    roles: {
      cache: new Map(),
      add: async (role) => m.roles.cache.set(role.id, role),
      remove: async (role) => m.roles.cache.delete(role.id),
    },
    voice: {
      channelId: lobby.id,
      setChannel: async (c) => {
        m.voice.channelId = c.id
        c.members.set(m.id, m)
      },
    },
    timeout: async (ms) => timeouts.push(ms),
  }
  g.members.fetch = async () => m
  const bot = new ConsoleBot((...args) => events.push(args))
  bot.intents = { members: true }
  bot.client = Object.assign(new EventEmitter(), {
    user: me,
    isReady: () => true,
    guilds: { cache: new Map([[id, g]]) },
    destroy: async () => {},
  })
  bot.flows.start(bot.client)
  t.after(() => bot.close())
  const run = (op, p = {}) => bot.run(op, { guild: id, member: uid, ...p })
  const configure = (settings) => run('saveWorkflows', { settings })
  function interaction(message, customId) {
    return {
      isButton: () => true,
      guild: g,
      user: m.user,
      member: m,
      message,
      channelId: message.channelId,
      customId: customId || message.components[0].components[0].custom_id,
      async deferReply(opts) {
        this.deferred = opts
      },
      async editReply(answer) {
        this.answer = answer.content
      },
    }
  }
  return {
    g,
    r,
    m,
    bot,
    run,
    configure,
    interaction,
    sent,
    welcome,
    lobby,
    created,
    deleted,
    events,
    timeouts,
  }
}

test('Member onboarding waits for pending membership, sends templated content, emits metadata only', async (t) => {
  const { bot, configure, m, r, g, sent } = fixture(t)
  await configure({
    role: r.id,
    welcome: 'welcome',
    join: '{name} {user} {server} {count}',
    leave: '退出 {id}',
    logs: 'logs',
    types: ['members', 'roles', 'messages'],
  })
  m.pending = true
  bot.client.emit(Events.GuildMemberAdd, m)
  await flush()
  const notice = sent.find((s) => s.channelId === 'welcome')
  assert.equal(notice.content, 'Alice <@' + m.id + '> Guild 100')
  assert.deepEqual(notice.allowedMentions.parse, [])
  assert.equal(m.roles.cache.size, 0)
  const old = { ...m, roles: { cache: new Map() } }
  m.pending = false
  await bot.flows.updated(old, m)
  assert.equal(m.roles.cache.has(r.id), true)
  await bot.flows.updated({ ...old, pending: false }, m)
  assert.match(sent.at(-1).content, /ロール変更/)
  await bot.flows.message({ id: 'msg', channelId: 'welcome', guild: g, content: 'secret' }, '削除')
  assert.doesNotMatch(sent.at(-1).content, /secret/)
  assert.match(sent.at(-1).content, /msg/)
  const n = sent.length
  await bot.flows.message({ id: 'log', channelId: 'logs', guild: g }, '削除')
  assert.equal(sent.length, n)
  await bot.flows.memberEvent(m, false)
  assert.equal(sent.at(-1).content, '退出 ' + m.id)
  bot.intents.members = false
  await assert.rejects(configure({ role: r.id }), /Intent/)
})

test('Self-roles recheck role flags, channel grants, source message and panel validity every time', async (t) => {
  const { bot, g, m, run, interaction, r, sent, welcome } = fixture(t)
  await run('createPanel', { kind: 'role', channel: 'welcome', content: 'ロール', roles: [r.id] })
  const panel = sent[0]
  const i = interaction(panel)
  await bot.flows.panels.handle(i)
  assert.match(i.answer, /付与/)
  assert.equal(i.deferred.flags, 64)
  assert.equal(m.roles.cache.has(r.id), true)
  await bot.flows.panels.handle(i)
  assert.equal(m.roles.cache.has(r.id), false)
  r.permissions.bitfield = P.Administrator
  await bot.flows.panels.handle(i)
  assert.equal(m.roles.cache.has(r.id), false)
  r.permissions.bitfield = 0n
  welcome.permissionOverwrites.cache.set(r.id, { allow: { bitfield: P.ManageWebhooks } })
  assert.throws(() => assignable(g, r.id))
  welcome.permissionOverwrites.cache.clear()
  await assert.rejects(bot.flows.panels.press({ ...i, message: { ...panel, id: 'foreign' } }))
  const [{ id }] = (await run('workflows')).panels
  await run('disablePanel', { id })
  await assert.rejects(bot.flows.panels.press(i), /停止/)
})

test('Role menus toggle just the selected role, enforce their own allowlist and check permissions again', async (t) => {
  const { bot, g, m, run, interaction, r, sent } = fixture(t)
  const second = { ...r, id: 'second', name: '作業中', permissions: { bitfield: 0n } }
  g.roles.cache.set(second.id, second)
  const extra = { ...r, id: 'not-in-menu', name: '別グループ' }
  g.roles.cache.set(extra.id, extra)
  await run('createPanel', {
    kind: 'role',
    menu: true,
    channel: 'welcome',
    content: '選ぶ',
    roles: [r.id, second.id],
  })
  const control = sent[0].components[0].components[0]
  assert.equal(control.type, 3)
  assert.equal(control.max_values, 1)
  assert.deepEqual(
    control.options.map((o) => o.value),
    [r.id, second.id],
  )
  const i = {
    ...interaction(sent[0]),
    isButton: () => false,
    isStringSelectMenu: () => true,
    values: [second.id],
  }
  await bot.flows.panels.handle(i)
  assert.equal(i.deferred.flags, 64)
  assert.match(i.answer, /作業中.*付与/)
  assert.deepEqual([...m.roles.cache.keys()], [second.id])
  await bot.flows.panels.handle(i)
  assert.match(i.answer, /外しました/)
  assert.equal(m.roles.cache.size, 0)
  for (const values of [[], [extra.id], [r.id, second.id]]) {
    await assert.rejects(bot.flows.panels.press({ ...i, values }))
  }
  await assert.rejects(bot.flows.panels.press(interaction(sent[0], control.custom_id + ':' + r.id)), /形式/)
  second.permissions.bitfield = P.ManageChannels
  await bot.flows.panels.handle(i)
  assert.equal(m.roles.cache.size, 0)
  second.permissions.bitfield = 0n
  const [panel] = (await run('workflows')).panels
  assert.equal(panel.menu, true)
  await run('disablePanel', { id: panel.id })
  await assert.rejects(bot.flows.panels.press(i), /停止/)
})

test('Tickets deny everyone, grant only requester, staff and bot and close read-only', async (t) => {
  const { bot, g, m, created, run, interaction, sent } = fixture(t)
  await run('createPanel', { kind: 'ticket', staff: 'staff', channel: 'welcome', content: '依頼' })
  const i = interaction(sent[0])
  await Promise.all([bot.flows.panels.handle(i), bot.flows.panels.handle(i)])
  assert.equal(created.length, 1)
  const perms = created[0].permissionOverwrites
  assert.equal(perms.length, 4)
  assert.equal(perms[0].id, g.id)
  assert.deepEqual(perms[0].deny, [P.ViewChannel])
  assert.ok(perms.some((row) => row.id === m.id && row.type === 1))
  const close = interaction(sent[1])
  await assert.rejects(bot.flows.panels.press({ ...close, user: { id: 'stranger' } }), /閉じられ/)
  await bot.flows.panels.handle(close)
  assert.equal(g.channels.cache.get(created[0].name).edited.details.SendMessages, false)
  assert.equal((await run('workflows')).tickets.length, 0)
})

test('Warning persistence and timeout cannot silently repeat after permission failure or reset', async (t) => {
  const { run, m, configure, timeouts } = fixture(t)
  await configure({ threshold: 3, minutes: 15 })
  const add = { reason: 'テスト', points: 2, confirmThreshold: 3 }
  await run('warn', add)
  assert.deepEqual(timeouts, [])
  await assert.rejects(run('warn', { ...add, confirmThreshold: 4 }))
  await run('warn', add)
  assert.deepEqual(timeouts, [900000])
  m.communicationDisabledUntilTimestamp = Date.now() + 2000000
  assert.equal((await run('warn', add))[0].timeout, 'retained')
  m.moderatable = false
  assert.equal((await run('warn', add))[0].timeout, 'failed')
  await run('warn', { reason: '確認済み', reset: true })
  const result = await run('warnings')
  assert.equal(result.history[0].total, 0)
  assert.equal(result.history.length, 5)
  assert.throws(() => autoSettings({ minutes: 60000 }))
  assert.throws(() => warningEntry([], { reason: '', points: 1 }))
})

test('Only tracked temporary VCs that remain empty for 10 seconds are deleted', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, lobby, m, g, configure, created, deleted } = fixture(t)
  await configure({ lobby: lobby.id, limit: 4 })
  const state = { guild: g, id: m.id, member: m, channelId: lobby.id, channel: lobby }
  await Promise.all([bot.flows.voice.changed({}, state), bot.flows.voice.changed({}, state)])
  assert.equal(created.length, 1)
  assert.equal(created[0].userLimit, 4)
  const c = g.channels.cache.get(m.voice.channelId)
  c.members.clear()
  bot.flows.voice.inspect(g, c.id)
  t.mock.timers.tick(9000)
  c.members.set('friend', {})
  t.mock.timers.tick(1001)
  await flush()
  assert.equal(deleted.length, 0)
  c.members.clear()
  bot.flows.voice.inspect(g, c.id)
  // The gateway knows this user is present but the member object is unavailable.
  g.voiceStates = { cache: new Map([['guest', { channelId: c.id, member: null }]]) }
  t.mock.timers.tick(10001)
  await flush()
  assert.deepEqual(deleted, [])
  g.voiceStates.cache.clear()
  bot.flows.voice.inspect(g, c.id)
  bot.flows.voice.inspect(g, lobby.id)
  t.mock.timers.tick(10001)
  await flush()
  assert.deepEqual(deleted, [c.id])
})

test('Concurrent ticket requests reserve the last slot and two staff can close a ticket only once', async (t) => {
  const { bot, g, run, created, configure, sent } = fixture(t)
  const panels = bot.flows.panels
  await configure({ logs: 'logs', types: ['actions'] })
  const data = bot.data(g.id)
  data.write(
    'tickets',
    Array.from({ length: 79 }, (_, i) => ({ channel: 'c' + i, user: 'u' + i, staff: 'staff' })),
  )
  const panel = { staff: 'staff' }
  const results = await Promise.allSettled(['nick001', 'nick002'].map((id) => panels.open(g, panel, id)))
  assert.equal(created.length, 1)
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const tickets = (await run('workflows')).tickets
  assert.equal(tickets.length, 80)
  const id = tickets[0].id
  const closed = await Promise.allSettled([panels.close(g, id), panels.close(g, id)])
  assert.equal(closed.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal(sent.filter((item) => item.content.includes('チケット終了')).length, 1)
  assert.equal((await run('workflows')).tickets.length, 79)
})
test('Failed ticket closing can be retried without losing the open ticket', async (t) => {
  const { bot, g, run } = fixture(t)
  const panels = bot.flows.panels
  await panels.open(g, { staff: 'staff' }, 'user001')
  const [{ channel, id }] = (await run('workflows')).tickets
  const target = g.channels.cache.get(channel)
  t.mock.method(
    target.permissionOverwrites,
    'edit',
    async () => {
      throw Error('not ready')
    },
    { times: 1 },
  )
  await assert.rejects(panels.close(g, id), /not ready/)
  assert.equal((await run('workflows')).tickets.length, 1)
  await panels.close(g, id)
  assert.equal((await run('workflows')).tickets.length, 0)
})
test('Two lobby entries cannot exceed the temporary channel cap during channel creation', async (t) => {
  const { bot, g, configure, lobby, m, created, run } = fixture(t)
  await configure({ lobby: lobby.id })
  bot.data(g.id).write(
    'temporary',
    Array.from({ length: 29 }, (_, i) => ({ id: 'c' + i, owner: 'u' + i })),
  )
  const enter = (id) =>
    bot.flows.voice.changed(
      {},
      { guild: g, id, member: { ...m, id, displayName: id }, channelId: lobby.id, channel: lobby },
    )
  const results = await Promise.allSettled([enter('one'), enter('two')])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal(created.length, 1)
  assert.equal((await run('workflows')).temporary.length, 30)
})
test('A transient deletion failure is retried only for the same still empty temporary room', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, g, configure, lobby, m, deleted, run } = fixture(t)
  await configure({ lobby: lobby.id })
  const voice = bot.flows.voice
  await voice.changed({}, { guild: g, id: m.id, member: m, channelId: lobby.id, channel: lobby })
  const ch = g.channels.cache.get(m.voice.channelId)
  ch.members.clear()
  t.mock.method(
    ch,
    'delete',
    async () => {
      throw Object.assign(Error('service unavailable'), { status: 503 })
    },
    { times: 1 },
  )
  voice.inspect(g, ch.id)
  t.mock.timers.tick(10001)
  await flush()
  assert.equal(deleted.length, 0)
  assert.equal(voice.cleanup.size, 1)
  t.mock.timers.tick(30001)
  await flush()
  assert.deepEqual(deleted, [ch.id])
  assert.equal((await run('workflows')).temporary.length, 0)
  assert.equal(voice.cleanup.size, 0)
})
test('Excluding a temporary room cancels pending cleanup and refuses to claim success during deletion', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, g, configure, lobby, m, run } = fixture(t)
  await configure({ lobby: lobby.id })
  const voice = bot.flows.voice
  await voice.changed({}, { guild: g, id: m.id, member: m, channelId: lobby.id, channel: lobby })
  const ch = g.channels.cache.get(m.voice.channelId)
  ch.members.clear()
  voice.inspect(g, ch.id)
  const list = (await run('workflows')).temporary
  await run('releaseTemporary', { id: ch.id })
  assert.equal(voice.cleanup.size, 0)
  bot.data(g.id).write('temporary', list)
  const finish = Promise.withResolvers()
  ch.delete = () => finish.promise
  voice.inspect(g, ch.id)
  t.mock.timers.tick(10001)
  await assert.rejects(run('releaseTemporary', { id: ch.id }), /削除中/)
  finish.resolve()
  await flush()
  assert.equal((await run('workflows')).temporary.length, 0)
})
