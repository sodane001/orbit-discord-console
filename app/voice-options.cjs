// Kept independent of Electron so the interactive demo uses the same rules.
function validateVoiceSettings(input, demo = false) {
  const { dictionary = [], people = [], announce = false, seconds = 0, name = '', rate = 1 } = input
  if (!Array.isArray(dictionary) || dictionary.length > 200) throw Error('読み上げ辞書は 200 行までです。')
  if (!Array.isArray(people) || people.length > 100) throw Error('ユーザー別の設定は 100 人までです。')
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 3600 || (seconds && seconds < 10))
    throw Error('自動退出は 10～3,600 秒で指定してください。0 で無効にできます。')
  const voice = (name, rate) => {
    if (typeof name !== 'string' || name.length > 128 || !Number.isFinite(rate) || rate < 0.6 || rate > 2)
      throw Error('声と速度を確認してください。')
    return { name, rate }
  }
  const words = new Set()
  const users = new Set()
  return {
    dictionary: dictionary.map(([from, to]) => {
      if (![from, to].every((s) => typeof s === 'string' && s.trim() && s.length <= 64 && !/[\r\n]/.test(s)))
        throw Error('単語と読みはそれぞれ 1～64 文字で入力してください。')
      if (words.has(from.trim())) throw Error('同じ単語が複数の行にあります。')
      words.add(from.trim())
      return [from.trim(), to.trim()]
    }),
    people: people.map((p) => {
      if (
        typeof p.id !== 'string' ||
        !(demo ? /^u\d+$|^\d{15,22}$/ : /^\d{15,22}$/).test(p.id) ||
        users.has(p.id)
      )
        throw Error('ユーザー ID を確認してください。重複して登録することはできません。')
      users.add(p.id)
      return { id: p.id, ...voice(p.name, p.rate) }
    }),
    announce: !!announce,
    seconds,
    ...voice(name, rate),
  }
}

function pronounce(text, list = []) {
  // Longest literal match, one pass. Never treat user strings as regexes or replacement syntax.
  let out = text
  if (list.length) {
    const words = new Map([...list].sort(([a], [b]) => b.length - a.length))
    const re = new RegExp([...words.keys()].map((s) => RegExp.escape(s)).join('|'), 'gu')
    out = text.replace(re, (word) => words.get(word))
  }
  if (out.length <= 300) return out
  return (
    out
      .slice(0, 295)
      .toWellFormed()
      .replace(/\uFFFD$/, '') + '、以下省略'
  )
}

function shuffle(items, rand = Math.random) {
  const result = items.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
// discord.js channel.members skips voice states that have no cached GuildMember.
// Missing display information must never make an occupied VC look empty.
function voiceMembers(g, ch) {
  const members = new Map(ch.members)
  for (const [id, state] of g?.voiceStates?.cache || [])
    if (state.channelId === ch.id && !members.has(id)) members.set(id, state.member || null)
  return members
}
module.exports = { validateVoiceSettings, pronounce, shuffle, voiceMembers }
