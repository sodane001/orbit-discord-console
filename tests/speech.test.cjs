const test = require('node:test')
const assert = require('node:assert/strict')
const { convert } = require('../app/speech.cjs')

function wav({ channels = 1, rate = 48000, samples }) {
  const data = Buffer.alloc(samples.length * 2)
  samples.forEach((sample, index) => data.writeInt16LE(sample, index * 2))
  const fmt = Buffer.alloc(16)
  fmt.writeUInt16LE(1, 0)
  fmt.writeUInt16LE(channels, 2)
  fmt.writeUInt32LE(rate, 4)
  fmt.writeUInt32LE(rate * channels * 2, 8)
  fmt.writeUInt16LE(channels * 2, 12)
  fmt.writeUInt16LE(16, 14)
  const header = Buffer.alloc(12)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8, 'ascii')
  const chunk = (id, body) => {
    const prefix = Buffer.alloc(8)
    prefix.write(id, 0, 'ascii')
    prefix.writeUInt32LE(body.length, 4)
    return Buffer.concat([prefix, body])
  }
  return Buffer.concat([header, chunk('fmt ', fmt), chunk('data', data)])
}

test('convert keeps the right channel of stereo input', () => {
  const pcm = convert(wav({ channels: 2, samples: [1000, -2000, 3000, -4000] }))
  assert.equal(pcm.readInt16LE(0), 1000)
  assert.equal(pcm.readInt16LE(2), -2000)
  assert.equal(pcm.readInt16LE(4), 3000)
  assert.equal(pcm.readInt16LE(6), -4000)
})

test('convert duplicates mono input to both channels', () => {
  const pcm = convert(wav({ samples: [1000, -2000] }))
  assert.equal(pcm.readInt16LE(0), 1000)
  assert.equal(pcm.readInt16LE(2), 1000)
  assert.equal(pcm.readInt16LE(4), -2000)
  assert.equal(pcm.readInt16LE(6), -2000)
})

test('convert rejects malformed input with the intended error', () => {
  assert.throws(() => convert(Buffer.alloc(0)), /音声の形式を認識できません。/)
  assert.throws(() => convert(Buffer.alloc(11)), /音声の形式を認識できません。/)
  const truncatedFmt = wav({ samples: [1000] }).subarray(0, 12 + 8 + 10)
  assert.throws(() => convert(truncatedFmt), /音声の形式を認識できません。/)
})
