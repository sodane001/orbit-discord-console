const test = require('node:test')
const assert = require('node:assert/strict')
const {
  readHistory,
  checkPermissions,
  boundary,
  post,
  messageParts,
  historyAccess,
} = require('../app/history.cjs')
const { PermissionFlagsBits: P } = require('discord.js')
const me = { id: '1111111111111111111' }
const c = {
  id: '2222222222222222222',
  guild: { id: '3333333333333333333', members: { cache: new Map() } },
  isTextBased: () => true,
  isVoiceBased: () => true,
  viewable: true,
  permissionsFor: () => ({ has: () => true }),
}
const base = 1430000000000000000n
const entry = (n) => ({
  id: String(base + BigInt(n)),
  author: { id: me.id, username: 'User' },
  channel_id: c.id,
  content: '行 ' + n,
  timestamp: '2026-03-03T00:00:00.000Z',
})
const rows = Array.from({ length: 127 }, (_, i) => entry(127 - i))
test('Component-only bot posts keep nested content, accessory and action labels without exposing custom IDs', () => {
  const card = {
    type: 17,
    components: [
      {
        type: 9,
        components: [{ type: 10, content: '読み上げを開始しました。' }],
        accessory: { type: 2, label: '辞書', custom_id: 'internal' },
      },
      { type: 1, components: [{ type: 2, emoji: { name: '▶' }, label: '再生' }] },
      { type: 12, items: [{ description: '説明' }, { spoiler: true, description: '非表示' }] },
    ],
  }
  const m = post(
    {
      ...entry(3),
      content: '',
      author: { id: '55', bot: true, username: '読み上げbot' },
      components: [card],
    },
    c,
    me.id,
  )
  assert.equal(m.content, '')
  assert.equal(m.own, false)
  assert.deepEqual(m.embeds, ['読み上げを開始しました。\n［辞書］\n［▶ 再生］\n説明\n［スポイラー］'])
  assert.deepEqual(messageParts({ components: [{ toJSON: () => card }] }).embeds, m.embeds)
})
test('Media, forwarded cards, stickers and poll answers survive empty content', () => {
  const parts = messageParts({
    embeds: [{ image: { url: 'https://example.com' } }, { video: {} }],
    message_snapshots: [
      {
        message: {
          embeds: [{ title: '転送テスト' }],
          components: [{ type: 10, content: 'お知らせ' }],
          attachments: [{ filename: 'test.pdf' }],
        },
      },
    ],
    sticker_items: [{ name: 'ありがとう' }],
    poll: { question: { text: '参加しますか？' }, answers: [{ poll_media: { emoji: { name: '👍' } } }] },
  })
  assert.deepEqual(parts.embeds, ['［画像］', '［動画］', '転送された投稿\n転送テスト\nお知らせ\ntest.pdf'])
  assert.deepEqual(parts.stickers, ['ありがとう'])
  assert.equal(parts.poll, '参加しますか？\n・👍')
})
test('Both message content grants unlock HTTP history even without Gateway intent', () => {
  assert.equal(historyAccess(1 << 18, false), true)
  assert.equal(historyAccess(1 << 19, false), true)
  assert.equal(historyAccess(1 << 17, true), false)
  assert.equal(historyAccess(undefined, true), true)
  assert.equal(historyAccess(undefined), undefined)
})
test('Paging from either end preserves snowflake precision and exact page boundaries', async () => {
  const api = {
    get: async (url, { query: q }) => {
      assert.equal(url, '/channels/' + c.id + '/messages')
      assert.equal(q.get('limit'), '51')
      if (q.has('after')) return rows.filter((m) => BigInt(m.id) > BigInt(q.get('after'))).slice(-51)
      return rows.filter((m) => !q.has('before') || BigInt(m.id) < BigInt(q.get('before'))).slice(0, 51)
    },
  }
  const read = (query) => readHistory(api, c, me, { query }, true)
  const a = await read({}),
    b = await read({ dir: 'before', cursor: a.items.at(-1).id })
  const last = await read({ dir: 'before', cursor: b.items.at(-1).id })
  assert.deepEqual(
    [...a.items, ...b.items, ...last.items].map((m) => m.id),
    rows.map((x) => x.id),
  )
  assert.equal(last.more, false)
  const reverse = await read({ dir: 'after', cursor: last.items[0].id })
  assert.deepEqual(reverse.items, b.items)
  const first = await read({ dir: 'first' })
  assert.equal(first.items.at(-1).id, entry(1).id)
  assert.equal(first.more, false)
  assert.equal(first.next, true)
  await assert.rejects(read({ dir: 'around', cursor: 'x/other' }), /ID/)
})
test('Voice history requires Connect but no live voice connection', () => {
  const flags = new Set([P.ViewChannel, P.ReadMessageHistory])
  const testChannel = { ...c, permissionsFor: () => flags }
  assert.throws(() => checkPermissions(testChannel, me), /接続/)
  flags.add(P.Connect)
  checkPermissions(testChannel, me)
  flags.delete(P.ReadMessageHistory)
  assert.throws(() => checkPermissions(testChannel, me), /履歴/)
  assert.throws(() => checkPermissions({ ...c, viewable: false }, me), /閲覧/)
})
test('Indexed search is channel scoped and paginates on total_results not page length', async () => {
  const from = Date.parse('2026-12-01T00:00:00+09:00'),
    until = from + 86400000
  const p = { query: { mode: 'search', offset: 25, term: '雑談', author: me.id, kind: 'image', from, until } }
  const api = {
    get: async (url, { query }) => {
      assert.equal(url, '/guilds/' + c.guild.id + '/messages/search')
      assert.equal(query.get('channel_id'), c.id)
      assert.equal(query.get('min_id'), String(BigInt(boundary(from)) - 1n))
      assert.equal(query.get('max_id'), boundary(until))
      assert.equal(query.get('offset'), '25')
      assert.equal(query.get('content'), '雑談')
      assert.equal(query.get('author_id'), me.id)
      assert.equal(query.get('has'), 'image')
      return { messages: [[entry(2)], [{ ...entry(3), channel_id: 'other' }]], total_results: 76 }
    },
  }
  const result = await readHistory(api, c, me, p, true)
  assert.equal(result.items.length, 1)
  assert.equal(result.more, true)
  assert.equal(result.next, 50)
  await assert.rejects(readHistory(api, c, me, p, false), /Intent/)
  await assert.rejects(
    readHistory({ get: async () => ({ code: 110000, retry_after: 3 }) }, c, me, p, true),
    /3 秒/,
  )
})
test('Search shows only hit messages, not the surrounding context group', async () => {
  const api = {
    get: async () => ({
      messages: [
        [entry(1), { ...entry(2), hit: true }, entry(3)],
        [{ ...entry(4), channel_id: 'other', hit: true }],
        [entry(5), entry(6)],
      ],
      total_results: 3,
    }),
  }
  const result = await readHistory(api, c, me, { query: { mode: 'search', term: '行' } }, true)
  // Context around the hit is dropped, other channels stay excluded, and a
  // group without any hit flag is kept as-is for backward compatibility.
  assert.deepEqual(
    result.items.map((m) => m.id),
    [entry(2).id, entry(5).id, entry(6).id],
  )
})
test('Date jump uses an exclusive cutoff and pins use their own cursor', async () => {
  const until = Date.parse('2026-12-16T00:00:00+09:00')
  const api = {
    get: async (url, { query }) => {
      if (url.endsWith('/pins')) {
        assert.equal(query.get('before'), '2026-12-02T00:00:00.000Z')
        return { items: [{ message: entry(12), pinned_at: '2026-11-02T12:00:00Z' }], has_more: true }
      }
      assert.equal(query.get('before'), boundary(until))
      return []
    },
  }
  const a = await readHistory(api, c, me, { query: { dir: 'date', until } }, true)
  assert.deepEqual(a.items, [])
  const b = await readHistory(
    api,
    c,
    me,
    { query: { mode: 'pins', cursor: '2026-12-02T00:00:00.000Z' } },
    false,
  )
  assert.equal(b.next, '2026-11-02T12:00:00Z')
  assert.equal(b.items[0].id, entry(12).id)
})
test('Attachments use the Discord CDN for images and ignore third-party URLs', () => {
  const file = { content_type: 'image/png', filename: 'test.png', size: 1024 }
  const m = post(
    {
      ...entry(9),
      message_reference: { message_id: '1', channel_id: 'other' },
      attachments: [
        { ...file, url: 'https://untrusted.invalid/attachments/example.png' },
        { ...file, url: 'https://cdn.discordapp.com/attachments/123/456/test.png' },
      ],
    },
    c,
    me.id,
  )
  assert.equal(m.files[0].image, null)
  assert.ok(m.files[1].image)
  assert.equal(m.reply, null)
  assert.equal(m.own, true)
})
