const path = require('node:path')
const { execFile } = require('node:child_process')
const bouyomi = require('./bouyomi.cjs')
const exe = path.join(
  process.resourcesPath && !process.defaultApp ? process.resourcesPath : path.join(__dirname, '..', 'build'),
  'OrbitSpeech.exe',
)
function invoke(data, signal) {
  return new Promise((resolve, reject) => {
    const proc = execFile(
      exe,
      [],
      { encoding: 'buffer', timeout: 18000, maxBuffer: 20000000, windowsHide: true, signal },
      (err, stdout) => {
        if (err)
          reject(Error('Windows の音声合成を利用できません。言語設定で日本語の音声を追加してください。'))
        else resolve(stdout)
      },
    )
    proc.stdin.on('error', () => {})
    proc.stdin.end(JSON.stringify(data))
  })
}
let available
async function voices() {
  if (!available) available = JSON.parse((await invoke({})).toString('utf8'))
  return available
}
function options(p) {
  return { name: String(p.name || '').slice(0, 128), rate: Math.min(2, Math.max(0.6, Number(p.rate) || 1)) }
}
async function synth(p, signal) {
  const text = String(p.text || '').trim()
  if (!text || text.length > 300) throw Error('読み上げる文章を 1～300 文字で入力してください。')
  const settings = options(p)
  if (settings.name === 'bouyomi') return bouyomi.request(text, settings.rate, signal)
  return invoke({ text, ...settings }, signal)
}
// Windows voices produce PCM WAV with different sample rates. Discord expects 48 kHz stereo.
function convert(wave) {
  let fmt, raw
  for (let offset = 12; offset + 8 <= wave.length;) {
    const length = wave.readUInt32LE(offset + 4),
      id = wave.toString('ascii', offset, offset + 4)
    const part = wave.subarray(offset + 8, offset + 8 + length)
    if (id === 'fmt ') fmt = part
    if (id === 'data') raw = part
    offset += 8 + length + (length % 2)
  }
  if (!raw?.length || !fmt || fmt.length < 16 || fmt.readUInt16LE(0) !== 1 || fmt.readUInt16LE(14) !== 16)
    throw Error('音声の形式を認識できません。')
  const step = fmt.readUInt16LE(2) * 2,
    rate = fmt.readUInt32LE(4)
  if (![2, 4].includes(step) || rate < 8000 || rate > 96000) throw Error('音声のサンプルレートが無効です。')
  const n = Math.floor(raw.length / step)
  if (n < 1 || n > rate * 180) throw Error('読み上げ音声の長さが無効です。')
  const result = Buffer.alloc(4 * Math.floor((n * 48000) / rate))
  for (let j = 0; j < result.length / 4; j++) {
    const pos = (j * rate) / 48000,
      i = Math.floor(pos),
      t = pos - i
    const next = Math.min(n - 1, i + 1)
    for (let channel = 0; channel < 2; channel++) {
      const offset = step === 4 ? channel * 2 : 0
      const a = raw.readInt16LE(i * step + offset),
        b = raw.readInt16LE(next * step + offset)
      result.writeInt16LE(Math.round(a + (b - a) * t), j * 4 + channel * 2)
    }
  }
  return result
}
module.exports = { voices, convert, synth, options }
