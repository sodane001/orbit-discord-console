// Real discord.js clients with the gateway replaced at the login boundary.
// Every client shares the same guild ID and channel IDs, as it would in production.
const { Client, ClientUser, Events, Routes } = require('discord.js')
const gid = '1390000000000000001'
const cid = '1390000000000000002'
const vid = '1390000000000000003'
const top = '1390000000000000004'
const roleId = '1390000000000000005'
const accounts = { 'fixture-one': '1390000000000000011', 'fixture-two': '1390000000000000012' }
function mockGateway() {
  const sessions = new Map(),
    requests = []
  const login = Client.prototype.login
  let serial = 1450000000000000000n
  Client.prototype.login = async function (token) {
    const bot = accounts[token]
    if (!bot) throw Object.assign(Error('invalid'), { code: 4004 })
    const username = bot === accounts['fixture-one'] ? 'テスト 1' : 'テスト 2'
    this.token = token
    const user = { id: bot, username, bot: true, discriminator: '0000', avatar: null }
    this.user = new ClientUser(this, user)
    this.isReady = () => sessions.get(bot) === this
    const role = {
      colors: { primary_color: 0, secondary_color: null, tertiary_color: null },
      managed: false,
      hoist: false,
      mentionable: false,
    }
    const server = {
      id: gid,
      name: '共通テストサーバー',
      owner_id: '1390000000000000040',
      features: [],
      unavailable: false,
      member_count: 2,
      icon: null,
      members: [{ user, roles: [top], joined_at: new Date().toISOString(), mute: false, deaf: false }],
      roles: [
        { ...role, id: gid, name: '@everyone', position: 0, permissions: '3072' },
        { ...role, id: roleId, name: '参加者', position: 1, permissions: '1024' },
        { ...role, id: top, name: username, position: 2, permissions: '8', managed: true },
      ],
      channels: [
        {
          id: cid,
          name: 'chat',
          type: 0,
          position: 0,
          rate_limit_per_user: 0,
          topic: '',
          nsfw: false,
          guild_id: gid,
          permission_overwrites: [],
        },
        {
          id: vid,
          name: 'voice',
          type: 2,
          position: 1,
          bitrate: 64000,
          user_limit: 0,
          guild_id: gid,
          permission_overwrites: [],
        },
      ],
    }
    this.rest.request = async (options) => {
      const { method, fullRoute, body } = options
      requests.push({ bot, method, url: fullRoute, body })
      if (fullRoute === Routes.channelMessages(cid) && method === 'POST')
        return {
          ...JSON.parse(JSON.stringify(body)),
          id: String(++serial),
          channel_id: cid,
          author: user,
          timestamp: new Date().toISOString(),
          type: 0,
          attachments: [],
          mentions: [],
          mention_roles: [],
        }
      throw Error('Unexpected mock REST request ' + method + ' ' + fullRoute)
    }
    this.guilds._add(structuredClone(server))
    sessions.set(bot, this)
    const destroy = this.destroy.bind(this)
    this.destroy = async () => {
      if (sessions.get(bot) === this) sessions.delete(bot)
      return destroy()
    }
    this.emit(Events.ClientReady, this)
    return token
  }
  return {
    sessions,
    requests,
    reset: () => {
      Client.prototype.login = login
    },
  }
}
module.exports = { mockGateway, gid, cid, vid, roleId, accounts }
