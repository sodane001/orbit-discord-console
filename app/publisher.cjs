const { randomUUID } = require('node:crypto')
const { PermissionFlagsBits: P, Routes } = require('discord.js')
const { postPayload, saveTemplate, scheduleItem, nextDate } = require('./posts.cjs')
const { checkPermissions } = require('./history.cjs')

function writable(g, id) {
  const c = g.channels.cache.get(id)
  if (!c?.isTextBased() || !c.viewable || c.archived || typeof c.send !== 'function')
    throw Error('送信できるチャンネルを選択してください。')
  const flags = c.permissionsFor(g.members.me)
  if (!flags?.has(c.isThread() ? P.SendMessagesInThreads : P.SendMessages))
    throw Error('このチャンネルに投稿する権限がありません。')
  return c
}

async function publish(g, id, post, nonce) {
  const c = writable(g, id)
  const data = postPayload(post)
  if (data.embeds && !c.permissionsFor(g.members.me).has(P.EmbedLinks))
    throw Error('「埋め込みリンク」権限が必要です。')
  if (nonce) Object.assign(data, { nonce, enforceNonce: true })
  await c.send(data)
}

async function bulkDelete(api, g, p) {
  const c = g.channels.cache.get(p.channel)
  checkPermissions(c, g.members.me)
  if (c.archived || !c.permissionsFor(g.members.me).has(P.ManageMessages))
    throw Error('閲覧専用のチャンネルです。または「メッセージの管理」権限がありません。')
  const ids = p.ids
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 50 ||
    new Set(ids).size !== ids.length ||
    !ids.every(
      (id) => typeof id === 'string' && /^\d{15,20}$/.test(id) && BigInt(id) <= 18446744073709551615n,
    )
  )
    throw Error('削除する投稿を 1～50 件選択してください。')
  const fresh = [],
    single = []
  const now = Date.now()
  for (const id of ids) {
    const age = now - (Number(BigInt(id) >> 22n) + 1420070400000)
    // Leave a margin for REST queueing at the two-week boundary.
    ;(age < 14 * 86400000 - 120000 ? fresh : single).push(id)
  }
  const done = []
  if (fresh.length > 1) {
    await api.post(Routes.channelBulkDelete(c.id), { body: { messages: fresh }, reason: 'Orbit Desktop' })
    done.push(...fresh)
  } else single.push(...fresh)
  for (const id of single) {
    try {
      await api.delete(Routes.channelMessage(c.id, id), { reason: 'Orbit Desktop' })
      done.push(id)
    } catch (e) {
      if ([50013, 50001, 10003].includes(e.code)) break
    }
  }
  return { done, failed: ids.filter((id) => !done.includes(id)) }
}

class Publisher {
  constructor(bot) {
    this.bot = bot
    this.drafts = new Map()
    this.active = new Set()
  }
  start() {
    this.client = this.bot.client
    const pulse = () =>
      this.tick().catch(() => this.bot.emit('error', '投稿予約を確認できません。保存先を確認してください。'))
    pulse()
    this.timer = setInterval(pulse, 15000)
    this.timer.unref()
  }
  stop() {
    clearInterval(this.timer)
    this.client = null
    for (const [guild, entry] of this.drafts) this.flush(guild, entry)
    this.drafts.clear()
  }
  flush(guild, entry) {
    clearTimeout(entry.timer)
    try {
      entry.data.write('drafts', entry.posts)
      this.drafts.delete(guild)
    } catch {
      this.bot.emit('error', '下書きを保存できません。ディスクの空き容量を確認してください。')
    }
  }
  draft(g, p) {
    if (!g.channels.cache.get(p.channel)?.isTextBased() || typeof p.text !== 'string' || p.text.length > 2000)
      throw Error('下書きの保存先と文字数を確認してください。')
    const data = this.bot.data(g.id)
    const entry = this.drafts.get(g.id) || { data, posts: data.read('drafts', {}) }
    if (p.text) entry.posts[p.channel] = p.text
    else delete entry.posts[p.channel]
    this.drafts.set(g.id, entry)
    clearTimeout(entry.timer)
    if (p.text) entry.timer = setTimeout(() => this.flush(g.id, entry), 350)
    else this.flush(g.id, entry)
  }
  run(g, op, p) {
    const data = this.bot.data(g.id)
    switch (op) {
      case 'postLibrary':
        return {
          drafts: this.drafts.get(g.id)?.posts || data.read('drafts', {}),
          templates: data.read('templates', []),
          favorites: data.read('favorites', []),
        }
      case 'favorite': {
        if (!g.channels.cache.get(p.channel)?.isTextBased()) throw Error('チャンネルを確認してください。')
        const list = data.read('favorites', []).filter((id) => id !== p.channel && g.channels.cache.has(id))
        if (p.enabled) list.unshift(p.channel)
        return data.write('favorites', list)
      }
      case 'saveTemplate':
        return data.write('templates', saveTemplate(data.read('templates', []), p, p.id || randomUUID()))
      case 'dropTemplate':
        return data.write(
          'templates',
          data.read('templates', []).filter((t) => t.id !== p.id),
        )
      case 'sendPost':
        return publish(g, p.channel, p.post)
      case 'bulkDelete':
        return bulkDelete(this.bot.client.rest, g, p)
    }
    const jobs = data.read('schedules', [])
    if (op === 'schedules') return jobs
    const existing = jobs.find((j) => j.id === p.id)
    if (existing && this.active.has(existing.id))
      throw Error('現在送信中です。少し待ってから更新してください。')
    if (op === 'schedule') {
      if (p.id && !existing) throw Error('予約が見つかりません。更新してください。')
      if (!existing && jobs.length >= 100)
        throw Error('予約は 100 件までです。送信済みの予約を削除してください。')
      writable(g, p.channel)
      const item = scheduleItem(p, existing?.id || randomUUID())
      return data.write('schedules', [item, ...jobs.filter((j) => j.id !== item.id)])
    }
    if (!existing) throw Error('予約が見つかりません。')
    if (op === 'dropSchedule')
      return data.write(
        'schedules',
        jobs.filter((j) => j.id !== p.id),
      )
    if (op === 'pauseSchedule' && ['waiting', 'paused'].includes(existing.state)) {
      if (existing.state === 'paused' && existing.at <= Date.now())
        throw Error('予約日時を変更してください。')
      existing.state = existing.state === 'paused' ? 'waiting' : 'paused'
      return data.write('schedules', jobs)
    }
    throw Error('予約の状態を確認してください。')
  }
  async tick(now) {
    const c = this.client
    if (!c?.isReady() || this.running) return
    this.running = true
    try {
      for (const g of c.guilds.cache.values()) {
        if (this.client !== c) break
        if (!g.available) continue
        try {
          const data = this.bot.data(g.id)
          const jobs = data.read('schedules', [])
          // A write may have failed after Discord accepted a message. Recover on
          // the next pulse as well as on launch, without ever replaying the post.
          let changed = false
          for (const j of jobs)
            if (j.state === 'sending' && !this.active.has(j.id)) {
              j.state = 'unknown'
              changed = true
            }
          if (changed) data.write('schedules', jobs)
          for (const j of jobs) {
            if (this.client !== c || !c.isReady()) return
            if (!g.available) break
            const time = now ?? Date.now()
            if (j.state === 'waiting' && j.at <= time) await this.deliver(g, data, j.id, time)
          }
        } catch {
          this.bot.emit('error', g.name + ' の予約データを読み書きできません。')
        }
      }
    } finally {
      this.running = false
    }
  }
  async deliver(g, data, id, now) {
    // Re-read after each await so a concurrent edit or cancellation takes effect.
    const jobs = data.read('schedules', [])
    const j = jobs.find((job) => job.id === id)
    if (!j || j.state !== 'waiting' || j.at > now || this.active.has(id)) return
    this.active.add(id)
    try {
      const late = now - j.at > 600000
      let result = 'missed'
      if (!late) {
        j.state = 'sending'
        data.write('schedules', jobs)
        try {
          const nonce = j.id.slice(0, 10) + '-' + j.at
          await publish(g, j.channel, j.post, nonce)
          result = 'sent'
        } catch {
          result = 'failed'
        }
      }
      const current = data.read('schedules', [])
      const job = current.find((item) => item.id === id)
      // A new session can recover, cancel or edit the claim while this
      // request unwinds. Only finish the occurrence that we started.
      if (!job || job.state !== j.state || job.at !== j.at) return
      job.last = { state: result, time: now }
      const next = nextDate(job, now)
      if (next && result !== 'failed') {
        job.at = next
        job.state = 'waiting'
      } else job.state = result
      data.write('schedules', current)
      const outcome = {
        sent: '予約を送信しました。',
        missed: '10 分を超えて遅れた予約を見送りました。',
        failed: '予約を送信できませんでした。送信先と権限を確認してください。',
      }
      this.bot.emit(result === 'failed' ? 'error' : 'notice', g.name + ' ・ ' + outcome[result])
    } finally {
      this.active.delete(id)
    }
  }
}
module.exports = { Publisher, bulkDelete, publish }
