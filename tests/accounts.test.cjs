const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Accounts } = require('../app/accounts.cjs')

function fixture(t, contents) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-accounts-'))
  const file = path.join(directory, 'connection.bin')
  const codec = {
    encryptString: (s) => Buffer.from(s, 'utf8').reverse(),
    decryptString: (b) => b.reverse().toString('utf8'),
  }
  if (contents)
    fs.writeFileSync(
      file,
      codec.encryptString(typeof contents === 'string' ? contents : JSON.stringify(contents)),
    )
  const events = [],
    created = [],
    disconnects = [],
    audio = []
  let resolve
  const create = (send) => {
    const index = created.length
    const bot = {
      send,
      voices: new Map([
        [
          'guild',
          {
            setMic: (on) => audio.push([index, 'mic', on]),
            setListen: (on) => audio.push([index, 'listen', on]),
            setAuto: (source) => audio.push([index, 'auto', source]),
            stop: () => audio.push([index, 'stop']),
          },
        ],
      ]),
      async connect(token, members, content) {
        if (token === 'rejected') throw Object.assign(Error('invalid'), { code: 4004 })
        if (token === 'redaction') throw Error('確認してください ' + token)
        if (token === 'waiting')
          await new Promise((r) => {
            resolve = r
          })
        this.client = { token }
        const id = token.endsWith('1') ? '1' : '2'
        return { id, name: 'Bot ' + id, members, content, guilds: [{ id: 'guild', name: 'Shared' }] }
      },
      close() {
        this.closed = true
      },
    }
    created.push(bot)
    return bot
  }
  const open = () =>
    new Accounts({
      file,
      codec,
      create,
      emit: (...args) => events.push(args),
      disconnect: (...args) => disconnects.push(args),
    })
  const accounts = open()
  t.after(() => {
    accounts.closeAll()
    fs.rmSync(directory, { recursive: true, force: true })
  })
  return { accounts, open, file, codec, events, created, audio, disconnects, finish: () => resolve() }
}

test('Legacy credentials upgrade only after successful login and are never returned in profile lists', async (t) => {
  const { accounts, open, file, codec } = fixture(t, { token: 'secret1', members: true, content: true })
  const before = fs.readFileSync(file)
  assert.equal(accounts.list()[0].id, 'legacy')
  assert.equal(accounts.hasSaved, true)
  assert.deepEqual(before, fs.readFileSync(file))
  const account = await accounts.connect({ saved: true, id: 'legacy', members: false })
  assert.equal(account.members, false)
  assert.equal(account.content, true)
  assert.doesNotMatch(JSON.stringify(account), /secret|token/)
  const contents = JSON.parse(codec.decryptString(fs.readFileSync(file)))
  assert.equal(contents.profiles[0].id, '1')
  assert.equal(contents.profiles[0].token, 'secret1')
  accounts.closeAll()
  const next = open()
  assert.equal(next.list()[0].connected, false)
  await next.connectSaved()
  assert.equal(next.active, '1')
  next.forget('1')
  assert.equal(next.hasSaved, false)
  assert.equal(next.current.client.token, 'secret1')
  assert.equal(fs.existsSync(file), false)
  next.closeAll()
})

test('Two bots in one guild isolate events, terminate audio on switch and survive rejected logins', async (t) => {
  const { accounts: a, events, created, audio, disconnects } = fixture(t)
  await a.connect({ token: ' secret1 ' })
  const first = a.current
  first.send('room', { guild: 'guild' })
  assert.deepEqual(events.shift(), ['room', { guild: 'guild' }])
  await a.connect({ token: 'Bot secret1', save: true })
  assert.equal(a.list()[0].saved, true)
  assert.equal(created.length, 1)
  await assert.rejects(a.connect({ token: 'rejected' }))
  await assert.rejects(a.connect({ token: 'redaction' }), (e) => !e.message.includes('redaction'))
  assert.equal(a.current, first)
  assert.equal(first.closed, undefined)
  assert.equal(created[1].closed, true)
  audio.length = 0
  await a.connect({ token: 'secret2', save: true })
  const second = a.current
  assert.equal(a.list().length, 2)
  assert.equal(a.active, '2')
  assert.deepEqual(audio.slice(0, 2), [
    [0, 'mic', false],
    [0, 'listen', false],
  ])
  first.send('sound', { guild: 'guild' })
  first.send('guilds', [{ id: 'new' }])
  assert.deepEqual(events, [])
  first.send('notice', '予約を送信しました')
  assert.match(events.shift()[1], /^Bot 1 ・ /)
  first.send('online', false)
  assert.equal(events.shift()[0], 'accounts')
  assert.deepEqual(disconnects, [['1', 'Bot 1']])
  assert.equal(a.activate('1').guilds[0].id, 'new')
  assert.equal(a.activate('1').online, false)
  audio.length = 0
  a.silence('mic')
  assert.equal(audio.length, 2)
  assert.ok(audio.every((row) => row[1] === 'mic'))
  a.silence('stop')
  assert.equal(audio.filter((row) => row[1] === 'stop').length, 2)
  assert.equal(a.close('1').id, '2')
  first.send('online', true)
  assert.deepEqual(events, [])
  assert.equal(first.closed, true)
  assert.equal(a.current, second)
  assert.equal(a.close('2'), null)
  assert.throws(() => a.activate('1'))
})
test('Partial auto-login retains working profiles, including previously connected bots', async (t) => {
  const { accounts } = fixture(t, {
    profiles: [
      { id: '1', name: 'One', token: 'secret1' },
      { id: 'broken', name: 'Broken', token: 'rejected' },
      { id: '2', name: 'Two', token: 'secret2' },
    ],
  })
  const result = await accounts.connectSaved()
  assert.equal(result.id, '1')
  assert.match(result.warning, /Broken/)
  assert.doesNotMatch(JSON.stringify(result), /secret|rejected/)
  assert.equal(result.profiles.filter((p) => p.connected).length, 2)
  assert.equal(result.profiles.filter((p) => p.saved).length, 3)
})
test('Unreadable credentials stay untouched until the user explicitly removes them', async (t) => {
  const { accounts, file } = fixture(t, 'broken')
  const before = fs.readFileSync(file)
  assert.ok(accounts.unreadable)
  await assert.rejects(accounts.connect({ token: 'secret1', save: true }))
  await accounts.connect({ token: 'secret1' })
  assert.deepEqual(fs.readFileSync(file), before)
  accounts.forget('invalid')
  assert.equal(fs.existsSync(file), false)
  assert.equal(accounts.unreadable, false)
})
test('Connecting without saving keeps the matching saved profile', async (t) => {
  const { accounts, file } = fixture(t, {
    profiles: [{ id: '1', name: 'One', token: 'secret1' }],
  })
  const before = fs.readFileSync(file)
  await accounts.connect({ token: 'secret1' })
  assert.equal(accounts.hasSaved, true)
  assert.equal(accounts.list()[0].saved, true)
  assert.deepEqual(fs.readFileSync(file), before)
})

test('A completed login cannot recreate a session after the window closed or reloaded', async (t) => {
  const { accounts, finish, created } = fixture(t)
  const job = accounts.connect({ token: 'waiting', save: true })
  accounts.closeAll()
  finish()
  await assert.rejects(job, /中止/)
  assert.equal(accounts.hasSaved, false)
  assert.equal(accounts.list().length, 0)
  assert.equal(created[0].closed, true)
})
test('The last pending auto-login cannot switch the account selected after a renderer reload', async (t) => {
  const { accounts, finish, created } = fixture(t, {
    profiles: [
      { id: '2', name: 'Late', token: 'waiting' },
      { id: '1', name: 'First', token: 'secret1' },
    ],
  })
  const pending = accounts.connectSaved()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(created.length, 2)
  assert.equal(accounts.active, '1')
  accounts.closeAll()
  await accounts.connect({ token: 'secret1' })
  await accounts.connect({ token: 'secret2' })
  assert.equal(accounts.active, '2')
  finish()
  await assert.rejects(pending, /中止/)
  assert.equal(accounts.active, '2')
  assert.equal(accounts.list().filter((p) => p.connected).length, 2)
})
