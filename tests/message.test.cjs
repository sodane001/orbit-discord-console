const test = require('node:test')
const assert = require('node:assert/strict')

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
