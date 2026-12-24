// Isolated, hidden Electron session with a stub Discord gateway, real IPC,
// encrypted Windows storage and repeated renderer reloads. No account is required.
const { _electron } = require('playwright-core')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const { accounts, gid, cid } = require('./mock-gateway.cjs')
const profile = path.resolve('build', 'account-test-' + randomUUID())
const ids = Object.values(accounts)
const start = Date.now()
const arg = (name) =>
  process.argv
    .slice(2)
    .find((item) => item.startsWith('--' + name + '='))
    ?.split('=')[1]
const end = arg('until') ? Date.parse(arg('until')) : start + Number(arg('seconds') || 90) * 1000
if (!Number.isFinite(end) || end - start < 60000 || end - start > 86400000)
  throw Error('Choose a test duration from 60 seconds to 24 hours')
const totals = { cycles: 0, switches: 0, reloads: 0, posts: 0 }
const expected = new Map(ids.map((id) => [id, { draft: '', favorite: false }]))
const errors = []
const pending = []
let app, page
async function call(op, p = {}) {
  const response = await page.evaluate(([op, p]) => window.orbit.call(op, p), [op, p])
  if (response.error) throw Error(op + ' ' + response.error)
  return response.data
}
async function ready(selector = 'main') {
  await page.waitForSelector('body:not(.busy) ' + selector)
  assert.deepEqual(errors, [])
  if (await page.isVisible('#toast.error')) throw Error(await page.innerText('#toast.error'))
}
async function click(action) {
  await page
    .locator('[data-do="' + action + '"]')
    .first()
    .click()
  await ready()
}
async function switchTo(id) {
  if ((await page.inputValue('#botPick')) !== id) {
    await page.selectOption('#botPick', id)
    await ready('#body')
    totals.switches++
  }
  assert.equal(await page.inputValue('#botPick'), id)
  assert.equal(await page.inputValue('#server'), gid)
  assert.equal(await page.inputValue('#body'), expected.get(id).draft)
  const lib = await call('postLibrary', { guild: gid, account: id })
  assert.equal(lib.drafts[cid] || '', expected.get(id).draft)
  assert.equal(lib.favorites.includes(cid), expected.get(id).favorite)
}
async function report(state) {
  const stats = await app.evaluate(({ app, BrowserWindow }) => ({
    sessions: [...globalThis.virtual.sessions.keys()].sort(),
    visible: BrowserWindow.getAllWindows().some((w) => w.isVisible()),
    rendererMB: Math.round(
      app
        .getAppMetrics()
        .filter((p) => p.type === 'Tab')
        .reduce((v, p) => v + p.memory.workingSetSize, 0) / 1024,
    ),
  }))
  assert.deepEqual(stats.sessions, [...ids].sort())
  assert.equal(stats.visible, false)
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      state,
      seconds: Math.round((Date.now() - start) / 1000),
      ...totals,
      rendererMB: stats.rendererMB,
      errors: errors.length,
      outstanding: pending.length,
    }),
  )
}
async function collect() {
  if (!pending.length) return
  // Allow the normal 15-second scheduler to drain. Never force a tick or retry a post.
  const timeout = Date.now() + 35000
  while ((await app.evaluate(() => globalThis.virtual.requests.length)) < pending.length) {
    assert.ok(Date.now() < timeout, 'Waiting for scheduled posts timed out')
    await delay(250)
  }
  const requests = await app.evaluate(() => globalThis.virtual.requests.splice(0))
  assert.equal(requests.length, pending.length)
  for (const item of pending) {
    const rows = requests.filter((r) => r.bot === item.bot && r.body.content === item.content)
    assert.equal(rows.length, 1)
    const [row] = rows
    assert.equal(row.method, 'POST')
    assert.equal(row.url, '/channels/' + cid + '/messages')
    assert.equal(row.body.enforce_nonce, true)
    await switchTo(item.bot)
    const p = { guild: gid, account: item.bot }
    const list = await call('schedules', p)
    assert.equal(list.length, 1)
    assert.equal(list[0].id, item.id)
    assert.equal(list[0].state, 'sent')
    await call('dropSchedule', { ...p, id: item.id })
    totals.posts++
  }
  pending.length = 0
}
async function cycle() {
  await collect()
  for (const bot of ids) {
    await switchTo(bot)
    const record = expected.get(bot)
    record.draft = 'draft-only-' + bot + '-' + totals.cycles + ' 🐋'
    await page.fill('#body', record.draft)
    await click('outStar')
    record.favorite = !record.favorite
    const content = 'scheduled-only-' + bot + '-' + totals.cycles
    const [job] = await call('schedule', {
      account: bot,
      guild: gid,
      channel: cid,
      post: { content },
      at: Date.now() + 3000,
      repeat: 'once',
    })
    pending.push({ bot, id: job.id, content })
  }
  if (totals.cycles % 10 === 0) {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await ready('#botPick')
    totals.reloads++
  }
  for (const bot of ids) await switchTo(bot)
  await delay(500)
  for (const id of ids) {
    for (const feature of ['drafts', 'schedules']) {
      const file = path.join(profile, 'workspace', id + '.' + gid + '.' + feature + '.bin')
      const bytes = fs.readFileSync(file)
      for (const token of ['draft-only', 'scheduled-only', 'fixture-one', 'fixture-two']) {
        assert.ok(!bytes.includes(token))
        assert.ok(!bytes.includes(Buffer.from(token, 'utf16le')))
      }
    }
  }
  totals.cycles++
  await report('ok')
}
async function run() {
  app = await _electron.launch({
    executablePath: require('electron'),
    args: [
      'tests/accounts-main.cjs',
      '--hidden-test',
      '--legacy-credential',
      '--user-data-dir=' + profile,
      '--mute-audio',
      '--use-fake-device-for-media-stream',
    ],
    timeout: 30000,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())
  await ready('#profilePick')
  await click('saved')
  await click('accounts')
  await page.fill('#addToken', 'fixture-two')
  await page.check('#addSave')
  await click('botAdd')
  await click('desktop')
  await page.check('#reconnect')
  await click('saveDesktop')
  await report('start')
  while (Date.now() + 26000 < end) {
    const next = Date.now() + 60000
    await cycle()
    await delay(Math.max(0, Math.min(end - 1000, next) - Date.now()))
  }
  await collect()
  assert.ok(totals.cycles > 0)
  assert.equal(totals.posts, totals.cycles * 2)
  await delay(Math.max(0, end - Date.now()))
  assert.equal(await app.evaluate(() => globalThis.virtual.requests.length), 0)
  await report('passed')
}
run()
  .catch((e) => {
    console.error('Endurance failed', totals, errors, e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.close()
    fs.rmSync(profile, { force: true, recursive: true, maxRetries: 5 })
  })
