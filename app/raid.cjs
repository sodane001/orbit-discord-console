const isEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const mask = (1n << 11n) | (1n << 35n) | (1n << 36n) | (1n << 38n) // SendMessages, thread creation, SendMessagesInThreads
function readRule(c, guild) {
  const o = c.overwrites?.find((o) => o.id === guild && o.type === 0)
  return o ? { allow: String(o.allow), deny: String(o.deny) } : null
}
function raidPlan(g, options, paused) {
  const steps = []
  const { channels, slow, lock, invites } = options
  if (!Number.isInteger(slow) || slow < 0 || slow > 21600)
    throw Error('低速モードは 0～21,600 秒で指定してください。')
  if (!Array.isArray(channels)) throw Error('対象を選択してください。')
  if (invites && !paused) steps.push({ kind: 'invites', name: '招待を停止', before: false, after: true })
  if (slow || lock)
    for (const id of new Set(channels)) {
      const c = g.channels.find((c) => c.id === id && [0, 5].includes(c.type) && c.viewable !== false)
      if (!c) throw Error('対象のチャンネルを確認してください。')
      if (slow && (c.rateLimitPerUser || 0) < slow)
        steps.push({ kind: 'slow', id, name: c.name, before: c.rateLimitPerUser || 0, after: slow })
      if (lock) {
        const before = readRule(c, g.id)
        const after = {
          allow: String(BigInt(before?.allow || 0) & ~mask),
          deny: String(BigInt(before?.deny || 0) | mask),
        }
        if (!isEqual(before, after)) steps.push({ kind: 'lock', id, name: c.name, before, after })
      }
    }
  if (!steps.length) throw Error('変更する設定がありません。対象と制限を選択してください。')
  return { time: Date.now(), steps }
}
async function applyRaid(plan, adapter, revert = false) {
  const pending = [],
    failed = []
  let changed = 0
  const save = () => adapter.save(pending.length ? { time: plan.time, steps: pending } : null)
  if (revert) pending.push(...plan.steps)
  for (const step of revert ? [...plan.steps].reverse() : plan.steps) {
    const before = revert ? step.after : step.before
    const after = revert ? step.before : step.after
    let value
    try {
      value = await adapter.get(step)
      if (!isEqual(value, before) && !isEqual(value, after)) throw Error('別の変更があるため上書きしません。')
    } catch (e) {
      failed.push(step.name + ' ・ ' + adapter.error(e))
      continue
    }
    if (!isEqual(value, after)) {
      if (!revert) {
        pending.push(step)
        save()
      }
      try {
        await adapter.put(step, after)
        changed++
      } catch (e) {
        // The request may already have reached Discord. Retain the pre-change state.
        failed.push(step.name + ' ・ ' + adapter.error(e))
        continue
      }
    }
    if (revert) {
      pending.splice(pending.indexOf(step), 1)
      save()
    }
  }
  return { changed, failed, remaining: pending.length }
}
module.exports = { raidPlan, applyRaid, readRule }
