const supported = [0, 2, 4, 5, 13, 15, 16]
const channelProps = [
  'name',
  'topic',
  'nsfw',
  'parent',
  'bitrate',
  'userLimit',
  'rateLimitPerUser',
  'rtcRegion',
  'videoQualityMode',
  'defaultAutoArchiveDuration',
  'defaultThreadRateLimitPerUser',
  'defaultForumLayout',
  'defaultSortOrder',
]
const roleProps = ['name', 'hoist', 'mentionable', 'permissions', 'colors']
function pick(obj, keys) {
  return Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]))
}
function rules(items = []) {
  return items
    .map((item) => pick(item, ['id', 'type', 'allow', 'deny']))
    .sort((a, b) => a.id.localeCompare(b.id))
}
function structure(g, blocked = []) {
  const ignored = new Set(blocked)
  const roles = g.roles
    .map((r) => ({
      id: r.id,
      position: r.position,
      managed: !!r.managed,
      editable: !!r.editable,
      ...pick(r, roleProps),
      colors: r.colors || { primaryColor: parseInt((r.color || '#000000').slice(1), 16) },
    }))
    .sort((a, b) => a.id.localeCompare(b.id))
  const channels = g.channels
    .filter((c) => supported.includes(c.type) && c.viewable !== false && !ignored.has(c.id))
    .map((c) => ({
      id: c.id,
      type: c.type,
      ...pick(c, channelProps),
      ...(c.type !== 4 ? { parent: c.parent || null } : {}),
      position: c.rawPosition ?? c.position ?? 0,
      overwrites: rules(c.overwrites),
    }))
    .sort((a, b) => a.id.localeCompare(b.id))
  const hidden = [
    ...new Set([...ignored, ...g.channels.filter((c) => c.viewable === false).map((c) => c.id)]),
  ].sort()
  return { guild: g.id, roles, channels, hidden }
}
function summary(s) {
  return {
    roles: s.roles.filter((r) => r.editable).length,
    channels: s.channels.length,
    overwrites: s.channels.reduce((n, c) => n + c.overwrites.length, 0),
  }
}
function resolveMap(mapping, current) {
  const ids = new Set([...current.channels, ...current.roles].map((r) => r.id))
  return (id) => {
    const seen = new Set()
    while (id && mapping[id] && !seen.has(id) && !ids.has(id)) {
      seen.add(id)
      id = mapping[id]
    }
    return id
  }
}
function translate(c, resolve) {
  return {
    ...c,
    ...(c.parent ? { parent: resolve(c.parent) } : {}),
    overwrites: rules(c.overwrites.map((o) => ({ ...o, id: o.type === 0 ? resolve(o.id) : o.id }))),
  }
}
function planRestore(saved, current, mapping = {}) {
  if (current.guild !== saved.guild) throw Error('このサーバーのバックアップではありません。')
  const resolve = resolveMap(mapping, current)
  const actions = [],
    skipped = []
  const diff = (a, b, keys) =>
    keys.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]) && a[k] !== undefined)
  for (const r of saved.roles) {
    const old = current.roles.find((v) => v.id === resolve(r.id))
    const fields = r.id === current.guild ? ['permissions'] : [...roleProps, 'position']
    if (r.managed || !r.editable || (old && !old.editable)) {
      if (!old || diff(r, old, fields).length) skipped.push(r.name + '（編集対象外のロール）')
      continue
    }
    const keys = old ? diff(r, old, fields) : fields
    if (keys.length) actions.push({ kind: 'role', source: r.id, name: r.name, existing: old?.id, keys })
  }
  for (const c of saved.channels) {
    const old = current.channels.find((v) => v.id === resolve(c.id))
    if (current.hidden?.includes(resolve(c.id))) {
      skipped.push(c.name + '（現在は閲覧できないか管理対象外です）')
      continue
    }
    if (old && old.type !== c.type) {
      skipped.push(c.name + '（種類が変更されています）')
      continue
    }
    const fields = [...channelProps, 'overwrites', 'position']
    const keys = diff(translate(c, resolve), old || {}, fields)
    if (keys.length)
      actions.push({
        kind: c.type === 4 ? 'category' : 'channel',
        source: c.id,
        name: c.name,
        existing: old?.id,
        keys,
      })
  }
  return { actions, skipped }
}

// A replacement role/category must exist before it can be referenced. Persist its new ID
// immediately, including on a partial restore, to make subsequent previews idempotent.
async function restore(saved, current, mapping, adapter) {
  const { actions, skipped } = planRestore(saved, current, mapping)
  const failed = [],
    roleOrder = [],
    channelOrder = []
  const roles = new Set(current.roles.map((r) => r.id))
  const categories = new Set(current.channels.filter((c) => c.type === 4).map((c) => c.id))
  const resolve = resolveMap(mapping, current)
  let applied = 0
  for (const kind of ['role', 'category', 'channel']) {
    for (const a of actions.filter((x) => x.kind === kind)) {
      let id = a.existing
      const model = (kind === 'role' ? saved.roles : saved.channels).find((t) => t.id === a.source)
      try {
        if (kind === 'role') {
          const change = pick(
            model,
            a.keys.filter((k) => k !== 'position'),
          )
          if (Object.keys(change).length) id = await adapter.role(id, change)
          if (!id) throw Error('ロールを作成できませんでした。')
          roles.add(id)
          if (a.keys.includes('position')) roleOrder.push({ role: id, position: model.position })
        } else {
          const target = translate(model, resolve)
          if (target.parent && !categories.has(target.parent)) throw Error('親カテゴリーが見つかりません。')
          if (target.overwrites.some((o) => o.type === 0 && !roles.has(o.id)))
            throw Error('権限の割り当て先がありません。')
          const data = pick(
            target,
            a.keys.filter((k) => k !== 'position'),
          )
          if (Object.keys(data).length) id = await adapter.channel(id, model.type, data)
          if (!id) throw Error('チャンネルを作成できませんでした。')
          if (kind === 'category') categories.add(id)
          if (a.keys.includes('position')) channelOrder.push({ channel: id, position: model.position })
        }
      } catch (e) {
        failed.push(a.name + ' ・ ' + adapter.error(e))
        continue
      }
      if (!a.existing) {
        const previous = resolve(a.source)
        if (previous !== a.source) mapping[previous] = id
        mapping[a.source] = id
        adapter.remember(mapping)
      }
      applied++
    }
  }
  for (const [list, apply, label] of [
    [roleOrder, adapter.roles, 'ロール'],
    [channelOrder, adapter.channels, 'チャンネル'],
  ]) {
    if (list.length) {
      try {
        await apply(list)
      } catch (e) {
        failed.push(label + 'の並び順 ・ ' + adapter.error(e))
      }
    }
  }
  return { applied, failed, skipped }
}
module.exports = { structure, summary, planRestore, restore, channelProps, roleProps, pick }
