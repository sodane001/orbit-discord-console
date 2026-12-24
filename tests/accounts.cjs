// End-to-end profile and safeStorage migration with a synthetic Discord gateway.
const { _electron } = require('playwright-core')
const path = require('node:path')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const assert = require('node:assert/strict')
const { gid, cid, accounts } = require('./mock-gateway.cjs')
const one = accounts['fixture-one'],
  two = accounts['fixture-two']
const profile = path.resolve('build', 'account-test-' + randomUUID())
async function run() {
  let app, page
  const errors = []
  const open = async (legacy) => {
    app = await _electron.launch({
      executablePath: require('electron'),
      args: [
        'tests/accounts-main.cjs',
        '--user-data-dir=' + profile,
        '--mute-audio',
        '--use-fake-device-for-media-stream',
        ...(legacy ? ['--legacy-credential'] : []),
      ],
      timeout: 18000,
    })
    page = await app.firstWindow()
    page.setDefaultTimeout(6000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('dialog', (d) => d.accept())
    await page.waitForSelector('body:not(.busy) #app main')
  }
  const call = (op, p) => page.evaluate(([op, p]) => window.orbit.call(op, p), [op, p])
  const click = async (action, id) => {
    await page
      .locator('[data-do="' + action + '"]' + (id ? '[data-id="' + id + '"]' : ''))
      .first()
      .click()
    await page.waitForSelector('body:not(.busy)')
    if (await page.isVisible('#toast.error')) throw Error(await page.innerText('#toast'))
  }
  const clients = () => app.evaluate(() => [...globalThis.virtual.sessions.keys()])
  try {
    await open(true)
    assert.equal(await page.inputValue('#profilePick'), 'legacy')
    assert.ok(await page.isChecked('#mi'))
    assert.equal(await page.isChecked('#ci'), false)
    await click('saved')
    assert.equal(await page.inputValue('#server'), gid)
    const holdNextRequest = () =>
      app.evaluate((_, id) => {
        const rest = globalThis.virtual.sessions.get(id).rest
        const request = rest.request.bind(rest)
        const gate = Promise.withResolvers()
        globalThis.requestStarted = false
        globalThis.resumePost = gate.resolve
        rest.request = async (p) => {
          rest.request = request
          globalThis.requestStarted = true
          await gate.promise
          return request(p)
        }
      }, one)
    await holdNextRequest()
    await page.fill('#body', '送信する内容')
    await page.keyboard.press('Control+Enter')
    await page.waitForSelector('body.busy')
    // A keyboard change during an in-flight command cannot leave the visible
    // server selector pointing at a different workspace from the active one.
    await page.locator('#server').evaluate((el) => {
      el.add(new Option('別のサーバー', 'test-other'))
      el.value = 'test-other'
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    assert.equal(await page.inputValue('#server'), gid)
    await page.fill('#body', '次のメッセージ')
    await app.evaluate(() => globalThis.resumePost())
    await page.waitForSelector('body:not(.busy)')
    assert.equal(await page.inputValue('#body'), '次のメッセージ')
    assert.equal((await call('postLibrary', { account: one, guild: gid })).data.drafts[cid], '次のメッセージ')
    assert.equal(await app.evaluate(() => globalThis.virtual.requests[0].body.content), '送信する内容')
    // A guild can become unavailable while the UI is waiting for an unrelated
    // Discord request. The final gateway state must survive the busy interval.
    await holdNextRequest()
    await page.fill('#body', '切り替えのテスト')
    await page.keyboard.press('Control+Enter')
    await page.waitForSelector('body.busy')
    const setAvailable = (available) =>
      app.evaluate(
        (_, [id, gid, available]) => {
          const client = globalThis.virtual.sessions.get(id)
          const guild = client.guilds.cache.get(gid)
          guild.available = available
          client.emit(available ? 'guildAvailable' : 'guildUnavailable', guild)
        },
        [one, gid, available],
      )
    await page.evaluate(() => {
      window.orbit.listen((event, data) => {
        if (event === 'guilds') window.testGuildCount = data.length
      })
    })
    await setAvailable(false)
    await page.waitForFunction(() => window.testGuildCount === 0 && document.body.classList.contains('busy'))
    await app.evaluate(() => globalThis.resumePost())
    await page.waitForSelector('body:not(.busy)')
    assert.equal(await page.inputValue('#server'), '')
    await setAvailable(true)
    await page.waitForSelector('body:not(.busy) #body')
    assert.equal(await page.inputValue('#server'), gid)
    assert.equal(await page.inputValue('#body'), '')
    await page.fill('#body', '一台目だけ')
    await click('accounts')
    await page.fill('#addToken', 'fixture-two')
    await page.check('#addSave')
    await page.check('#addContent')
    await click('botAdd')
    assert.deepEqual(await clients(), [one, two])
    assert.equal(await page.inputValue('#botPick'), two)
    assert.equal(await page.inputValue('#body'), '')
    assert.match(
      (await call('draft', { account: one, guild: gid, channel: cid, text: '送信禁止' })).error,
      /変わりました/,
    )
    assert.doesNotMatch(JSON.stringify((await call('init')).data), /fixture|token/)
    await page.fill('#body', '二台目だけ')
    await click('accounts')
    await click('botDisconnect', one)
    assert.deepEqual(await clients(), [two])
    assert.equal(await page.locator('#botPick').count(), 0)
    await click('botActivate', one)
    assert.equal(await page.inputValue('#body'), '一台目だけ')
    await click('logout')
    assert.equal(await page.inputValue('#body'), '二台目だけ')
    await click('logout')
    assert.deepEqual(await clients(), [])
    assert.equal(await page.locator('#profilePick option').count(), 2)
    await page.selectOption('#profilePick', two)
    assert.ok(await page.isChecked('#ci'))
    assert.equal(await page.isChecked('#mi'), false)
    await page.screenshot({ path: path.resolve('build', 'saved-profiles.png') })
    await click('desktop')
    assert.ok(await page.isDisabled('#updates'))
    await page.check('#reconnect')
    await click('saveDesktop')
    await app.close()
    app = null
    const bytes = fs.readFileSync(path.join(profile, 'connection.bin'))
    assert.ok(!bytes.includes('fixture') && !bytes.includes(Buffer.from('fixture', 'utf16le')))
    await open(false)
    await page.waitForSelector('#botPick')
    assert.deepEqual((await clients()).sort(), [one, two])
    // A new renderer must be able to initialise while the previous renderer's
    // Discord request is still waiting. Its reply must not unlock the new one.
    const holdSend = async (text) => {
      if ((await page.inputValue('#botPick')) !== one) {
        await page.selectOption('#botPick', one)
        await page.waitForSelector('body:not(.busy) #body')
      }
      await holdNextRequest()
      await page.fill('#body', text)
      await page.keyboard.press('Control+Enter')
      await page.waitForSelector('body.busy')
      const deadline = Date.now() + 4000
      while (!(await app.evaluate(() => globalThis.requestStarted))) {
        assert.ok(Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
    }
    await holdSend('再読み込み前の投稿')
    await app.evaluate(() => {
      globalThis.finishOld = globalThis.resumePost
    })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('body:not(.busy) #botPick')
    assert.deepEqual((await clients()).sort(), [one, two])
    await holdSend('再読み込み後の投稿')
    await app.evaluate(() => globalThis.finishOld())
    await app.evaluate(() => new Promise((resolve) => setImmediate(resolve)))
    assert.match((await call('accounts')).error, /処理中/)
    await app.evaluate(() => globalThis.resumePost())
    await page.waitForSelector('body:not(.busy) #botPick')
    assert.equal(await page.inputValue('#body'), '')
    const sent = await app.evaluate(() => globalThis.virtual.requests.map((r) => r.body.content))
    assert.deepEqual(sent, ['再読み込み前の投稿', '再読み込み後の投稿'])
    console.log('Reload during send, automatic reconnect, old reply isolation and second send OK')
    // Quit explicitly while both normal persistence timers are pending.
    await app.evaluate(
      (_, [one, gid, cid]) => {
        const c = globalThis.virtual.sessions.get(one)
        c.emit('messageCreate', {
          guild: c.guilds.cache.get(gid),
          guildId: gid,
          channelId: cid,
          author: { id: '1390000000000000100', bot: false },
          content: 'テスト',
        })
      },
      [one, gid, cid],
    )
    assert.equal((await call('statistics', { guild: gid })).data.days.at(-1).messages, 1)
    await page.fill('#body', '終了直前の下書き')
    assert.equal((await call('postLibrary', { guild: gid })).data.drafts[cid], '終了直前の下書き')
    await app.close()
    app = null
    await open(false)
    await page.waitForSelector('body:not(.busy) #botPick')
    if ((await page.inputValue('#botPick')) !== one) {
      await page.selectOption('#botPick', one)
      await page.waitForSelector('body:not(.busy) #body')
    }
    assert.equal(await page.inputValue('#body'), '終了直前の下書き')
    assert.equal((await call('statistics', { guild: gid })).data.days.at(-1).messages, 1)
    console.log('Explicit quit flushes pending drafts and statistics before the next launch OK')
    // Deliver the Electron event to this test window only. Windows stays logged in.
    await page.fill('#body', 'セッション終了時')
    assert.equal((await call('postLibrary', { guild: gid })).data.drafts[cid], 'セッション終了時')
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].emit('session-end', {}, { reasons: ['logoff'] })
    })
    assert.deepEqual(await clients(), [])
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('body:not(.busy) #botPick')
    if ((await page.inputValue('#botPick')) !== one) {
      await page.selectOption('#botPick', one)
      await page.waitForSelector('body:not(.busy) #body')
    }
    assert.equal(await page.inputValue('#body'), 'セッション終了時')
    console.log('Simulated Windows session end closes both clients and preserves the draft OK')
    await click('accounts')
    await click('botForget', one)
    await click('botForget', two)
    assert.equal((await call('desktop')).data.reconnect, false)
    assert.equal(fs.existsSync(path.join(profile, 'connection.bin')), false)
    assert.deepEqual((await clients()).sort(), [one, two])
    await click('logoutAll')
    assert.equal(await page.locator('#profilePick').count(), 0)
    assert.deepEqual(await clients(), [])
    assert.deepEqual(errors, [])
    console.log(
      'Legacy safeStorage, two simultaneous discord.js clients, stale-operation rejection, drafts, auto-login and logout OK',
    )
  } catch (e) {
    if (page) await page.screenshot({ path: path.resolve('build', 'accounts-error.png') }).catch(() => {})
    console.error(errors)
    throw e
  } finally {
    if (app) await app.close()
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
