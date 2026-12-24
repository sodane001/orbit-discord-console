import {
  Blocks,
  CalendarClock,
  CalendarPlus,
  Clock,
  Pencil,
  Trash2,
  Star,
  Play,
  Pause,
  Save,
  Send,
  ExternalLink,
  ClipboardPaste,
} from 'lucide'
import { normalizePost } from '../app/posts.cjs'

const repeats = [
  ['once', '1 回のみ'],
  ['daily', '毎日'],
  ['weekly', '毎週'],
]
const states = {
  waiting: '予約中',
  paused: '一時停止',
  sending: '送信中',
  sent: '送信済み',
  missed: '見送り',
  failed: '送信失敗',
  unknown: '送信結果を要確認',
}
const stamp = (at) => new Date(at).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })
const localTime = (at) => {
  const date = new Date(at)
  return new Date(at - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export function createOutbox(ui) {
  const {
    $,
    btn,
    ib,
    esc,
    title,
    field,
    input,
    select,
    value,
    icon,
    card,
    info,
    row,
    blank,
    ask,
    notify,
    dialog,
    close,
    call,
    context,
    findCh,
  } = ui
  let library, jobs, editor, from
  function clear() {
    library = { drafts: {}, templates: [], favorites: [] }
    jobs = []
    editor = from = null
  }
  clear()
  async function load() {
    clear()
    library = await call('postLibrary')
  }
  function draft(id) {
    return library.drafts[id] || ''
  }
  // The schedule list can launch an editor for a different channel from
  // the one still open behind the dialog. Never write through that other field.
  function draftInput(id) {
    if ($('#histBody') && context().archive.channel() === id) return $('#histBody')
    if ($('#body') && value('dest') === id) return $('#body')
    return null
  }
  function clearSent(id, submitted) {
    const el = draftInput(id)
    if (el && el.value !== submitted) return
    if (draft(id) === submitted) remember(id, '')
    if (el) {
      el.value = ''
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  function remember(id, text) {
    if (!id || draft(id) === text) return
    library.drafts[id] = text
    call('draft', { channel: id, text }).catch((e) => notify('下書きを保存できません。' + e.message, true))
  }
  function star(id) {
    const yes = library.favorites.includes(id)
    return ib('outStar', yes ? 'お気に入りから外す' : 'お気に入りに追加', Star, id, yes ? 'starred' : '')
  }
  function tools(id, inline = false) {
    return (
      star(id) +
      (inline
        ? ib('outEdit', 'Embed・定型文・予約投稿', Blocks, id) +
          ib('outJobs', '送信予約の一覧', CalendarClock, id)
        : btn('outEdit', 'Embed・定型文', Blocks, 'link', id) +
          ib('outJobs', '送信予約の一覧', CalendarClock, id))
    )
  }
  function favorites() {
    const channels = library.favorites.map(findCh).filter((c) => c?.text)
    return channels.length
      ? card(
          title(icon(Star, 17) + ' お気に入り') +
            '<div class="flex wrap">' +
            channels
              .map((c) =>
                btn('openHistory', esc((c.voice ? 'VC　' : '# ') + c.name), null, 'soft favoriteLink', c.id),
              )
              .join('') +
            '</div>',
          'favorites',
        )
      : ''
  }
  function channels() {
    return context()
      .g.channels.filter((c) => c.text && !c.archived)
      .map((c) => [c.id, (c.voice ? 'VC　' : '# ') + c.name])
  }
  function read() {
    return Object.fromEntries(
      ['content', 'title', 'description', 'color', 'image', 'footer', 'label', 'url'].map((k) => [
        k,
        value('out-' + k),
      ]),
    )
  }
  function preview() {
    if (!$('#outPreview')) return
    const post = read()
    const c = findCh(value('outChannel'))
    const rich = post.title || post.description || post.image || post.footer
    const picture = /^https:\/\/cdn\.discordapp\.com\//i.test(post.image)
      ? '<img alt="カード画像" referrerpolicy="no-referrer" src="' + esc(post.image) + '">'
      : post.image
        ? '<small class="note">外部画像　' + esc(post.image) + '</small>'
        : ''
    $('#outPreview').innerHTML = `<small>プレビュー　${esc(c?.name || '送信先を指定')}</small>
      <div class="mockPost stack tight"><b>${esc(context().user.name)} <span class="tag">BOT</span></b>${post.content ? '<div class="message">' + esc(post.content) + '</div>' : ''}
      ${
        rich
          ? `<div class="embedPreview stack tight"><svg aria-hidden="true" width="4" height="100%"><rect width="100%" height="100%" fill="${esc(post.color)}"/></svg>
        ${post.title ? '<b>' + esc(post.title) + '</b>' : ''}${post.description ? '<div class="message">' + esc(post.description) + '</div>' : ''}
        ${picture}${post.footer ? '<small>' + esc(post.footer) + '</small>' : ''}</div>`
          : ''
      }
      ${post.label ? '<div><span class="tag">' + esc(post.label) + icon(ExternalLink, 14) + '</span><small>' + esc(post.url) + '</small></div>' : ''}</div>`
    $('#outSchedule').hidden = !value('outMode')
    $('#outSubmit').innerHTML = value('outMode')
      ? btn('outPlan', '予約を保存', CalendarPlus, 'primary')
      : btn('outSend', '今すぐ送信', Send, 'primary')
  }
  function templates(selected = '') {
    return select(
      'outTemplate',
      [['', '保存済みの定型文を選択'], ...library.templates.map((t) => [t.id, t.name])],
      selected,
      'aria-label="保存済みの定型文"',
    )
  }
  function edit(channel, job) {
    const post = job?.post || { content: draft(channel) }
    editor = job?.id || null
    from = channel
    const available = channels()
    if (!available.length) throw Error('送信できるチャンネルがありません。')
    if (!available.some(([id]) => id === channel)) available.unshift(['', '送信先を選択してください'])
    dialog(
      editor ? '送信予約を編集' : '投稿を作成',
      `<div id="outbox" class="split">
      <div class="stack tight">
        ${field('送信先', select('outChannel', available, channel))}
        ${field('メッセージ', `<textarea id="out-content" rows="3" maxlength="2000" placeholder="通常の投稿本文">${esc(post.content)}</textarea>`)}
        <div class="between"><b>Embed カード</b><label class="flex">色 ${input('out-color', post.color || '#7760ed', 'type="color"')}</label></div>
        ${input('out-title', post.title, 'maxlength="256" placeholder="タイトル" aria-label="タイトル"')}
        <textarea id="out-description" rows="4" maxlength="4096" placeholder="カード本文" aria-label="カード本文">${esc(post.description)}</textarea>
        ${input('out-image', post.image, 'type="url" maxlength="2048" placeholder="画像の HTTPS URL" aria-label="画像 URL"')}
        ${input('out-footer', post.footer, 'maxlength="2048" placeholder="フッター" aria-label="フッター"')}
        <small>Discord CDN の画像のみプレビューで表示します。ほかの画像は URL で確認できます。</small>
        <b>リンクボタン</b>
        ${input('out-label', post.label, 'maxlength="80" placeholder="ボタン名" aria-label="ボタン名"')}
        ${input('out-url', post.url, 'type="url" maxlength="512" placeholder="リンク先の HTTPS URL" aria-label="リンク先"')}
      </div>
      <div class="stack tight">
        <div id="outPreview" aria-label="プレビュー"></div>
        ${title('定型文')}
        <div class="flex">${templates()}${ib('outUse', '定型文を読み込む', ClipboardPaste)}${ib('outDropTemplate', '定型文を削除', Trash2, '', 'red')}</div>
        <div class="flex">${input('outName', '', 'maxlength="50" placeholder="定型文の名前" aria-label="定型文の名前"')}${btn('outSaveTemplate', '保存', Save)}</div>
        ${field(
          '送信方法',
          select(
            'outMode',
            editor
              ? [['plan', '予約投稿']]
              : [
                  ['', '今すぐ送信'],
                  ['plan', '予約投稿'],
                ],
            editor ? 'plan' : '',
          ),
        )}
        <div id="outSchedule" class="stack tight">
          ${field('送信日時（PC の現地時間）', input('outAt', localTime(job?.at || Date.now() + 3600000), 'type="datetime-local" required'))}
          ${field('繰り返し', select('outRepeat', repeats, job?.repeat || 'once'))}
          <small>接続中に送信します。10 分を超えて遅れた回は見送ります。保存すると一時停止中の予約も再開します。</small>
        </div>
      </div></div>`,
      btn('outReview', 'プレビュー', Blocks, 'link') +
        '<small class="grow">メンション通知・返信・添付なし</small>' +
        (!editor ? btn('outPaste', '本文を下書きに戻す', ClipboardPaste) : '') +
        '<div id="outSubmit"></div>',
      true,
    )
    preview()
  }
  function scheduleList(id, items) {
    jobs = items || jobs
    from = id
    const sorted = [...jobs].sort(
      (a, b) => Number(b.state === 'waiting') - Number(a.state === 'waiting') || a.at - b.at,
    )
    dialog(
      '送信予約',
      '<small>送信には Orbit の起動と対象 Bot の接続が必要です。時刻は PC の現地時間です。送信失敗・結果不明の場合は投稿履歴を確認し、日時を再設定してください。</small>' +
        '<div class="list">' +
        (sorted
          .map((job) => {
            const ch = findCh(job.channel)
            const pause = job.state === 'paused'
            const text = job.post.title || job.post.content || job.post.description || '画像'
            const last = job.last ? ' ・ 前回 ' + states[job.last.state] + ' ' + stamp(job.last.time) : ''
            return row(
              info(
                (ch?.name || '不明なチャンネル') + '　' + text.slice(0, 42),
                stamp(job.at) + ' ・ ' + repeats.find(([r]) => r === job.repeat)[1] + last,
              ),
              '<span class="tag ' +
                (job.state === 'waiting' ? 'green' : '') +
                '">' +
                states[job.state] +
                '</span>' +
                (['waiting', 'paused'].includes(job.state)
                  ? ib('outPause', pause ? '再開' : '一時停止', pause ? Play : Pause, job.id)
                  : '') +
                ib('outEditJob', '予約を編集', Pencil, job.id) +
                ib('outDropJob', '予約を削除', Trash2, job.id, 'red'),
            )
          })
          .join('') || blank('予約はありません。')) +
        '</div>',
      btn('outJobs', '更新', Clock, '', id) + btn('outNew', '新規予約', CalendarPlus, 'primary', id),
      true,
    )
  }
  async function action(a, id) {
    switch (a) {
      case 'outReview':
        $('#outPreview').parentElement.scrollTop = 0
        return
      case 'outStar': {
        const enabled = !library.favorites.includes(id)
        library.favorites = await call('favorite', { channel: id, enabled })
        document.querySelectorAll('[data-do="outStar"]').forEach((el) => {
          el.outerHTML = star(el.dataset.id)
        })
        if ($('#homeFavorites')) $('#homeFavorites').innerHTML = favorites()
        notify(enabled ? 'お気に入りに追加しました。' : 'お気に入りから外しました。')
        return
      }
      case 'outEdit':
        return edit(id)
      case 'outNew':
        edit(id)
        $('#outMode').value = 'plan'
        return preview()
      case 'outUse':
      case 'outDropTemplate': {
        const t = library.templates.find((t) => t.id === value('outTemplate'))
        if (!t) throw Error('定型文を選択してください。')
        if (a === 'outUse') {
          for (const [k, v] of Object.entries(t.post)) $('#out-' + k).value = v
          $('#outName').value = t.name
          return preview()
        }
        if (!ask('定型文「' + t.name + '」を削除しますか？')) return
        library.templates = await call('dropTemplate', { id: t.id })
        $('#outTemplate').outerHTML = templates()
        $('#outName').value = ''
        return
      }
      case 'outSaveTemplate': {
        const name = value('outName').trim()
        const prev = library.templates.find((t) => t.name === name)
        if (prev && !ask('「' + name + '」を上書きしますか？')) return
        library.templates = await call('saveTemplate', { name, id: prev?.id, post: read() })
        $('#outTemplate').outerHTML = templates(library.templates[0].id)
        notify('定型文を保存しました。')
        return
      }
      case 'outPaste': {
        if (value('outChannel') !== from) throw Error('元の投稿先でのみ下書きに戻せます。')
        const input = draftInput(from)
        const text = value('out-content')
        if (!input) {
          const name = findCh(from)?.name
          if (!name) throw Error('チャンネルを選択してください。')
          if (draft(from) && draft(from) !== text && !ask('「' + name + '」の下書きを上書きしますか？'))
            return
          remember(from, text)
          close()
          return notify('「' + name + '」の下書きを更新しました。')
        }
        input.value = text
        input.dispatchEvent(new Event('input', { bubbles: true }))
        close()
        input.focus()
        return
      }
      case 'outJobs':
        return scheduleList(id, await call('schedules'))
      case 'outEditJob': {
        const job = jobs.find((j) => j.id === id)
        return edit(job.channel, job)
      }
      case 'outPause':
      case 'outDropJob':
        if (a === 'outDropJob' && !ask('この予約を削除しますか？ 送信済みの投稿は残ります。')) return
        return scheduleList(from, await call(a === 'outPause' ? 'pauseSchedule' : 'dropSchedule', { id }))
      case 'outSend':
      case 'outPlan': {
        const channel = value('outChannel')
        const c = findCh(channel)
        if (!c || c.archived) throw Error('送信先を指定してください。')
        const post = normalizePost(read())
        const at = new Date(value('outAt')).getTime(),
          repeat = value('outRepeat')
        if (a === 'outPlan' && !(at > Date.now())) throw Error('現在より後の日時を入力してください。')
        const when =
          a === 'outPlan'
            ? stamp(at) + '（' + repeats.find(([k]) => k === repeat)[1] + '）に予約'
            : '今すぐ送信'
        if (
          !ask(
            '「' +
              c.name +
              '」に' +
              when +
              'しますか？\n\n' +
              (post.title || post.content || post.description || post.image).slice(0, 120),
          )
        )
          return
        if (a === 'outPlan') {
          const list = await call('schedule', { channel, post, at, repeat, id: editor })
          scheduleList(channel, list)
          return notify('予約を保存しました。')
        }
        const submitted = draft(channel)
        await call('sendPost', { channel, post })
        if (submitted && submitted.trim() === post.content && channel === from) clearSent(channel, submitted)
        close()
        if (context().archive.active() && context().archive.channel() === channel)
          await context().archive.load()
        notify(c.name + ' に投稿しました。')
      }
    }
  }
  return { action, preview, remember, clearSent, draft, favorites, tools, star, load, clear }
}
