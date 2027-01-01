const test = require('node:test')
const assert = require('node:assert/strict')
const { PermissionFlagsBits: P } = require('discord.js')
const { simulate } = require('../app/permissions.cjs')
const { verifyUndo, changeSet } = require('../app/journal.cjs')
const { raidPlan, applyRaid, readRule } = require('../app/raid.cjs')
const { structure, restore, planRestore } = require('../app/structure.cjs')

function server() {
  const role = (id, perms, editable = true) => ({
    id,
    name: id,
    permissions: String(perms),
    editable,
    position: 1,
  })
  const rule = (id, allow, deny, type = 0) => ({ id, allow: String(allow), deny: String(deny), type })
  return {
    id: 'guild',
    ownerId: 'owner',
    roles: [
      role('guild', P.ViewChannel | P.ReadMessageHistory | P.AttachFiles),
      role('a', P.SendMessages | P.Speak),
      role('b', P.Connect),
      role('admin', P.Administrator, false),
    ],
    channels: [
      { id: 'cat', type: 4, name: 'カテゴリ', overwrites: [], position: 1 },
      {
        id: 'general',
        type: 0,
        parent: 'cat',
        name: '一般',
        position: 1,
        rateLimitPerUser: 5,
        overwrites: [
          rule('a', 0, P.SendMessages),
          rule('b', P.SendMessages, 0),
          rule('guild', P.ManageMessages, P.SendMessages),
          rule('person', 0, P.SendMessages, 1),
        ],
      },
      {
        id: 'private',
        type: 0,
        name: '個室',
        rateLimitPerUser: 120,
        overwrites: [rule('guild', 0, P.ViewChannel)],
      },
      { id: 'voice', type: 2, name: 'VC', overwrites: [] },
    ],
  }
}
test('Permission order: everyone, merged role overwrites, member, implicit checks, administrator, timeout', () => {
  const g = server()
  const read = (id, roles, until) => simulate(g, { id, roles, until }, P, 200)
  const out = read('guest', ['a', 'b'])
  assert.equal(out.channels[1].send, true)
  assert.equal(out.channels[2].bits, '0')
  assert.ok(out.channels[3].speak)
  assert.equal(read('guest', ['a']).channels[3].speak, false)
  const first = read('person', ['b', 'a']).channels[1]
  assert.equal(first.send, false)
  assert.equal(BigInt(first.bits) & P.AttachFiles, 0n)
  assert.ok(read('owner', []).channels.every((c) => c.manage && c.view))
  assert.ok(read('person', ['admin']).channels.every((c) => c.manage && c.send))
  const timed = read('guest', ['b', 'a'], 201)
  assert.ok(timed.channels[1].history && !timed.channels[1].send)
  assert.equal(timed.channels[2].view, false)
})
test('Project category visibility through a child, skip unavailable channels and account for an existing VC connection', () => {
  const g = server()
  g.channels[0].overwrites = [{ type: 0, id: g.id, allow: '0', deny: String(P.ViewChannel) }]
  g.channels[2].viewable = false
  g.channels[3].overwrites = [{ type: 0, id: g.id, allow: '0', deny: String(P.ViewChannel | P.Connect) }]
  const user = { id: 'visitor', roles: ['b'], voice: 'voice' }
  const result = simulate(g, user, P)
  assert.equal(result.unavailable, 1)
  assert.ok(result.channels[0].view)
  assert.ok(result.channels[2].view)
  assert.equal(result.channels[2].connect, false)
  assert.equal(result.channels[2].speak, false)
  user.voice = null
  assert.equal(simulate(g, user, P).channels[2].view, false)
})
test('Backup recreate order and remapping preserve grants, unrelated channels and stable retries', async () => {
  const g = server()
  const target = structure(g)
  g.roles = g.roles.filter((r) => r.id !== 'a')
  g.channels = g.channels.filter((c) => c.id !== 'cat' && c.id !== 'general')
  g.channels.push({ id: 'untouched', type: 0, name: '追加したもの', overwrites: [] })
  const mapping = {},
    calls = []
  const adapter = {
    error: (e) => e.message,
    remember() {},
    role(id, data) {
      calls.push('role')
      g.roles.push({ ...data, id: 'a2', editable: true, position: 1 })
      return 'a2'
    },
    channel(id, type, data) {
      calls.push(type)
      const next = type === 4 ? 'cat2' : 'general2'
      g.channels.push({ ...data, id: next, type, position: 1 })
      return next
    },
    roles() {},
    channels() {},
  }
  const result = await restore(target, structure(g), mapping, adapter)
  assert.deepEqual(calls, ['role', 4, 0])
  assert.deepEqual(result.failed, [])
  assert.ok(g.channels.some((c) => c.id === 'untouched'))
  assert.equal(g.channels.at(-1).parent, 'cat2')
  assert.equal(g.channels.at(-1).overwrites.find((x) => x.id === 'a2').deny, String(P.SendMessages))
  assert.equal(g.channels.at(-1).overwrites.find((x) => x.id === 'person').type, 1)
  assert.deepEqual(planRestore(target, structure(g), mapping).actions, [])
  g.channels.at(-1).viewable = false
  assert.equal(planRestore(target, structure(g), mapping).actions.length, 0)
  assert.throws(() => planRestore(target, { guild: 'other' }))
})
test('Restore judges role editability by the current state, not the backup', () => {
  const g = server()
  g.roles.find((r) => r.id === 'a').editable = false
  const saved = structure(g)
  // The bot was promoted after the backup, so the role is editable now.
  g.roles.find((r) => r.id === 'a').editable = true
  g.roles.find((r) => r.id === 'a').name = 'renamed'
  let plan = planRestore(saved, structure(g), {})
  assert.ok(plan.actions.some((a) => a.kind === 'role' && a.source === 'a'))
  // A deleted role is recreated even if it was not editable at backup time.
  g.roles = g.roles.filter((r) => r.id !== 'a')
  plan = planRestore(saved, structure(g), {})
  assert.ok(plan.actions.some((a) => a.kind === 'role' && a.source === 'a' && !a.existing))
  // A role that is still not editable stays skipped.
  const g2 = server()
  const saved2 = structure(g2)
  g2.roles.find((r) => r.id === 'admin').name = 'renamed-admin'
  plan = planRestore(saved2, structure(g2), {})
  assert.ok(!plan.actions.some((a) => a.source === 'admin'))
  assert.ok(plan.skipped.some((s) => s.includes('admin')))
})

test('No channel is recreated with missing role restrictions or missing category', async () => {
  const g = server(),
    saved = structure(g)
  g.roles = g.roles.filter((r) => r.id !== 'a')
  g.channels = g.channels.filter((c) => c.id !== 'general')
  let writes = 0
  const result = await restore(
    saved,
    structure(g),
    {},
    {
      error: (e) => e.message,
      role() {
        throw Error('ロールの権限不足')
      },
      channel() {
        writes++
      },
    },
  )
  assert.equal(result.failed.length, 2)
  assert.equal(writes, 0)
})
test('Raid mode preserves stricter limits, survives restart and never overwrites conflicting updates', async () => {
  const g = server()
  const p = { slow: 30, lock: true, invites: true, channels: ['general', 'private', 'general'] }
  const fresh = raidPlan(g, p, false)
  assert.equal(fresh.steps.length, 4)
  assert.equal(raidPlan(g, p, true).steps.length, 3)
  let persisted = null,
    invites = false
  const channel = (s) => g.channels.find((c) => c.id === s.id)
  const adapter = {
    save: (state) => {
      persisted = structuredClone(state)
    },
    error: (e) => e.message,
    get: (s) =>
      s.kind === 'invites'
        ? invites
        : s.kind === 'slow'
          ? channel(s).rateLimitPerUser
          : readRule(channel(s), g.id),
    put(s, v) {
      assert.ok(persisted)
      if (s.kind === 'invites') invites = v
      if (s.kind === 'slow') channel(s).rateLimitPerUser = v
      if (s.kind === 'lock') {
        const c = channel(s)
        c.overwrites = c.overwrites.filter((o) => o.id !== g.id)
        if (v) c.overwrites.push({ id: g.id, type: 0, ...v })
      }
    },
  }
  assert.equal((await applyRaid(fresh, adapter)).changed, 4)
  assert.ok(invites)
  assert.ok(BigInt(readRule(g.channels[1], g.id).allow) & P.ManageMessages)
  const denied = BigInt(readRule(g.channels[1], g.id).deny)
  assert.ok(denied & P.CreatePublicThreads)
  assert.ok(denied & P.CreatePrivateThreads)
  assert.equal(denied & P.ManageThreads, 0n)
  assert.equal(g.channels[2].rateLimitPerUser, 120)
  g.channels[1].rateLimitPerUser = 1000
  const restored = await applyRaid(persisted, adapter, true)
  assert.equal(g.channels[1].rateLimitPerUser, 1000)
  assert.equal(restored.failed.length, 1)
  assert.equal(restored.remaining, 1)
  assert.equal(persisted.steps[0].kind, 'slow')
  assert.equal(invites, false)
  g.channels[1].rateLimitPerUser = 30
  await applyRaid(persisted, adapter, true)
  assert.equal(g.channels[1].rateLimitPerUser, 5)
  assert.equal(persisted, null)
})
test('Undo checks changed keys only; no repeated undo, no stale revert', () => {
  const entry = changeSet({ name: 'one', topic: 'a' }, { name: 'two', topic: 'a' })
  assert.deepEqual(entry.before, { name: 'one' })
  assert.doesNotThrow(() => verifyUndo(entry, { name: 'two', topic: 'b' }))
  assert.throws(() => verifyUndo(entry, { name: 'three' }), /別の変更/)
  assert.throws(() => verifyUndo({ ...entry, undone: 123 }, { name: 'two' }))
})
