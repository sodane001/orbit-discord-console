const test = require('node:test')
const assert = require('node:assert/strict')
const { ConsoleBot, messageData, guildPatch, readableError } = require('../app/service.cjs')
const { Client, ClientUser } = require('discord.js')
const { Readable } = require('node:stream')
const V = require('@discordjs/voice')
test('No accidental mentions or filesystem paths in message payloads', () => {
  const msg = messageData({ content: '@everyone', file: { bytes: new Uint8Array([1, 2, 3]), name: 'x.png' } })
  assert.deepEqual(msg.allowedMentions, { parse: [], repliedUser: false })
  assert.ok(Buffer.isBuffer(msg.files[0].attachment))
  assert.throws(() => messageData({ content: ' ' }))
  assert.throws(() => messageData({ file: { bytes: 'some file path' } }))
  assert.throws(() => messageData({ content: 'a'.repeat(2001) }))
  assert.throws(
    () => messageData({ file: { bytes: new Uint8Array(), name: 'empty.txt' } }),
    /0 バイト/,
  )
  assert.throws(() => messageData({ file: { bytes: new Uint8Array([1]) } }), /ファイル名/)
  assert.throws(
    () => messageData({ file: { bytes: new Uint8Array([1]), name: 42 } }),
    /ファイル名/,
  )
  assert.throws(
    () => messageData({ file: { bytes: new Uint8Array([1]), name: '   ' } }),
    /ファイル名/,
  )
})
test('Guild changes retain unrelated features and exclude ownership transfer', () => {
  const data = guildPatch(
    {
      owner_id: 'anything',
      name: 'test',
      features: { COMMUNITY: true, INVITES_DISABLED: false, PARTNERED: true },
      icon: null,
    },
    ['NEWS', 'INVITES_DISABLED'],
  )
  assert.deepEqual(data, { name: 'test', features: ['NEWS', 'COMMUNITY'], icon: null })
  assert.throws(() => guildPatch({ icon: 'file:///test.png' }, []))
})
test('Errors are translated and do not send Discord payloads to the UI', () => {
  assert.match(readableError({ code: 50013 }), /権限/)
  assert.doesNotMatch(readableError({ message: 'request token test', requestBody: {} }), /token/)
  assert.match(readableError(new Error('Used disallowed intents')), /Intent/)
})
test('Voice stack advertises DAVE and encodes raw audio frames without FFmpeg', async () => {
  assert.ok(require('@snazzah/davey').DAVE_PROTOCOL_VERSION > 0)
  const resource = V.createAudioResource(Readable.from([Buffer.alloc(3840 * 3)]), {
    inputType: V.StreamType.Raw,
  })
  const encoded = []
  for await (const chunk of resource.playStream) encoded.push(chunk)
  assert.ok(encoded.length > 0)
  assert.ok(encoded[0].length < 3840)
})
function botFixture() {
  const c = new Client({ intents: [] })
  const bot = new ConsoleBot(() => {})
  const gid = '1400000000000000001',
    uid = '1400000000000000002',
    rid = '1400000000000000003',
    cid = '1400000000000000004'
  const user = { id: uid, username: 'Orbit', discriminator: '0000', avatar: null, bot: true }
  c.user = new ClientUser(c, user)
  c.isReady = () => true
  const role = { colors: { primary_color: 0 }, color: 0, managed: false, hoist: false, mentionable: false }
  const g = c.guilds._add({
    id: gid,
    name: 'テスト',
    unavailable: false,
    features: [],
    owner_id: '1400000000000000009',
    member_count: 1,
    icon: null,
    members: [{ user, roles: [rid], joined_at: new Date().toISOString(), deaf: false, mute: false }],
    roles: [
      { ...role, id: gid, name: '@everyone', permissions: '1024', position: 0 },
      { ...role, id: rid, name: 'bot', permissions: '8', position: 1 },
    ],
    channels: [
      { id: cid, type: 0, name: '一般', position: 0, permission_overwrites: [] },
      {
        id: '1400000000000000005',
        type: 2,
        name: 'VC',
        position: 1,
        permission_overwrites: [],
        bitrate: 64000,
        user_limit: 0,
      },
    ],
  })
  bot.client = c
  return { bot, g, c, cid, gid, rid }
}
test('Real discord.js guild and channel serialization, hierarchy and scope', async (t) => {
  const { bot, cid, gid, rid } = botFixture()
  t.after(() => bot.close())
  const snap = await bot.run('snapshot', { guild: gid })
  assert.equal(snap.admin, true)
  assert.equal(snap.highest, 'bot')
  assert.equal(snap.channels[0].id, cid)
  assert.equal(snap.channels[1].voice, true)
  assert.equal(snap.roles[0].editable, false)
  assert.equal(snap.roles[1].editable, true)
  assert.doesNotThrow(() => JSON.stringify(snap))
  await assert.rejects(bot.run('deleteRole', { guild: gid, role: rid }), /ロール/)
  await assert.rejects(bot.run('deleteChannel', { guild: gid, channel: 'outside' }), /チャンネル/)
  await assert.rejects(bot.run('snapshot', { guild: 'outside' }), /サーバー/)
})
test('REST writes send only selected settings and preserve other features', async (t) => {
  const { bot, c, gid } = botFixture()
  t.after(() => bot.close())
  c.rest.get = async () => ({ features: ['NEWS'] })
  let sent
  c.rest.patch = async (url, { body }) => {
    sent = { url, body }
  }
  await bot.run('saveSettings', { guild: gid, data: { name: '星空', features: { INVITES_DISABLED: true } } })
  assert.deepEqual(sent, {
    url: '/guilds/' + gid,
    body: { name: '星空', features: ['NEWS', 'INVITES_DISABLED'] },
  })
})
