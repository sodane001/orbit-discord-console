import { structure, summary, planRestore, restore, pick } from '../app/structure.cjs'
import { labels, changeSet, historyItem, verifyUndo } from '../app/journal.cjs'
import { raidPlan, applyRaid, readRule } from '../app/raid.cjs'

export function demoManagement(g, uid, execute, flows, settings) {
  const backups = [],
    journal = [],
    mapping = {},
    bodies = new Map()
  let raid = null,
    token = null
  const channel = (id) => g.channels.find((c) => c.id === id)
  const role = (id) => g.roles.find((r) => r.id === id)
  const current = () =>
    structure(
      g,
      flows.tickets.map((t) => t.channel),
    )
  const error = (e) => e.message
  function capture(op, p) {
    const keys = Object.keys(p.data || {})
    if (op === 'channel' && p.channel && channel(p.channel)) return pick(channel(p.channel), keys)
    if (op === 'role' && p.role && role(p.role)) return pick(role(p.role), keys)
    if (op === 'overwrite' && channel(p.channel)) {
      const r = channel(p.channel).overwrites.find((t) => t.id === p.target)
      return { overwrite: r ? pick(r, ['allow', 'deny']) : null }
    }
    if (
      op === 'saveSettings' &&
      !keys.some((k) => ['features', 'icon', 'banner', 'splash', 'discovery_splash'].includes(k))
    )
      return pick(settings, keys)
    if (op === 'saveWidget') return execute('widget', {})
    if (op === 'saveWorkflows') return { settings: flows.options }
    if (op === 'configureVoice') return { settings: execute('voiceSettings', {}) }
    if (op === 'member' && ['nick', 'addRole', 'removeRole'].includes(p.action)) {
      const person = execute('members', { q: p.member })[0]
      if (person)
        return p.action === 'nick'
          ? { nickname: person.nick || null }
          : { assigned: person.roles.includes(p.role) }
    }
  }
  const adapter = {
    error,
    remember() {},
    role(id, details) {
      if (details.colors) details.color = '#' + details.colors.primaryColor.toString(16).padStart(6, '0')
      if (id) Object.assign(role(id), details)
      else g.roles.push({ ...details, id: (id = uid()), position: 1, editable: true })
      return id
    },
    channel(id, type, details) {
      if (id) Object.assign(channel(id), details)
      else
        g.channels.push({
          id: (id = uid()),
          type,
          text: [0, 2, 5, 13].includes(type),
          voice: [2, 13].includes(type),
          occupants: [],
          ...details,
        })
      return id
    },
    roles(list) {
      for (const item of list) role(item.role).position = item.position
      g.roles.sort((a, b) => b.position - a.position)
    },
    channels(list) {
      for (const item of list) channel(item.channel).position = item.position
      g.channels.sort((a, b) => a.position - b.position)
    },
  }
  const raidAdapter = {
    error,
    save: (state) => {
      raid = structuredClone(state)
    },
    get(step) {
      if (step.kind === 'invites') return settings.features.includes('INVITES_DISABLED')
      const c = channel(step.id)
      if (!c) throw Error('チャンネルがありません。')
      return step.kind === 'slow' ? c.rateLimitPerUser || 0 : readRule(c, g.id)
    },
    put(step, v) {
      if (step.kind === 'invites')
        return execute('saveSettings', { data: { features: { INVITES_DISABLED: v } } })
      if (step.kind === 'slow') return (channel(step.id).rateLimitPerUser = v)
      return execute('overwrite', { channel: step.id, target: g.id, type: 0, remove: !v, ...v })
    },
  }
  function handle(op, p) {
    switch (op) {
      case 'management':
        return { backups, journal, raid }
      case 'undo': {
        const e = journal.find((t) => t.id === p.id)
        const ref = { ...e.ref, data: e.before }
        verifyUndo(e, capture(e.op, ref))
        if (e.op === 'member') {
          if (ref.action === 'nick') ref.value = e.before.nickname
          else ref.action = e.before.assigned ? 'addRole' : 'removeRole'
        }
        if (e.op === 'overwrite') Object.assign(ref, e.before.overwrite || { remove: true })
        if (e.op === 'saveWidget') Object.assign(ref, execute('widget', {}), e.before)
        if (e.before.settings) ref.settings = e.before.settings
        execute(e.op, ref)
        e.undone = Date.now()
        return
      }
      case 'backup': {
        if (backups.length >= 10) throw Error('バックアップは 10 件までです。')
        const body = structuredClone(current()),
          id = uid()
        backups.unshift({ id, name: p.name, time: Date.now(), ...summary(body) })
        bodies.set(id, body)
        return
      }
      case 'reviewBackup':
        token = uid()
        return {
          item: backups.find((b) => b.id === p.id),
          token,
          ...planRestore(bodies.get(p.id), current(), mapping),
        }
      case 'dropBackup':
        bodies.delete(p.id)
        backups.splice(
          backups.findIndex((t) => t.id === p.id),
          1,
        )
        return
      case 'restoreBackup':
        if (token !== p.token || raid) throw Error('復元内容を確認してください。')
        token = null
        return restore(bodies.get(p.id), current(), mapping, adapter)
      case 'startRaid':
        return applyRaid(raidPlan(g, p, settings.features.includes('INVITES_DISABLED')), raidAdapter)
      case 'stopRaid':
        return applyRaid(raid, raidAdapter, true)
      case 'forgetRaid':
        raid = null
        return
      default:
        return execute(op, p)
    }
  }
  return (op, p) => {
    const before = structuredClone(capture(op, p))
    const after = (result) => {
      if (Object.hasOwn(labels, op)) {
        journal.unshift(historyItem(op, p, uid(), changeSet(before, structuredClone(capture(op, p)))))
        if (journal.length > 200) journal.pop()
      }
      return structuredClone(result)
    }
    const result = handle(op, p)
    return result?.then ? result.then(after) : after(result)
  }
}
