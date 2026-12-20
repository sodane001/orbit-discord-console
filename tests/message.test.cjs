const test = require('node:test')
const assert = require('node:assert/strict')

test('スポイラー画像は明示操作までプレビューしない', async () => {
  const { canPreviewAttachment, isSpoilerAttachment } = await import('../ui/message.js')
  assert.equal(isSpoilerAttachment({ name: 'SPOILER_cat.png' }), true)
  assert.equal(isSpoilerAttachment({ name: 'cat.png' }), false)
  assert.equal(isSpoilerAttachment({}), false)
  assert.equal(canPreviewAttachment({ name: 'SPOILER_cat.png', image: 'x' }), false)
  assert.equal(canPreviewAttachment({ name: 'SPOILER_cat.png', image: 'x' }, true), true)
  assert.equal(canPreviewAttachment({ name: 'cat.png', image: 'x' }), true)
  assert.equal(canPreviewAttachment({ name: 'cat.txt' }), false)
})

test('既知のシステムメッセージは本文不足として表示しない', async () => {
  const { emptyPost } = await import('../ui/message.js')
  const btn = (action, label) => `<button data-do="${action}">${label}</button>`
  const user = { content: false, historyContent: false }
  const expected = new Map([
    [4, 'チャンネル名を変更しました。'],
    [5, 'チャンネルのアイコンを変更しました。'],
    [9, 'サーバーがブーストレベル1に到達しました。'],
    [10, 'サーバーがブーストレベル2に到達しました。'],
    [11, 'サーバーがブーストレベル3に到達しました。'],
    [12, 'チャンネルをフォローしました。'],
    [24, 'AutoMod がメッセージを処理しました。'],
    [46, '投票が終了しました。'],
  ])
  for (const [type, label] of expected) {
    assert.equal(emptyPost({ id: '1', type }, user, btn, 'open', false), label)
  }
  assert.match(
    emptyPost({ id: '1', type: 0 }, user, btn, 'open', false),
    /Discord から本文が届いていません/,
  )
})
