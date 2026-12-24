import {
  AudioLines,
  BookOpen,
  Settings2,
  Play,
  Plus,
  Trash2,
  Save,
  SkipForward,
  Volume1,
  SlidersHorizontal,
  ChevronUp,
  ChevronDown,
} from 'lucide'
import { pronounce } from '../app/voice-options.cjs'
import * as devices from './devices'

// Store only sounds explicitly registered by the operator. Never save the microphone or VC audio.
async function pads(key, next) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('orbit-sounds', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('boards')
    req.onerror = () => reject(Error('サウンドボードを開けません。'))
    req.onsuccess = () => resolve(req.result)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('boards', next ? 'readwrite' : 'readonly')
      const store = tx.objectStore('boards')
      const req = next ? store.put(next, key) : store.get(key)
      tx.oncomplete = () => resolve(next || req.result || {})
      tx.onabort = () => reject(Error('効果音を保存できません。ディスク容量を確認してください。'))
    })
  } finally {
    db.close()
  }
}

export function createStudio(ui) {
  const {
    $,
    esc,
    btn,
    ib,
    input,
    select,
    field,
    num,
    title,
    check,
    value,
    on,
    dialog,
    close,
    row,
    info,
    card,
    icon,
    call,
    voiceCall,
    notify,
    context,
    decodeTrack,
    quiet,
    ask,
  } = ui
  let board = {},
    options = {},
    people = [],
    key,
    demoSession,
    voices,
    rates,
    queue = []
  // Keep demo sounds in memory for the lifetime of that demo account only.
  const demoSettings = new WeakMap()
  const ptt = () => {
    const { demo } = context()
    return demo ? demoSettings.get(demo)?.ptt || '' : localStorage.orbitPTT || ''
  }
  async function load(voiceList, levels) {
    const { g, user, demo } = context()
    const id = user.id + ':' + g.id
    if (key !== id || demoSession !== demo) {
      board = {}
      queue = []
      key = id
      demoSession = demo
      if (demo) {
        if (!demoSettings.has(demo)) demoSettings.set(demo, { boards: new Map(), ptt: '' })
        board = demoSettings.get(demo).boards.get(id) || {}
      } else
        board = await pads(id).catch((e) => {
          notify(e.message, true)
          return {}
        })
    }
    options = await call('voiceSettings')
    voices = voiceList
    rates = levels
  }
  function clear() {
    board = {}
    options = {}
    people = []
    key = demoSession = null
    queue = []
  }
  function tools() {
    return `<div class="flex wrap studioTools">
      ${btn('studioDevice', '音声機器・PTT', Settings2)}
      ${btn('studioRead', '辞書・ユーザー別の声', BookOpen)}
      ${btn('studioAlone', '入退室・自動退出', AudioLines)}
      <small id="studioStatus">${status()}</small></div>`
  }
  function status() {
    return [
      options.announce && '入退室読み上げ中',
      options.seconds && '自動退出 ' + options.seconds + ' 秒',
      ptt() && '押して話す ' + ptt(),
    ]
      .filter(Boolean)
      .join(' ・ ')
  }
  function soundGrid() {
    return Array.from({ length: 8 }, (_, i) => {
      const k = i + 1,
        sound = board[k]
      return `<div class="pad flex">${btn(sound ? 'studioPad' : 'studioRegister', '<small>Alt + ' + k + '</small><b>' + esc(sound?.name || '効果音を登録') + '</b>', sound ? Play : Plus, sound ? 'soft' : '', k)}
        ${sound ? ib('studioRegister', '効果音を編集', SlidersHorizontal, k) : ''}</div>`
    }).join('')
  }
  function music() {
    return (
      card(
        title(icon(AudioLines) + ' サウンドボード', '<small>クリックまたは Alt + 1～8 で VC に再生</small>') +
          '<div class="soundGrid" id="soundGrid">' +
          soundGrid() +
          '</div>',
      ) +
      card(
        title('プレイリスト', '<div class="flex" id="playlistInfo"></div>') +
          `<div class="flex"><input id="queueFiles" type="file" multiple accept="audio/*" aria-label="プレイリストに追加するファイル">${btn('studioAppend', 'リストに追加', Plus)}</div>
        <small>1 曲 3 分以内・20 MB 以下。12 曲、合計 10 分まで。再生中に並べ替えた場合は次回の開始時に反映します。</small>
        <div class="list" id="playOrder">${order()}</div>
        <div class="flex wrap">${check('loopList', 'ループ')}${check('randomList', 'シャッフル')}
        <label class="flex">曲末のフェード ${select(
          'fadeList',
          [
            [0, 'なし'],
            [1, '1 秒'],
            [2, '2 秒'],
            [3, '3 秒'],
            [5, '5 秒'],
            [10, '10 秒'],
          ],
          0,
        )}</label>
        ${btn('studioPlaylist', '順番に再生', Play, 'soft')}</div>
        <div id="playNames" hidden></div>`,
      )
    )
  }
  function order() {
    return queue
      .map((f, i) =>
        row(
          info(i + 1 + '. ' + f.name),
          (i ? ib('studioUp', '上へ', ChevronUp, i) : '') +
            (i < queue.length - 1 ? ib('studioDown', '下へ', ChevronDown, i) : '') +
            ib('studioRemove', 'リストから外す', Trash2, i, 'red'),
        ),
      )
      .join('')
  }
  function draw(r) {
    const list = r.playlist
    $('#playlistInfo').innerHTML = list
      ? btn('studioNext', '次の曲', SkipForward, '', '', list.fading) +
        btn('studioFade', list.fading ? '停止中…' : 'フェード停止', Volume1, '', '', list.fading)
      : ''
    $('#playNames').hidden = !list
    $('#playNames').textContent = list
      ? list.names.map((n, i) => (i === list.index ? '▶ ' : '') + n).join('　→　')
      : ''
    $('[data-do=studioPlaylist]').disabled = !!list || r.tracks.length >= 4
  }
  async function audioSettings(probe) {
    const { g, demo } = context()
    if (probe && !demo) await call('prepareMic', { session: g.room.session, probe: true })
    let devicesList
    try {
      devicesList = demo
        ? { inputs: [['', 'Windows の既定']], outputs: [['', 'Windows の既定']] }
        : await devices.deviceList(probe)
    } finally {
      if (probe && !demo) await call('endProbe')
    }
    const picks = (xs, k) => {
      const v = demo ? '' : localStorage[k] || ''
      if (!xs.some(([id]) => id === v)) xs.push([v, '前回の選択（未検出）'])
      return select(k, xs, v)
    }
    dialog(
      '音声機器・プッシュトゥトーク',
      field('マイク', picks(devicesList.inputs, 'orbitInput')) +
        field('スピーカー（受信・試聴）', picks(devicesList.outputs, 'orbitOutput')) +
        (demo
          ? '<small>デモでは音声機器を取得しません。</small>'
          : '<small>機器名が表示されない場合は一覧を更新してください。マイクに一時的にアクセスします。VC には送信しません。</small>' +
            btn('studioProbe', '機器一覧を更新', Settings2)) +
        field(
          '押している間だけ送信するキー',
          select(
            'pttKey',
            [
              ['', '無効'],
              ['F8', 'F8'],
              ['F9', 'F9'],
              ['F10', 'F10'],
              ['ControlRight', '右 Ctrl'],
            ],
            ptt(),
          ),
        ) +
        '<small>通話画面がアクティブな間だけ使えます。設定時は通常のマイク切替を無効にします。保存すると送受信を停止します。</small>',
      btn('studioSaveDevices', '保存', Save, 'primary'),
    )
  }
  function peopleRows() {
    return people
      .map((p, i) =>
        row(info(p.id, p.name + ' ・ ' + p.rate + ' 倍'), ib('studioForgetPerson', '解除', Trash2, i, 'red')),
      )
      .join('')
  }
  function settingsPanel() {
    people = options.people.slice()
    const { g, user } = context()
    const examples = [
      ...new Map(
        g.channels
          .flatMap((c) => c.occupants || [])
          .filter((p) => p.id !== user.id)
          .map((p) => [p.id, p.name]),
      ),
    ]
    dialog(
      '読み上げ辞書・ユーザー別の声',
      field(
        '単語と読みを「=」で区切って 1 行ずつ入力（最大 200 行）',
        `<textarea id="dictionary" rows="5" placeholder="Orbit=オービット&#10;VC=ボイスチャット">${esc(options.dictionary.map((pair) => pair.join('=')).join('\n'))}</textarea>`,
      ) +
        '<small>大文字・小文字を区別し、長い単語を優先します。手入力・自動読み上げ・入退室・履歴に適用します。</small>' +
        title('ユーザー別の声') +
        '<div class="split">' +
        field(
          'ユーザー ID',
          input('voiceUser', '', 'list="vcUsers" placeholder="ID を入力または選択" maxlength="22"') +
            '<datalist id="vcUsers">' +
            examples.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('') +
            '</datalist>',
        ) +
        field(
          '声と速度',
          '<div class="flex voiceOptions">' +
            select('personVoice', voices, value('synthName')) +
            select('personRate', rates, value('rate')) +
            '</div>',
        ) +
        '</div>' +
        btn('studioAddPerson', '設定をリストに追加・更新', Plus) +
        '<div class="list" id="voicePeople">' +
        peopleRows() +
        '</div><small>チャットの自動読み上げと入退室で使用します。追加後に保存してください。</small>',
      btn('studioSaveRead', '保存', Save, 'primary'),
      true,
    )
  }
  async function save(patch) {
    options = await call('configureVoice', { settings: { ...options, ...patch } })
    close()
    $('#studioStatus').textContent = status()
    notify('このサーバーの音声設定を保存しました。')
  }
  async function action(a, id) {
    const { demo, g, stopEpoch } = context()
    if (!g?.room) throw Error('ボイスに接続してください。')
    const session = g.room.session
    const fresh = () => {
      if (context().g?.room?.session !== session) throw Error('接続先が変わりました。')
    }
    switch (a) {
      case 'studioRead':
        return settingsPanel()
      case 'studioForgetPerson':
        people.splice(+id, 1)
        $('#voicePeople').innerHTML = peopleRows()
        return
      case 'studioAddPerson': {
        const uid = value('voiceUser').trim()
        if (!(demo ? /^u\d+$|^\d{15,22}$/ : /^\d{15,22}$/).test(uid))
          throw Error('ユーザー ID を入力してください。')
        people = [
          { id: uid, name: value('personVoice'), rate: +value('personRate') },
          ...people.filter((p) => p.id !== uid),
        ]
        $('#voicePeople').innerHTML = peopleRows()
        $('#voiceUser').value = ''
        return
      }
      case 'studioSaveRead': {
        if (value('voiceUser').trim()) throw Error('ユーザーをリストに追加するか、ID を空欄にしてください。')
        const dictionary = value('dictionary')
          .split(/\r?\n/)
          .filter((s) => s.trim())
          .map((s) => {
            const index = s.indexOf('=')
            if (index < 1) throw Error('「単語=読み」の形式で入力してください。')
            return [s.slice(0, index), s.slice(index + 1)]
          })
        return save({ dictionary, people })
      }
      case 'studioAlone':
        return dialog(
          '入退室のお知らせ・自動退出',
          check('announceVC', '参加者の入退室を VC で読み上げる', options.announce) +
            field(
              '入退室の声・速度',
              '<div class="flex voiceOptions">' +
                select('announceVoice', voices, options.name || value('synthName')) +
                select('announceRate', rates, options.rate) +
                '</div>',
            ) +
            field('参加者が Bot だけになったら自動退出（秒）', num('aloneVC', options.seconds, 0, 3600)) +
            '<small>10～3,600 秒で指定します。0 で無効にします。次回接続時にもこのサーバーで同じ設定を使います。</small>',
          btn('studioSaveAlone', '保存', Save, 'primary'),
        )
      case 'studioSaveAlone':
        if (!$('#aloneVC').reportValidity()) return
        return save({
          announce: on('announceVC'),
          seconds: +value('aloneVC'),
          name: value('announceVoice'),
          rate: +value('announceRate'),
        })
      case 'studioDevice':
      case 'studioProbe':
        return audioSettings(a === 'studioProbe')
      case 'studioSaveDevices':
        quiet(false)
        if (demo) demoSettings.get(demo).ptt = value('pttKey')
        else {
          localStorage.orbitPTT = value('pttKey')
          localStorage.orbitInput = value('orbitInput')
          localStorage.orbitOutput = value('orbitOutput')
        }
        close()
        $('#studioStatus').textContent = status()
        draw(g.room)
        return
      case 'studioRegister':
        return dialog(
          '効果音 ' + id + ' ・ Alt + ' + id,
          field('ボタン名（空欄ならファイル名）', input('padName', board[id]?.name, 'maxlength="32"')) +
            field('音声ファイル', '<input type="file" accept="audio/*" id="padFile">') +
            '<small>8 秒・5 MB まで。登録した音声をこの PC にコピーします。デモでは終了時に消えます。</small>',
          (board[id] ? btn('studioDelete', '削除', Trash2, 'red', id) : '') +
            btn('studioSavePad', '登録', Save, 'primary', id),
        )
      case 'studioSavePad':
      case 'studioDelete': {
        const next = { ...board }
        if (a === 'studioDelete') {
          if (!ask('登録した効果音を削除しますか？')) return
          delete next[id]
        } else {
          const file = $('#padFile').files[0]
          if (!file && !board[id]) throw Error('音声ファイルを選択してください。')
          if (file?.size > 5 * 1024 * 1024) throw Error('5 MB 以下の音声を選択してください。')
          const sound = file ? await decodeTrack(new OfflineAudioContext(2, 1, 48000), file) : board[id]
          if (sound.pcm.length > 192000 * 8) throw Error('8 秒以内の効果音を選んでください。')
          next[id] = { ...sound, name: value('padName').trim() || sound.name.slice(0, 32) }
        }
        fresh()
        board = demo ? next : await pads(key, next)
        if (demo) demoSettings.get(demo).boards.set(key, next)
        close()
        $('#soundGrid').innerHTML = soundGrid()
        return
      }
      case 'studioPad':
        if (!board[id]) return
        if (g.room.tracks.length >= 4) throw Error('同時に再生できる音声は 4 曲までです。')
        return voiceCall('play', { tracks: [board[id]] })
      case 'studioAppend': {
        const el = $('#queueFiles')
        if (!el.files.length || [...el.files].some((f) => f.size > 20 * 1024 * 1024 || !f.size))
          throw Error('1 曲 20 MB 以下の音声を選んでください。')
        if (el.files.length + queue.length > 12) throw Error('12 曲まで登録できます。')
        queue.push(...el.files)
        el.value = ''
        break
      }
      case 'studioUp':
      case 'studioDown':
        queue.splice(+id + (a === 'studioUp' ? -1 : 1), 0, ...queue.splice(+id, 1))
        break
      case 'studioRemove':
        queue.splice(+id, 1)
        break
      case 'studioNext':
        return voiceCall('nextMusic')
      case 'studioFade':
        return voiceCall('fadeMusic')
      case 'studioPlaylist': {
        if (!queue.length) throw Error('リストに曲を追加してください。')
        const ctx = new OfflineAudioContext(2, 1, 48000)
        const tracks = []
        let bytes = 0
        for (const file of queue) {
          const track = await decodeTrack(ctx, file)
          if (stopEpoch !== context().stopEpoch) return
          fresh()
          bytes += track.pcm.length
          if (bytes > 192000 * 600) throw Error('合計 10 分までです。')
          tracks.push(track)
        }
        return voiceCall('playlist', {
          tracks,
          loop: on('loopList'),
          shuffle: on('randomList'),
          fade: +value('fadeList'),
        })
      }
    }
    $('#playOrder').innerHTML = order()
  }
  return { load, tools, music, action, draw, clear, ptt, read: (text) => pronounce(text, options.dictionary) }
}
