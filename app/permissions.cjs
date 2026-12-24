// Compute a read-only projection of a Discord member or a hypothetical set of roles.
function simulate(g, user, flags, now = Date.now()) {
  const ids = new Set([g.id, ...user.roles])
  const base = g.roles.filter((r) => ids.has(r.id)).reduce((n, r) => n | BigInt(r.permissions || 0), 0n)
  const flag = (k) => BigInt(flags[k] || 0)
  const owner = !!user.id && g.ownerId === user.id
  const admin = owner || !!(base & flag('Administrator'))
  const timed = !admin && user.until > now
  const all = Object.values(flags).reduce((value, bit) => value | BigInt(bit), 0n)
  const supported = g.channels.filter((c) => [0, 2, 4, 5, 13, 15, 16].includes(c.type))
  const channels = supported
    .filter((c) => c.viewable !== false && c.name)
    .map((c) => {
      const rules = c.overwrites || []
      const everyone = rules.find((o) => o.id === g.id && o.type === 0)
      const roles = rules.filter((o) => o.type === 0 && o.id !== g.id && ids.has(o.id))
      const personal = rules.find((o) => o.type === 1 && o.id === user.id)
      const apply = (bits, rows) => {
        const allow = rows.reduce((v, o) => v | BigInt(o?.allow || 0), 0n)
        const deny = rows.reduce((v, o) => v | BigInt(o?.deny || 0), 0n)
        return (bits & ~deny) | allow
      }
      let bits = admin ? all : apply(apply(apply(base, [everyone]), roles), [personal])
      if (timed || user.pending) bits &= flag('ViewChannel') | flag('ReadMessageHistory')
      const has = (k) => !!(bits & flag(k))
      const voice = [2, 13].includes(c.type)
      const inVoice = voice && user.voice === c.id
      if (inVoice) bits |= flag('ViewChannel')
      if (!has('ViewChannel')) bits = 0n
      if (voice && !has('Connect'))
        bits &= flag('ViewChannel') | (inVoice ? flag('SetVoiceChannelStatus') : 0n)
      if (!has('SendMessages'))
        for (const k of [
          'MentionEveryone',
          'SendTTSMessages',
          'AttachFiles',
          'EmbedLinks',
          'SendVoiceMessages',
          'SendPolls',
        ])
          bits &= ~flag(k)
      return {
        id: c.id,
        name: c.name,
        type: c.type,
        parent: c.parent,
        voice,
        bits: String(bits),
        view: has('ViewChannel'),
        send: has('SendMessages'),
        history: has('ReadMessageHistory'),
        connect: voice && has('Connect'),
        speak: voice && has('Speak'),
        manage: has('ManageChannels'),
        overrides: admin ? [] : [everyone, ...roles, personal].filter(Boolean),
      }
    })
  const visibleParents = new Set(channels.filter((c) => c.view && c.parent).map((c) => c.parent))
  for (const item of channels)
    if (item.type === 4 && !item.view && visibleParents.has(item.id)) {
      item.view = true
      item.bits = String(flag('ViewChannel'))
    }
  return {
    owner,
    admin,
    timed,
    base: String(admin ? all : base),
    channels,
    unavailable: supported.length - channels.length,
  }
}
module.exports = { simulate }
