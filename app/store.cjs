// A small, synchronous, encrypted document per feature and Discord account/server.
// No credentials are exposed to the renderer. Persist first, then publish the change.
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

function atomicWrite(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600, flush: true })
    fs.renameSync(temp, file)
  } finally {
    fs.rmSync(temp, { force: true })
  }
}

function key(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(value)) throw Error('保存先が無効です。')
  return value
}

class Store {
  constructor(root, codec) {
    this.root = root
    this.codec = codec
    this.cache = new Map()
    this.absent = new Set()
  }
  scope(bot, guild) {
    const prefix = key(bot) + '.' + key(guild) + '.'
    return {
      read: (section, fallback) => this.read(prefix + key(section), fallback),
      write: (section, data) => this.write(prefix + key(section), data),
      remove: (section) => {
        const id = prefix + key(section)
        if (this.root) fs.rmSync(path.join(this.root, id + '.bin'), { force: true })
        this.cache.delete(id)
        this.absent.add(id)
      },
    }
  }
  read(id, fallback) {
    if (!this.cache.has(id) && this.root && !this.absent.has(id)) {
      const file = path.join(this.root, id + '.bin')
      try {
        const raw = fs.readFileSync(file)
        this.cache.set(id, JSON.parse(this.codec.decryptString(raw)))
      } catch (err) {
        if (err.code === 'ENOENT') this.absent.add(id)
        else throw Error('保存データを読み込めません。Windows ユーザーと保存先を確認してください。')
      }
    }
    return structuredClone(this.cache.has(id) ? this.cache.get(id) : fallback)
  }
  write(id, data) {
    const saved = structuredClone(data)
    if (this.root) {
      try {
        atomicWrite(path.join(this.root, id + '.bin'), this.codec.encryptString(JSON.stringify(saved)))
      } catch {
        throw Error('設定を保存できません。保存先とディスクの空き容量を確認してください。')
      }
    }
    this.cache.set(id, saved)
    this.absent.delete(id)
    return data
  }
}
module.exports = { Store, atomicWrite }
