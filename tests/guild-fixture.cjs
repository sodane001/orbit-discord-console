// Run the real discord.js managers against an in-process subset of Discord REST.
const { Client, ClientUser, Routes } = require('discord.js')
const { ConsoleBot } = require('../app/service.cjs')
function fixture(t) {
  let seq = 1400000000000000000n
  const id = () => String(++seq)
  const gid = id(),
    bid = id(),
    rid = id(),
    top = id(),
    cid = id(),
    category = id()
  const c = new Client({ intents: [] })
  c.isReady = () => true
  const user = { id: bid, username: 'Orbit', bot: true, discriminator: '0000', avatar: null }
  c.user = new ClientUser(c, user)
  const role = {
    colors: { primary_color: 0, secondary_color: null, tertiary_color: null },
    managed: false,
    hoist: false,
    mentionable: false,
  }
  const server = {
    id: gid,
    name: 'Test server',
    owner_id: id(),
    features: ['NEWS'],
    unavailable: false,
    member_count: 1,
    icon: null,
    members: [{ user, roles: [top], joined_at: new Date().toISOString(), mute: false, deaf: false }],
    roles: [
      { ...role, id: gid, name: '@everyone', position: 0, permissions: '1024' },
      { ...role, id: rid, name: 'Reader', position: 1, permissions: '2048' },
      { ...role, id: top, name: 'Orbit Bot', position: 2, permissions: '8', managed: true },
    ],
    channels: [
      { id: category, type: 4, guild_id: gid, name: 'Category', position: 0, permission_overwrites: [] },
      {
        id: cid,
        type: 0,
        guild_id: gid,
        name: 'general',
        parent_id: category,
        position: 1,
        rate_limit_per_user: 5,
        nsfw: false,
        topic: 'today',
        permission_overwrites: [
          { id: gid, type: 0, allow: '0', deny: '1024' },
          { id: rid, type: 0, allow: '1024', deny: '0' },
        ],
      },
    ],
  }
  const g = c.guilds._add(structuredClone(server))
  const widget = { enabled: false, channel_id: cid }
  const byId = (arr, id) => arr.find((o) => o.id === id)
  const api = c.rest,
    requests = []
  const bodyOf = (raw) => JSON.parse(JSON.stringify(raw))
  const cp = (obj) => structuredClone(obj)
  const here = () => byId(server.channels, cid)
  const bot = new ConsoleBot(() => {})
  bot.client = c
  bot.intents = { members: true, content: true }
  t.after(() => bot.close())
  const run = (op, params = {}) => bot.run(op, { guild: gid, ...params })
  api.get = async (url) => {
    requests.push({ url, op: 'get' })
    if (url === Routes.guildWidgetSettings(gid)) return cp(widget)
    if (url === Routes.guild(gid)) return cp(server)
    if (url === Routes.guildChannels(gid)) return cp(server.channels)
    if (url === Routes.guildRoles(gid)) return cp(server.roles)
    if (url.startsWith(Routes.guildRoles(gid) + '/')) return cp(byId(server.roles, url.split('/').pop()))
    if (url.startsWith('/channels/')) return cp(byId(server.channels, url.split('/').pop()))
    throw Error('unexpected GET ' + url)
  }
  api.patch = async (url, { body: raw }) => {
    const body = bodyOf(raw)
    requests.push({ url, op: 'patch', body })
    if (url === Routes.guildWidgetSettings(gid)) return cp(Object.assign(widget, body))
    if (url === Routes.guild(gid)) return cp(Object.assign(server, body))
    if (url === Routes.guildRoles(gid) || url === Routes.guildChannels(gid)) {
      const rows = url.endsWith('roles') ? server.roles : server.channels
      for (const row of body) Object.assign(byId(rows, row.id), row)
      return cp(rows)
    }
    if (url.startsWith(Routes.guildRoles(gid) + '/'))
      return cp(Object.assign(byId(server.roles, url.split('/').pop()), body))
    if (url.startsWith('/channels/'))
      return cp(Object.assign(byId(server.channels, url.split('/').pop()), body))
    throw Error('unexpected PATCH ' + url)
  }
  api.post = async (url, { body: raw }) => {
    const body = bodyOf(raw)
    requests.push({ url, op: 'post', body })
    if (url === Routes.guildRoles(gid)) {
      const created = { ...role, ...body, id: id(), position: 1 }
      server.roles.push(created)
      return cp(created)
    }
    if (url === Routes.guildChannels(gid)) {
      const created = { ...body, guild_id: gid, id: id(), position: 0 }
      server.channels.push(created)
      return cp(created)
    }
    if (url === Routes.channelMessages(cid))
      return {
        ...body,
        channel_id: cid,
        id: id(),
        author: user,
        timestamp: new Date().toISOString(),
        type: 0,
        attachments: [],
        mentions: [],
        mention_roles: [],
      }
    throw Error('unexpected POST ' + url)
  }
  api.put = async (url, { body: raw }) => {
    const body = bodyOf(raw)
    requests.push({ url, op: 'put', body })
    const ch = byId(server.channels, url.split('/')[2])
    const target = url.split('/').pop()
    ch.permission_overwrites = ch.permission_overwrites.filter((row) => row.id !== target)
    ch.permission_overwrites.push({ ...body, id: target })
  }
  api.delete = async (url) => {
    requests.push({ url, op: 'delete' })
    const ch = byId(server.channels, url.split('/')[2])
    if (url.includes('/permissions/'))
      ch.permission_overwrites = ch.permission_overwrites.filter((o) => o.id !== url.split('/').pop())
    else throw Error('unexpected DELETE ' + url)
  }
  return { c, bot, g, gid, category, cid, bid, rid, top, server, requests, run, here, widget }
}
module.exports = fixture
