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
