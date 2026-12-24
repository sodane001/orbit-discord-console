const { _electron } = require('playwright-core')
const path = require('node:path')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const assert = require('node:assert/strict')
async function check() {
  const profile = path.resolve('build', 'loopback-' + randomUUID())
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [
      'tests/loopback-main.cjs',
      '--user-data-dir=' + profile,
      '--use-fake-device-for-media-stream',
      '--mute-audio',
    ],
    timeout: 15000,
  })
  try {
    const page = await app.firstWindow()
    page.on('console', (msg) => console.log(msg.text()))
    page.on('dialog', (d) => d.accept())
    const errors = []
    page.on('pageerror', (e) => errors.push(e.stack))
    page.setDefaultTimeout(3500)
    const click = async (a) => {
      await page.click(a)
      await page.waitForSelector('body:not(.busy)')
      if (await page.isVisible('#toast.error')) throw Error(await page.innerText('#toast'))
    }
    await page.fill('#token', 'fake')
    await page.evaluate(() => {
      localStorage.removeItem('orbitPTT')
      localStorage.removeItem('orbitInput')
      localStorage.removeItem('orbitOutput')
    })
    await click('[data-do=connect]')
    await click('nav [data-id=voice]')
    const microphoneDenied = () =>
      page.evaluate(async () => {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
          stream.getTracks().forEach((t) => t.stop())
          return false
        } catch (e) {
          return e.name === 'NotAllowedError'
        }
      })
    assert.equal(await microphoneDenied(), true)
    assert.match(await page.innerText('#vcLog'), /Discord から本文/)
    await click('[data-do=vcHistory]')
    assert.equal(await page.isVisible('#histSearchBar'), false)
    assert.equal(await page.isVisible('#postList [data-do=histOpen]'), true)
    await page.fill('#histBody', '下書き')
    await click('#postList [data-do=contentHelp]')
    assert.match(await page.innerText('#modal'), /Message Content Intent/)
    await click('[data-do=recheckContent]')
    assert.equal(await page.inputValue('#histBody'), '下書き')
    assert.equal(await page.isVisible('#histSearchBar'), true)
    assert.equal(await page.isVisible('.intentHint'), false)
    assert.match(await page.innerText('.postEmbed'), /接続しました <b>テスト<\/b>\s+［切断］/)
    assert.equal(await page.locator('.postEmbed b').count(), 0)
    await page.fill('#histBody', '')
    await click('[data-do=histExit]')
    assert.match(await page.innerText('#vcLog'), /接続しました/)
    console.log('Bot card and permission recheck OK')
    await click('#monitor')
    await click('#mic')
    await page.waitForFunction(() => document.querySelector('#micLevel').value > 0)
    await page.waitForFunction(() => document.querySelector('#outLevel').value > 0)
    const wave = Buffer.alloc(44 + 8000 * 2 * 10)
    wave.write('RIFF')
    wave.writeUInt32LE(wave.length - 8, 4)
    wave.write('WAVEfmt ', 8)
    wave.writeUInt32LE(16, 16)
    wave.writeUInt16LE(1, 20)
    wave.writeUInt16LE(1, 22)
    wave.writeUInt32LE(8000, 24)
    wave.writeUInt32LE(16000, 28)
    wave.writeUInt16LE(2, 32)
    wave.writeUInt16LE(16, 34)
    wave.write('data', 36)
    wave.writeUInt32LE(wave.length - 44, 40)
    for (let i = 44; i < wave.length; i += 2) wave.writeInt16LE(Math.round(5000 * Math.sin(i / 6)), i)
    await page.setInputFiles(
      '#audio',
      ['メロディ.wav', '伴奏.wav', 'ドラム.wav', 'コーラス.wav'].map((name) => ({
        name,
        mimeType: 'audio/wav',
        buffer: wave,
      })),
    )
    await click('[data-do=play]')
    assert.equal(await page.locator('.track').count(), 4)
    assert.equal(await page.isDisabled('[data-do=play]'), true)
    await page.locator('[data-track]').first().fill('35')
    await page.waitForSelector('body:not(.busy)')
    assert.match(await page.innerText('#musicList'), /35%/)
    await click('[data-do=stopTrack]')
    assert.equal(await page.locator('.track').count(), 3)
    assert.doesNotMatch(await page.innerText('#musicList'), /メロディ/)
    await page.locator('#musicList').scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join('build', 'tracks.png') })
    await page.fill('#say', 'テストです。')
    await click('[data-do=speak]')
    await click('[data-do=auto]')
    await click('[data-do=stopMusic]')
    assert.equal(await page.locator('.track').count(), 0)
    assert.equal(await page.getAttribute('#mic', 'aria-pressed'), 'true')
    await page.waitForTimeout(650)
    const stats = await app.evaluate(() => globalThis.stats)
    console.log('Synthetic microphone / Discord Opus / local receiver', stats)
    assert.ok(stats.input > 10 && stats.packets > 10 && stats.output > 10)
    await click('[data-do=muteNow]')
    await page.waitForSelector('#mic[aria-pressed=false]')
    await click('#mic')
    await click('nav [data-id=home]')
    await click('nav [data-id=voice]')
    assert.equal(await page.getAttribute('#mic', 'aria-pressed'), 'false')
    assert.equal(await page.getAttribute('#monitor', 'aria-pressed'), 'false')
    assert.match(await page.innerText('#autoLabel'), /有効/)
    await click('[data-do=studioDevice]')
    await click('[data-do=studioProbe]')
    assert.equal(await microphoneDenied(), true)
    const id = await page.locator('#orbitInput option').last().getAttribute('value')
    assert.ok(id)
    await page.selectOption('#orbitInput', id)
    const sink = await page.locator('#orbitOutput option').last().getAttribute('value')
    if (sink) await page.selectOption('#orbitOutput', sink)
    await page.selectOption('#pttKey', 'F8')
    await click('[data-do=studioSaveDevices]')
    await page.keyboard.down('F8')
    await page.waitForSelector('#mic[aria-pressed=true]')
    await page.waitForFunction(() => document.querySelector('#micLevel').value > 0)
    await page.keyboard.up('F8')
    await page.waitForSelector('#mic[aria-pressed=false]')
    assert.equal(await microphoneDenied(), true)
    await page.keyboard.down('F8')
    await page.waitForSelector('#mic[aria-pressed=true]')
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await page.waitForSelector('#mic[aria-pressed=false]')
    await page.keyboard.up('F8')
    if (sink) {
      await click('#monitor')
      await page.waitForSelector('#monitor[aria-pressed=true]')
      await click('#monitor')
      console.log('Virtual output selection OK')
    }
    const before = await app.evaluate(() => stats.input)
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('F8')
      await page.waitForSelector('body:not(.busy)')
    }
    await page.waitForTimeout(200)
    assert.equal(await page.getAttribute('#mic', 'aria-pressed'), 'false')
    assert.ok((await app.evaluate(() => stats.input)) - before < 5)
    await click('[data-do=studioDevice]')
    await page.selectOption('#pttKey', '')
    await page.selectOption('#orbitInput', '')
    await page.selectOption('#orbitOutput', '')
    await click('[data-do=studioSaveDevices]')
    console.log('Virtual microphone selection and PTT release OK')
    // Suspend decoding until a global stop has been delivered to the renderer.
    await page.setInputFiles('#queueFiles', { name: '準備中.wav', mimeType: 'audio/wav', buffer: wave })
    await click('[data-do=studioAppend]')
    await page.evaluate(() => {
      const proto = OfflineAudioContext.prototype,
        decode = proto.decodeAudioData
      proto.decodeAudioData = async function (...args) {
        proto.decodeAudioData = decode
        await new Promise((r) => {
          window.continueDecode = r
        })
        return decode.call(this, ...args)
      }
    })
    await page.click('[data-do=studioPlaylist]')
    await page.waitForFunction(() => !!window.continueDecode)
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.send('update', 'quiet', 'stop'),
    )
    await page.waitForFunction(() => !document.getElementById('autoLabel').innerText.includes('有効'))
    await page.evaluate(() => window.continueDecode())
    await page.waitForSelector('body:not(.busy)')
    assert.equal(await page.locator('.track').count(), 0)
    await click('[data-do=studioPlaylist]')
    assert.equal(await page.locator('.track').count(), 1)
    await click('[data-do=stopMusic]')
    console.log('Global stop cancels pending decoding without blocking the next playback')
    const tone = Buffer.from(wave.subarray(0, 44 + 8000 * 2))
    tone.writeUInt32LE(tone.length - 8, 4)
    tone.writeUInt32LE(tone.length - 44, 40)
    await click('[data-do=studioRegister][data-id="1"]')
    await page.setInputFiles('#padFile', { name: '登録音.wav', mimeType: 'audio/wav', buffer: tone })
    await click('[data-do=studioSavePad]')
    await page.reload()
    await page.fill('#token', 'fake')
    await click('[data-do=connect]')
    await click('nav [data-id=voice]')
    assert.match(await page.innerText('#soundGrid'), /登録音/)
    await page.keyboard.press('Alt+1')
    await page.waitForSelector('.track')
    assert.match(await page.innerText('#musicList'), /登録音/)
    await click('[data-do=studioRegister][data-id="1"]')
    await click('[data-do=studioDelete]')
    assert.doesNotMatch(await page.innerText('#soundGrid'), /登録音/)
    console.log('Persistent soundboard, restart, Alt+1 and removal OK')
    await click('[data-do=leave]')
    assert.deepEqual(errors, [])
    console.log('Loopback OK')
  } finally {
    await app.close()
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}
check().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
