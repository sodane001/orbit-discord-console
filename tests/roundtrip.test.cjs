const test = require('node:test')
const assert = require('node:assert/strict')
const fixture = require('./guild-fixture.cjs')
const { Routes } = require('discord.js')

test('Backups skip other connected bots’ managed rooms and cannot override their active raid protections', async (t) => {
  const { bot, gid, cid, run, requests, server } = fixture(t)
  const other = bot.store.scope('another-bot', gid)
  bot.otherGuildBots = (id) =>
    id === gid ? [{ client: { user: { username: 'Luna' } }, data: () => other }] : []
  const saved = await run('backup', { name: 'saved' })
  other.write('tickets', [{ channel: cid }])
  assert.equal((await run('backup', { name: 'secondary ticket' })).channels, 1)
  other.write('tickets', [])
  other.write('temporary', [{ id: cid }])
  assert.equal((await run('backup', { name: 'secondary room' })).channels, 1)
  other.write('temporary', [])
  const preview = await run('reviewBackup', { id: saved.id })
  other.write('raid', { time: Date.now(), steps: [{ kind: 'invites', after: true }] })
  assert.equal((await run('management')).raidOwner, 'Luna')
  await assert.rejects(run('restoreBackup', { id: saved.id, token: preview.token }), /再確認|解除/)
  await assert.rejects(run('reviewBackup', { id: saved.id }), /解除/)
  await assert.rejects(run('startRaid', { channels: [cid], slow: 30 }), /解除/)
  assert.ok(requests.every((r) => r.op === 'get'))
  other.write('raid', null)
  await run('startRaid', { channels: [cid], slow: 30 })
  assert.equal(server.channels.find((c) => c.id === cid).rate_limit_per_user, 30)
  await run('stopRaid')
})
test('Gateway-known channels absent from Get Guild Channels never become new restore targets', async (t) => {
  const { run, server, cid, requests, g } = fixture(t)
  const saved = await run('backup', { name: 'before access changed' })
  server.channels = server.channels.filter((c) => c.id !== cid)
  assert.ok(g.channels.cache.get(cid))
  const preview = await run('reviewBackup', { id: saved.id })
  assert.deepEqual(preview.actions, [])
  assert.match(preview.skipped.join(' '), /閲覧できない/)
  await run('restoreBackup', { id: saved.id, token: preview.token })
  assert.equal(
    requests.some((r) => r.op === 'post'),
    false,
  )
  g.channels.cache.delete(cid)
  const deleted = await run('reviewBackup', { id: saved.id })
  assert.equal(deleted.actions.length, 1)
  assert.equal(deleted.actions[0].source, cid)
})

test('Real managers restore deleted roles, categories and channel overwrites, then report zero changes', async (t) => {
  const { run, server, rid, category, gid, requests, g } = fixture(t)
  const saved = await run('backup', { name: 'backup' })
  const initial = await run('reviewBackup', { id: saved.id })
  assert.deepEqual(initial.actions, [])
  server.channels = []
  server.roles = server.roles.filter((r) => r.id !== rid)
  g.channels.cache.clear()
  g.roles.cache.delete(rid)
  const preview = await run('reviewBackup', { id: saved.id })
  assert.equal(preview.actions.length, 3)
  const result = await run('restoreBackup', { id: saved.id, token: preview.token })
  assert.deepEqual(result.failed, [])
  const restored = server.channels.find((c) => c.name === 'general')
  assert.notEqual(restored.parent_id, category)
  assert.equal(restored.parent_id, server.channels.find((c) => c.type === 4).id)
  assert.equal(
    restored.permission_overwrites.find((o) => o.id !== gid).id,
    server.roles.find((r) => r.name === 'Reader').id,
  )
  assert.ok(requests.some((r) => r.op === 'patch' && r.url === Routes.guildRoles(gid)))
  assert.deepEqual((await run('reviewBackup', { id: saved.id })).actions, [])
  await assert.rejects(run('restoreBackup', { id: saved.id, token: preview.token }), /再確認/)
})
test('Real manager journal refreshes actual field values and refuses an intervening edit', async (t) => {
  const { run, cid, here } = fixture(t)
  await run('channel', { channel: cid, data: { name: 'new-name', rateLimitPerUser: 10 } })
  const [entry] = (await run('management')).journal
  assert.equal(entry.before.name, 'general')
  assert.equal(entry.after.name, 'new-name')
  here().name = 'updated-by-other'
  await assert.rejects(run('undo', { id: entry.id }), /別の変更/)
  here().name = 'new-name'
  await run('undo', { id: entry.id })
  assert.equal(here().name, 'general')
  assert.equal(here().rate_limit_per_user, 5)
})
test('Role colour undo includes gradient stops and detects changes outside the primary colour', async (t) => {
  const { run, server, rid } = fixture(t)
  const role = server.roles.find((item) => item.id === rid)
  const initial = { primary_color: 0x224488, secondary_color: 0x119955, tertiary_color: null }
  role.colors = structuredClone(initial)
  await run('role', { role: rid, data: { color: '#de0067' } })
  const edited = structuredClone(role.colors)
  const [entry] = (await run('management')).journal
  assert.equal(role.colors.primary_color, 0xde0067)
  role.colors.secondary_color = 0xabcdef
  await assert.rejects(run('undo', { id: entry.id }), /別の変更/)
  role.colors = edited
  await run('undo', { id: entry.id })
  assert.deepEqual(role.colors, initial)
})
test('Undo of one widget setting preserves an independently changed destination', async (t) => {
  const { run, cid, widget } = fixture(t)
  await run('saveWidget', { enabled: true, channel_id: cid })
  const [entry] = (await run('management')).journal
  assert.deepEqual(entry.before, { enabled: false })
  widget.channel_id = null
  await run('undo', { id: entry.id })
  assert.deepEqual(widget, { channel_id: null, enabled: false })
  await assert.rejects(run('undo', { id: entry.id }), /取り消せません/)
})
test('Undo restores a removed role overwrite and removes a newly added one with the same target type', async (t) => {
  const { run, here, cid, rid, top } = fixture(t)
  await run('overwrite', { channel: cid, target: rid, type: 0, remove: true })
  const [removed] = (await run('management')).journal
  assert.ok(!here().permission_overwrites.some((o) => o.id === rid))
  await run('undo', { id: removed.id })
  assert.deepEqual(
    here().permission_overwrites.find((o) => o.id === rid),
    { id: rid, type: 0, allow: '1024', deny: '0' },
  )
  await run('overwrite', { channel: cid, target: top, type: 0, allow: '0', deny: '2048' })
  const [added] = (await run('management')).journal
  assert.ok(here().permission_overwrites.some((o) => o.id === top))
  await run('undo', { id: added.id })
  assert.ok(!here().permission_overwrites.some((o) => o.id === top))
})
test('Real manager raid changes preserve features and unrelated overwrites', async (t) => {
  const { run, cid, server, here } = fixture(t)
  const before = structuredClone(here())
  const report = await run('startRaid', { channels: [cid], lock: true, slow: 30, invites: true })
  assert.deepEqual(report.failed, [])
  assert.equal(report.changed, 3)
  assert.deepEqual(server.features, ['NEWS', 'INVITES_DISABLED'])
  assert.equal(here().rate_limit_per_user, 30)
  const restore = await run('stopRaid')
  assert.deepEqual(restore.failed, [])
  assert.equal(restore.remaining, 0)
  assert.deepEqual(server.features, ['NEWS'])
  assert.equal(here().rate_limit_per_user, before.rate_limit_per_user)
  assert.deepEqual(new Set(here().permission_overwrites), new Set(before.permission_overwrites))
})
test('Actual MessagePayload serialization for rich posts and self-role buttons', async (t) => {
  const { run, cid, rid, requests } = fixture(t)
  await run('sendPost', {
    channel: cid,
    post: {
      title: 'title',
      image: 'https://example.org/icon.png',
      label: 'click',
      url: 'https://example.org',
    },
  })
  assert.equal(requests.at(-1).body.embeds[0].title, 'title')
  assert.equal(requests.at(-1).body.components[0].components[0].style, 5)
  assert.deepEqual(requests.at(-1).body.allowed_mentions.parse, [])
  await run('createPanel', { kind: 'role', channel: cid, content: 'add', roles: [rid] })
  assert.match(requests.at(-1).body.components[0].components[0].custom_id, /^orbit:role:/)
})
