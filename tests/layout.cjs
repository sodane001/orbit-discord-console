// Long, unbroken names and expanded Japanese labels in a real Electron renderer.
const { _electron } = require('playwright-core')
const path = require('node:path')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const assert = require('node:assert/strict')
const { gid, cid, vid } = require('./mock-gateway.cjs')
const profile = path.resolve('build', 'account-test-' + randomUUID())
async function run() {
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [
      'tests/accounts-main.cjs',
      '--hidden-test',
      '--legacy-credential',
      '--user-data-dir=' + profile,
      '--mute-audio',
      '--use-fake-device-for-media-stream',
    ],
    timeout: 20000,
  })
  const errors = [],
    overflow = []
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(8000)
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('dialog', (d) => d.accept())
    const click = async (action, id) => {
      const target = page.locator('[data-do="' + action + '"]' + (id ? '[data-id="' + id + '"]' : '')).first()
      await target.click()
      await page.waitForSelector('body:not(.busy)')
      if (await page.isVisible('#toast.error')) throw Error(await page.innerText('#toast.error'))
    }
    const sizes = [
      [1000, 720],
      [1240, 840],
    ]
    let views = 0
    const fit = async (label) => {
      views++
      const invalid = await page.evaluate(() => {
        const nodes = document.querySelectorAll(
          'aside, .content, .banner, .stats, .stats .card, #view, .scroll, .card, dialog[open], dialog[open] header, dialog[open] section, dialog[open] footer, #outPreview,.histSend',
        )
        return [...nodes]
          .filter((n) => n.clientWidth > 0 && n.scrollWidth > n.clientWidth + 2)
          .map((n) => ({
            selector: n.id || n.className || n.tagName,
            excess: n.scrollWidth - n.clientWidth,
            content: n.textContent.trim().slice(0, 28),
          }))
      })
      if (invalid.length) {
        overflow.push([label, invalid])
        await page.screenshot({ scale: 'css', path: path.resolve('build', 'layout-' + label + '.png') })
      }
    }
    await click('saved')
    await app.evaluate(
      (_, [gid, cid, vid]) => {
        const client = [...globalThis.virtual.sessions.values()][0]
        const g = client.guilds.cache.get(gid)
        g.name = '銀河ステーション🌟'.repeat(10)
        g.memberCount = 12345678
        g.channels.cache.get(cid).name = 'x'.repeat(100)
        g.channels.cache.get(vid).name = '作業通話チャンネル'.repeat(10)
        g.members.me.roles.highest.name = 'M'.repeat(100)
        for (const role of g.roles.cache.values())
          if (!role.managed && role.id !== gid) role.name = 'R'.repeat(100)
      },
      [gid, cid, vid],
    )
    await click('refresh')
    await click('outStar')
    for (const [width, height] of sizes) {
      await app.evaluate(
        ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size),
        [width, height],
      )
      for (const mode of ['big', 'regular']) {
        const label = width + '-' + mode
        await click('size')
        await click('tab', 'home')
        await page.selectOption('#statMetric', 'members')
        await fit(label + '-home')
        assert.ok(
          await page.locator('#statChart svg text').evaluateAll((els) =>
            els.every((el) => {
              const b = el.getBBox()
              return b.x >= -1 && b.x + b.width <= 881
            }),
          ),
          'Stat values must fit inside the SVG',
        )
        await click('outEdit')
        await page.fill('#out-title', 'X'.repeat(256))
        await page.fill('#out-description', 'A'.repeat(1000))
        await page.fill('#out-label', 'B'.repeat(80))
        await page.fill('#out-url', 'https://example.org/' + 'Y'.repeat(300))
        await fit(label + '-editor')
        assert.ok(
          await page.locator('.embedPreview').evaluate((el) => el.scrollHeight <= el.clientHeight + 2),
          'Full content must remain scrollable in the post preview',
        )
        await click('close')
        for (const tab of ['voice', 'channels', 'roles', 'workflows', 'management']) {
          await click('tab', tab)
          await fit(label + '-' + tab)
          if (tab === 'workflows') {
            await click('flowPanel', 'role')
            await page.selectOption('#panelFormat', 'menu')
            await fit(label + '-role-selection')
            await click('close')
            await click('flowPanel', 'ticket')
            await page.selectOption('#ticketStaff', { index: 1 })
            await fit(label + '-ticket')
            await click('close')
          }
        }
        await click('guardChoose')
        await fit(label + '-permissions')
        await click('close')
        await click('guardRaid')
        await fit(label + '-raid')
        await click('close')
      }
    }
    assert.deepEqual(errors, [])
    if (overflow.length) console.log(JSON.stringify(overflow))
    assert.equal(overflow.length, 0)
    assert.equal(views, 44)
    console.log(views + ' views at both window sizes and text scales with long labels and large counts OK')
  } finally {
    await app.close()
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}
run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
