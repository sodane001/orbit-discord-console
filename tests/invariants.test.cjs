// Use reproducible inputs to check many layouts, not a live Discord server.
const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { PermissionFlagsBits: P } = require('discord.js')
const { simulate } = require('../app/permissions.cjs')
const { structure, planRestore, restore } = require('../app/structure.cjs')
const { raidPlan, applyRaid, readRule } = require('../app/raid.cjs')
const fixture = require('./guild-fixture.cjs')

function seeded(seed) {
  let state = seed
  return (upper) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor((state / 4294967296) * upper)
  }
}
const options = [
  P.ViewChannel,
  P.SendMessages,
  P.ReadMessageHistory,
  P.ManageChannels,
  P.EmbedLinks,
  P.AttachFiles,
  P.ManageMessages,
  P.SendMessagesInThreads,
  P.CreatePublicThreads,
  P.SendPolls,
  P.UseExternalApps,
]
const bits = (random) => options.reduce((value, bit) => (random(2) ? value | bit : value), 0n)
function overwrite(random, id, type = 0) {
  const allow = bits(random)
  return { id, type, allow: String(allow), deny: String(bits(random) & ~allow) }
}

test('4096 permission projections agree with discord.js for overlapping role and member overrides', (t) => {
  const { g, gid, c } = fixture(t)
  const random = seeded(1254)
  const ids = Array.from({ length: 12 }, (_, i) => String(1500000000000000001n + BigInt(i)))
  const users = Array.from({ length: 32 }, (_, i) => String(1600000000000000001n + BigInt(i)))
  const roleModels = ids.map((id, i) => ({
    id,
    permissions: String(i === 11 ? P.Administrator : bits(random)),
    name: id,
    position: 1,
    managed: false,
    colors: { primary_color: 0, secondary_color: null, tertiary_color: null },
  }))
  for (const def of roleModels) g.roles._add(def)
  const roles = [{ id: gid, permissions: String(g.roles.everyone.permissions.bitfield) }, ...roleModels]
  const channels = Array.from({ length: 128 }, (_, i) => {
    const id = String(1700000000000000001n + BigInt(i))
    const overwrites = [
      overwrite(random, gid),
      ...ids.map((x) => overwrite(random, x)),
      ...users.filter(() => !random(4)).map((x) => overwrite(random, x, 1)),
    ]
    c.channels._add(
      { id, name: id, type: 0, position: i, guild_id: gid, permission_overwrites: overwrites },
      g,
    )
    return { id, name: id, type: 0, overwrites }
  })
  for (const [n, id] of users.entries()) {
    const granted = ids.filter((rid, i) => (i === 11 ? n === 0 : !random(3)))
    const member = g.members._add({
      user: { id, username: id, discriminator: '0000' },
      roles: granted,
      joined_at: new Date().toISOString(),
      mute: false,
      deaf: false,
    })
    const result = simulate({ id: gid, roles, channels }, { id, roles: granted }, P)
    for (const channel of result.channels) {
      const actual = g.channels.cache.get(channel.id).permissionsFor(member)
      const view = actual.has(P.ViewChannel, false)
      assert.equal(channel.view, view)
      assert.equal(channel.history, view && actual.has(P.ReadMessageHistory, false))
      assert.equal(channel.manage, view && actual.has(P.ManageChannels, false))
      assert.equal(channel.send, view && actual.has(P.SendMessages, false))
      assert.equal(!!(BigInt(channel.bits) & P.EmbedLinks), channel.send && actual.has(P.EmbedLinks, false))
    }
  }
})

test('Preserve independent settings through 120 varied raid plans, retries and interrupted changes', async () => {
  const random = seeded(3742)
  for (let n = 0; n < 120; n++) {
    const channels = Array.from({ length: 8 }, (_, i) => ({
      id: String(i),
      name: 'channel ' + i,
      type: i % 2 ? 0 : 5,
      rateLimitPerUser: random(100),
      overwrites: random(2) ? [overwrite(random, 'server')] : [],
    }))
    const state = new Map([['invites', false]])
    for (const ch of channels) {
      state.set('slow' + ch.id, ch.rateLimitPerUser)
      state.set('lock' + ch.id, readRule(ch, 'server'))
    }
    const initial = structuredClone(state)
    const plan = raidPlan(
      { id: 'server', channels },
      { channels: [...channels.map((c) => c.id), '2'], slow: 30, invites: true, lock: true },
      false,
    )
    let saved
    const key = (step) => step.kind + (step.id || '')
    const adapter = {
      get: async (step) => state.get(key(step)),
      save: (value) => {
        saved = structuredClone(value)
      },
      error: (e) => e.message,
      put: async (step, value) => {
        assert.ok(saved.steps.some((s) => key(s) === key(step)))
        state.set(key(step), value)
        if (!random(5)) throw Error('reply lost')
      },
    }
    await applyRaid(plan, adapter)
    for (const ch of channels) assert.equal(state.get('slow' + ch.id), Math.max(30, ch.rateLimitPerUser))
    assert.equal(state.get('invites'), true)
    for (let retry = 0; retry < 3 && saved; retry++) await applyRaid(saved, adapter, true)
    assert.equal(saved, null)
    assert.deepEqual(state, initial)
  }
})

test('Structural restores remain idempotent through 100 deletion and recreation cycles', async () => {
  const random = seeded(224)
  let id = 0
  const next = () => String(++id)
  const guild = { id: 'server', roles: [], channels: [] }
  for (let i = 0; i < 6; i++)
    guild.roles.push({
      id: next(),
      name: 'role' + i,
      editable: true,
      permissions: String(bits(random)),
      position: i,
    })
  for (let i = 0; i < 10; i++)
    guild.channels.push({
      id: next(),
      name: 'room' + i,
      type: i < 2 ? 4 : i % 2 ? 0 : 2,
      parent: i < 2 ? undefined : guild.channels[i % 2].id,
      position: i,
      overwrites: guild.roles.map((r) => overwrite(random, r.id)),
    })
  const original = structure(guild)
  const mapping = {}
  function edit(collection, key, fields) {
    const target = collection.find((r) => r.id === key)
    if (target) Object.assign(target, fields)
    else collection.push({ id: (key = next()), ...fields })
    return key
  }
  const adapter = {
    remember: (stored) => assert.ok(Object.keys(stored).length),
    error: (e) => e.message,
    role: (key, fields) => edit(guild.roles, key, { editable: true, ...fields }),
    channel: (key, type, fields) => edit(guild.channels, key, { type, ...fields }),
    roles: (rows) => rows.forEach(({ role, position }) => edit(guild.roles, role, { position })),
    channels: (rows) => rows.forEach(({ channel, position }) => edit(guild.channels, channel, { position })),
  }
  for (let i = 0; i < 100; i++) {
    const [removed] = guild.roles.splice(random(guild.roles.length), 1)
    guild.channels.splice(random(guild.channels.length), 1)
    for (const ch of guild.channels) {
      ch.overwrites = ch.overwrites.filter((o) => o.id !== removed.id)
      if (!guild.channels.some((c) => c.id === ch.parent)) ch.parent = null
      if (!random(4)) ch.name = 'edited'
    }
    const report = await restore(original, structure(guild), mapping, adapter)
    assert.deepEqual(report.failed, [])
    assert.deepEqual(report.skipped, [])
    assert.deepEqual(planRestore(original, structure(guild), mapping).actions, [])
    assert.equal(guild.roles.length, 6)
    assert.equal(guild.channels.length, 10)
    for (const ch of guild.channels)
      for (const o of ch.overwrites) assert.ok(guild.roles.some((r) => r.id === o.id))
  }
})

test('Calendar recurrences preserve scheduled wall times over leap days and daylight-saving changes', () => {
  const check = () => {
    const assert = require('node:assert/strict')
    const { nextDate, scheduleItem } = require('./app/posts.cjs')
    for (const repeat of ['daily', 'weekly']) {
      const first = new Date(2024, 0, 1, 2, 30)
      const item = scheduleItem(
        { at: first.getTime(), post: { content: 'test' }, repeat },
        'id',
        first.getTime() - 1,
      )
      for (let n = 1; n <= 850; n++) {
        const day = new Date(2024, 0, 1 + n * (repeat === 'weekly' ? 7 : 1), 2, 30)
        const next = nextDate(item, item.at)
        assert.equal(next, day.getTime())
        assert.ok(next > item.at)
        item.at = next
      }
    }
  }
  for (const TZ of ['Asia/Tokyo', 'America/New_York', 'Europe/Berlin', 'Australia/Lord_Howe']) {
    const result = spawnSync(process.execPath, ['-e', '(' + check.toString() + ')()'], {
      cwd: require('node:path').join(__dirname, '..'),
      env: { ...process.env, TZ },
      encoding: 'utf8',
      windowsHide: true,
    })
    assert.equal(result.status, 0, TZ + ' ' + result.stderr)
  }
})
