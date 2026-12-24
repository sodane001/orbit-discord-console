import {
  bodyText,
  postText,
  emptyPost,
  canReadHistory,
  canPreviewAttachment,
  isSpoilerAttachment,
} from './message'
import {
  History,
  CalendarDays,
  Reply,
  SmilePlus,
  MoreHorizontal,
  Pin,
  Copy,
  ArrowUpToLine,
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Link2,
  Pencil,
  Trash2,
  Hash,
  Volume2,
  Search,
  RefreshCw,
  X,
  SlidersHorizontal,
  Paperclip,
  Send,
  MessageCircle,
  AudioLines,
  AtSign,
  FileText,
  Image,
  Check,
  CornerUpLeft,
} from 'lucide'

const $ = (s) => document.querySelector(s)
const kinds = [
  ['', 'すべての投稿'],
  ['file', '添付あり'],
  ['image', '画像'],
  ['video', '動画'],
  ['sound', '音声'],
  ['link', 'リンク'],
  ['pinned', 'ピン留め'],
  ['embed', '埋め込み'],
  ['poll', '投票'],
  ['sticker', 'スタンプ'],
  ['bot', 'Bot'],
  ['user', 'ユーザー'],
  ['webhook', 'Webhook'],
]
const emoji = ['👍', '❤️', '🎉', '😂', '👀', '✅', '🙏', '🔥']
const day = (t) =>
  new Date(t).toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  })
const clock = (t) =>
  new Date(t).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', hour12: false })
function midnight(s, offset = 0) {
  if (!s) return undefined
  const d = new Date(s + 'T00:00:00')
  d.setDate(d.getDate() + offset)
  if (!Number.isFinite(d.getTime())) throw Error('日付を確認してください。')
  return d.getTime()
}
function size(n) {
  return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? Math.ceil(n / 1024) + ' KB' : n + ' B'
}
export function createHistory({
  outbox,
  esc,
  icon,
  ib,
  btn,
  avatar,
  select,
  input,
  field,
  value,
  blank,
  notify,
  call,
  local,
  dialog,
  close,
  ask,
  context,
  setDest,
}) {
  let channel,
    inline = false,
    scope = '',
    page,
    query = {},
    back = [],
    reply,
    newCount = 0,
    postId
  let filters = {},
    returnTo
  const env = () => context()
  const target = () => env().g.channels.find((c) => c.id === channel)
  const get = (id) => page?.items.find((m) => m.id === id)
  const active = () => !!$('#history') && !!channel
  function reset() {
    page = null
    channel = null
    query = {}
    back = []
    reply = null
    newCount = 0
    filters = {}
    postId = null
    scope = ''
    returnTo = null
  }
  function choices() {
    const list = env().g.channels.filter((c) => c.text && (!scope || (scope === 'vc') === c.voice))
    return list.map((c) => {
      const parent = env().g.channels.find((x) => x.id === c.parent)
      const tag = c.voice ? 'VC　' : c.type === 0 || c.type === 5 ? '# ' : 'スレッド　'
      return [c.id, tag + (parent ? parent.name + ' / ' : '') + c.name]
    })
  }
  function template(id, embedded = false) {
    reset()
    inline = embedded
    channel = id
    const intent = canReadHistory(env().user)
    const c = target()
    if (!c)
      return (
        blank('投稿を閲覧できるチャンネルがありません。') +
        btn('threads', 'スレッド・フォーラム', MessageCircle)
      )
    return `<section id="history" class="historyPanel ${inline ? 'inVoice' : ''}">
    <div class="historyTools">
      <div class="hbar">
        ${
          inline
            ? `<h3 class="grow">${icon(Volume2)} ${esc(c.name)} の履歴</h3>`
            : `<div class="scopeTabs">${btn('histScope', 'すべて', null, 'chosen', '')}${btn('histScope', 'テキスト', Hash, '', 'text')}${btn('histScope', 'VC', Volume2, '', 'vc')}</div>
        <div class="grow">${select('historyChannel', choices(), id, 'aria-label="履歴を表示するチャンネル"')}</div>`
        }
        ${!inline ? ib('threads', 'スレッド・フォーラム', MessageCircle) : ''}${btn('histJump', '日付・ID', CalendarDays)}${btn('histPins', 'ピン留め', Pin)}${ib('histRefresh', '再読み込み', RefreshCw)}
        ${inline ? ib('histExit', '通話画面に戻る', X) : ''}
      </div>
      <div id="histSearchBar" class="hbar searchBar" ${intent ? '' : 'hidden'}><div class="finder grow">${icon(Search, 17)}${input('histTerm', '', 'type="search" maxlength="1024" placeholder="このチャンネルの過去の投稿を検索" aria-label="キーワード"')}</div>
        ${select('histKind', kinds, '', 'aria-label="投稿の種類"')}${btn('histFilters', '投稿者・期間', SlidersHorizontal)}${btn('histSearch', '検索', Search, 'primary')}</div>
      <small class="intentHint" ${intent ? 'hidden' : ''}>他の人や Bot の投稿本文と検索には Message Content Intent が必要です。${btn('contentHelp', '本文の設定', SlidersHorizontal, 'soft')}</small>
      <div id="histSummary" class="between"></div>
    </div>
    <div id="postList" tabindex="0" aria-label="投稿履歴">${blank('履歴を読み込んでいます…')}</div>
    <div class="historyBottom">
      <div id="histPager" class="between"></div>
      <div id="replyBox" hidden></div>
      <small id="archivedNotice" ${c.archived ? '' : 'hidden'}>アーカイブ済みスレッドのため閲覧専用です。</small>
      <div class="hbar histSend" ${c.archived ? 'hidden' : ''}><label class="file" title="ファイルを添付">${icon(Paperclip)}<input type="file" id="histFile" hidden></label>
      <textarea id="histBody" rows="1" maxlength="2000" aria-label="投稿内容" placeholder="${esc(c.name)} にメッセージを送信…">${esc(outbox.draft(channel))}</textarea>
      <div class="hbar" id="postTools">${outbox.tools(channel, true)}</div>
      ${btn('histSend', '送信', Send, 'primary')}</div>
      <div id="histFileName" hidden></div>
    </div></section>`
  }
  function attachments(m) {
    return (m.files || [])
      .map((file, i) => {
        const f = typeof file === 'string' ? { name: file } : file
        const preview = canPreviewAttachment(f)
        return `<button class="fileChip" data-do="histFile" data-id="${m.id}-${i}">${icon(f.image ? Image : FileText, 16)}<span>${esc(f.name)}</span><small>${f.size != null ? size(f.size) : ''}</small>${preview ? '<small>表示</small>' : ''}</button>`
      })
      .join('')
  }
  function renderPost(m) {
    const reactions = (m.reactions || [])
      .map((r) => `<span class="reaction ${r.me ? 'mine' : ''}">${esc(r.name)} ${r.count}</span>`)
      .join('')
    const body = bodyText(m)
    const embeds = (m.embeds || []).map((e) => '<div class="postEmbed">' + esc(e) + '</div>').join('')
    const line = body
      ? esc(body)
      : embeds || m.files?.length
        ? ''
        : emptyPost(m, env().user, btn, 'histOpen', env().demo)
    return `<article class="post ${query.dir === 'around' && query.cursor === m.id ? 'focusedPost' : ''}" id="post-${m.id}">
   ${avatar(m)}
   <div class="grow">
    <div class="postBy"><button class="author" data-do="histAuthor" data-id="${m.id}" title="投稿者の情報">${esc(m.name)}</button>${m.bot ? '<span class="botLabel">BOT</span>' : ''}
    <time>${clock(m.time)}</time>${m.edited ? '<small>編集済み</small>' : ''}${m.pinned ? icon(Pin, 14) : ''}</div>
    ${m.reply ? btn('histContext', '返信元を表示', CornerUpLeft, 'link replyRef', m.reply) : ''}
    <div class="message">${line}</div>${embeds}${attachments(m)}
    ${reactions ? '<div class="postReactions">' + reactions + '</div>' : ''}
   </div>
   <div class="postTools ${target().archived ? 'archived' : ''}">
    ${ib('histReply', '返信', Reply, m.id)}${ib('histReact', 'リアクション', SmilePlus, m.id)}${ib('pin', m.pinned ? 'ピン留めを解除' : 'ピン留め', Pin, m.id, m.pinned ? 'selectedPin' : '')}
    ${m.own ? ib('editMessage', '投稿を編集', Pencil, m.id) : ''}
    ${ib('histMore', 'その他の操作', MoreHorizontal, m.id)}
    ${m.own ? ib('deleteMessage', '削除', Trash2, m.id, 'red') : ''}
   </div></article>`
  }
  function summary() {
    const q = query
    let label =
      q.mode === 'pins'
        ? 'ピン留め一覧'
        : q.mode === 'search'
          ? '検索結果　約 ' + page.total + ' 件'
          : {
              first: '最初の投稿から',
              around: '指定した投稿の前後',
              date: q.label + ' までの投稿',
              before: '過去の投稿',
              after: '新しい投稿',
            }[q.dir] || '最新の投稿'
    const detail = [
      q.term ? '「' + q.term + '」' : '',
      q.kind ? kinds.find(([k]) => k === q.kind)?.[1] : '',
      q.author ? '投稿者 ' + q.author : '',
      q.dates,
      q.indexing || page.indexing ? '検索準備中の履歴あり' : '',
    ]
      .filter(Boolean)
      .join(' ・ ')
    const count = q.mode === 'search' && page.total > 10000 ? '　日付で絞り込むと 1 万件目以降も探せます' : ''
    $('#histSummary').innerHTML =
      `<div class="histLabel">${icon(History, 16)} <b>${esc(label)}</b><small title="${esc(detail)}">${esc(detail + count)}</small></div>
   <div class="hbar">${returnTo ? btn('histReturn', returnTo.query.mode === 'pins' ? 'ピン一覧へ' : '検索結果へ', CornerUpLeft, 'link') : ''}${newCount ? btn('histLatest', '新着 ' + newCount + ' 件', null, 'soft') : ''}
   ${q.mode || q.dir ? btn('histLatest', '最新に戻る', X, 'link') : ''}
   ${page.items.length && !target().archived ? btn('histBatch', '一括削除', Trash2, 'link red') : ''}</div>`
  }
  function draw() {
    if (!active()) return
    summary()
    const list = $('#postList')
    let previous = ''
    list.innerHTML =
      page.items
        .map((m) => {
          const name = day(m.time)
          const header = previous === name ? '' : '<div class="postDay">' + esc(name) + '</div>'
          previous = name
          return header + renderPost(m)
        })
        .join('') ||
      blank(
        query.mode === 'search'
          ? '一致する投稿はありません。'
          : query.mode === 'pins'
            ? 'ピン留めされた投稿はありません。'
            : query.dir === 'date'
              ? '指定日以前の投稿は見つかりません。'
              : '投稿はありません。',
      )
    const search = query.mode === 'search',
      pins = query.mode === 'pins',
      paged = search || pins
    const prev = paged ? back.length : page.next
    const count = page.items.length
    $('#histPager').innerHTML = paged
      ? btn('histPrev', '前のページ', ChevronLeft, '', '', !prev) +
        `<small>${back.length + 1} ページ　・　${count} 件</small>` +
        btn('histNext', '次のページ', ChevronRight, '', '', !page.more)
      : '<div class="hbar">' +
        btn('histLatest', '最新', ArrowUpToLine, '', '', !query.dir) +
        btn('histPrev', '新しい投稿', ChevronLeft, '', '', !prev || !count) +
        '</div>' +
        `<small>${count} 件を表示</small>` +
        '<div class="hbar">' +
        btn('histNext', '古い投稿', ChevronRight, '', '', !page.more || !count) +
        btn('histFirst', '最初', ArrowDownToLine, '', '', query.dir === 'first') +
        '</div>'
    list.scrollTop = 0
    if (query.dir === 'around') {
      const el = $('#post-' + query.cursor)
      if (el) list.scrollTop = el.offsetTop - list.clientHeight / 2 + el.offsetHeight / 2
    }
  }
  function clearSearch() {
    filters = {}
    if ($('#histTerm')) {
      $('#histTerm').value = ''
      $('#histKind').value = ''
      $('[data-do="histFilters"]').classList.remove('selectedPin')
    }
  }
  async function load(q = {}, stack = []) {
    const initial = !page
    try {
      const data = await call('history', { channel, query: q })
      if (!data.items.length && page?.items.length && ['after', 'before'].includes(q.dir)) {
        if (q.dir === 'before') page.more = false
        else page.next = false
        draw()
        notify('これ以上の投稿はありません。')
        return
      }
      if (q.dir === 'around' && query.mode)
        returnTo = { query, back, scroll: $('#postList').scrollTop, filters: { ...filters } }
      if (!['around', 'after', 'before'].includes(q.dir)) returnTo = null
      page = data
      query = q
      back = stack
      if (!q.mode) clearSearch()
      if (!q.dir && !q.mode) newCount = 0
      draw()
    } catch (e) {
      if (!initial) throw e
      $('#postList').innerHTML = blank(esc(e.message)) + btn('histRefresh', '再試行', RefreshCw)
      $('#histSummary').innerHTML = ''
      $('#histPager').innerHTML = ''
    }
  }
  function pick(id) {
    if (!target() || !choices().some(([v]) => v === id)) return
    channel = id
    setDest(id)
    page = null
    query = {}
    back = []
    newCount = 0
    returnTo = null
    $('#archivedNotice').hidden = !target().archived
    $('.histSend').hidden = !!target().archived
    clearSearch()
    setReply(null)
    $('#histBody').value = outbox.draft(channel)
    $('#postTools').innerHTML = outbox.tools(channel, true)
    $('#histBody').placeholder = target().name + ' にメッセージを送信…'
    $('#histFile').value = ''
    showFile()
    $('#postList').innerHTML = blank('読み込み中…')
    return load()
  }
  function showFile() {
    const file = $('#histFile').files[0],
      el = $('#histFileName')
    el.hidden = !file
    el.innerHTML = file
      ? esc(file.name) + ' ・ ' + size(file.size) + ib('histRemoveFile', '添付を解除', X)
      : ''
  }
  function setReply(m) {
    reply = m
    $('#replyBox').hidden = !m
    $('#replyBox').innerHTML = m
      ? icon(Reply, 15) +
        '<span>' +
        esc(m.name) +
        ' に返信　' +
        esc(postText(m).slice(0, 70)) +
        '</span>' +
        ib('histCancel', '返信を取り消す', X)
      : ''
  }
  function params(m) {
    return { channel, message: m.id }
  }
  function search() {
    const term = value('histTerm').trim(),
      kind = value('histKind')
    if (!term && !kind && !filters.author && !filters.start && !filters.end) return load()
    return load({
      mode: 'search',
      offset: 0,
      term,
      kind,
      author: filters.author,
      from: midnight(filters.start),
      until: midnight(filters.end, 1),
      dates: filters.start || filters.end ? (filters.start || '') + ' ～ ' + (filters.end || '') : '',
    })
  }
  function requireIntent() {
    if (!canReadHistory(env().user))
      throw Error('検索には Message Content Intent を有効にして接続してください。')
  }
  function copy(text) {
    return local('copyText', { text }).then(() => notify('コピーしました。'))
  }
  function details(m, body) {
    postId = m.id
    dialog(
      m.name + ' の投稿',
      `<div class="postPreview"><small>${esc(day(m.time))} ${clock(m.time)}</small><div class="message">${esc(postText(m).slice(0, 250) || '（本文なし）')}</div></div>` +
        body,
    )
  }
  async function execute(a, id) {
    const m = get(id)
    const demo = env().demo
    switch (a) {
      case 'histBatch': {
        if (!page?.items.length) throw Error('削除できる投稿がありません。')
        return dialog(
          '一括削除 ・ ' + target().name,
          '<p>表示中の ' +
            page.items.length +
            ' 件から選んでください。キーワードや投稿者・期間で絞り込むには、先に履歴を検索します。</p>' +
            '<div class="between">' +
            btn('histBatchCheck', 'ピン留め以外を選択', Check) +
            btn('histBatchNone', '選択を解除', X, 'link') +
            '</div>' +
            '<div class="batchPosts">' +
            page.items
              .map(
                (m) =>
                  `<label class="batchPost flex"><input type="checkbox" value="${esc(m.id)}" ${m.pinned ? 'data-pinned' : ''}>
             <span class="grow"><small>${esc(m.name)} ・ ${esc(day(m.time))} ${clock(m.time)}${m.pinned ? ' ・ ピン留め' : ''}</small>
             ${esc(postText(m).slice(0, 120) || m.files[0]?.name || '（本文なし）')}</span></label>`,
              )
              .join('') +
            '</div>',
          '<small class="grow">削除は元に戻せません。古い投稿は 1 件ずつ処理します。</small>' +
            btn('histBatchDelete', '選択した投稿を削除', Trash2, 'red'),
          true,
        )
      }
      case 'histBatchCheck':
      case 'histBatchNone':
        for (const el of document.querySelectorAll('.batchPost input'))
          el.checked = a === 'histBatchCheck' && !el.hasAttribute('data-pinned')
        return
      case 'histBatchDelete': {
        const ids = [...document.querySelectorAll('.batchPost input:checked')].map((el) => el.value)
        if (!ids.length) throw Error('削除する投稿を選択してください。')
        const pins = ids.filter((id) => get(id)?.pinned).length
        if (
          !ask(
            '「' +
              target().name +
              '」の ' +
              ids.length +
              ' 件を削除しますか？' +
              (pins ? ' ピン留め ' + pins + ' 件を含みます。' : '') +
              ' 元に戻せません。',
          )
        )
          return
        const result = await call('bulkDelete', { channel, ids })
        if (reply && result.done.includes(reply.id)) setReply(null)
        close()
        await load(query, back)
        notify(
          '削除処理を完了しました。成功 ' +
            result.done.length +
            ' 件 ・ 失敗 ' +
            result.failed.length +
            ' 件',
          !!result.failed.length,
        )
        return
      }
      case 'histScope': {
        const old = scope
        scope = id
        const list = choices()
        if (!list.length) {
          scope = old
          return notify('該当するチャンネルはありません。')
        }
        const next = list.some(([v]) => v === channel) ? channel : list[0][0]
        if (next !== channel && !canSwitch()) {
          scope = old
          return
        }
        document
          .querySelectorAll('.scopeTabs button')
          .forEach((b) => b.classList.toggle('chosen', b.dataset.id === id))
        $('#historyChannel').outerHTML = select(
          'historyChannel',
          list,
          next,
          'aria-label="履歴を表示するチャンネル"',
        )
        if (next !== channel) return pick(next)
        return
      }
      case 'histRefresh':
        return load(query, back)
      case 'histReturn': {
        const saved = returnTo
        await load(saved.query, saved.back)
        if (saved.query.mode === 'search') {
          filters = saved.filters
          $('#histTerm').value = query.term || ''
          $('#histKind').value = query.kind || ''
          $('[data-do="histFilters"]').classList.toggle(
            'selectedPin',
            !!(filters.author || filters.start || filters.end),
          )
        }
        $('#postList').scrollTop = saved.scroll
        return
      }
      case 'histLatest':
        return load()
      case 'histFirst':
        return load({ dir: 'first' })
      case 'histPins':
        clearSearch()
        return load({ mode: 'pins' })
      case 'histNext':
        if (query.mode === 'search') return load({ ...query, offset: page.next }, [...back, query])
        if (query.mode === 'pins') return load({ ...query, cursor: page.next }, [...back, query])
        return load({ dir: 'before', cursor: page.items.at(-1).id })
      case 'histPrev':
        if (query.mode) return load(back.at(-1), back.slice(0, -1))
        return load({ dir: 'after', cursor: page.items[0].id })
      case 'histSearch':
        return search()
      case 'histFilters':
        return dialog(
          '検索条件',
          field(
            '投稿者のユーザー ID',
            input('histAuthor', filters.author, 'placeholder="投稿者の名前をクリックしても指定できます"'),
          ) +
            '<div class="split">' +
            field('開始日', input('histFrom', filters.start, 'type="date" min="2015-01-01"')) +
            field('終了日', input('histUntil', filters.end, 'type="date" min="2015-01-01"')) +
            '</div>',
          btn('histClear', '条件を解除', X) + btn('histApply', '検索', Search, 'primary'),
        )
      case 'histClear':
        clearSearch()
        close()
        return load()
      case 'histApply': {
        const author = value('histAuthor').trim(),
          start = value('histFrom'),
          end = value('histUntil')
        if (author && !demo && !/^\d{15,22}$/.test(author))
          throw Error('数字のユーザー ID を入力してください。')
        if (start && end && start > end) throw Error('開始日と終了日を確認してください。')
        filters = { author, start, end }
        close()
        $('[data-do="histFilters"]').classList.toggle('selectedPin', !!(author || start || end))
        return search()
      }
      case 'histJump':
        return dialog(
          '過去の投稿へ移動',
          field('指定した日までの投稿を表示', input('jumpDate', '', 'type="date" min="2015-01-01"')) +
            btn('histByDate', '日付へ移動', CalendarDays, 'soft') +
            field(
              'このチャンネルの投稿 ID またはリンク',
              input('jumpId', '', 'placeholder="メッセージリンクを貼り付け"'),
            ) +
            btn('histById', '投稿の前後を表示', History, 'soft'),
        )
      case 'histByDate': {
        const label = value('jumpDate'),
          until = midnight(label, 1)
        if (!until) throw Error('日付を選択してください。')
        close()
        return load({ dir: 'date', until, label })
      }
      case 'histById': {
        const text = value('jumpId').trim()
        const link = text.match(
          /^https:\/\/(?:(?:canary|ptb)\.)?discord\.com\/channels\/(\d+)\/(\d+)\/(\d+)(?:\?.*)?$/,
        )
        if (link && (link[1] !== env().g.id || link[2] !== channel))
          throw Error('現在のチャンネルのリンクを指定してください。')
        const cursor = link ? link[3] : text
        if (!/^\d{1,20}$/.test(cursor)) throw Error('投稿 ID またはメッセージリンクを指定してください。')
        close()
        return load({ dir: 'around', cursor })
      }
      case 'histContext':
        close()
        return load({ dir: 'around', cursor: id })
      case 'histAuthor':
        return dialog(
          m.name,
          field('ユーザー ID', input('copyAuthor', m.author, 'readonly')) +
            '<p>@' +
            esc(m.tag || m.name) +
            '</p>',
          btn('histUserCopy', 'ID をコピー', Copy, '', id) +
            btn('histUserSearch', 'この人の投稿', Search, 'primary', id, !canReadHistory(env().user)),
        )
      case 'histUserCopy':
        return copy(m.author)
      case 'histUserSearch':
        requireIntent()
        close()
        clearSearch()
        filters.author = m.author
        $('[data-do="histFilters"]').classList.add('selectedPin')
        return search()
      case 'histRemoveFile':
        $('#histFile').value = ''
        return showFile()
      case 'histReply':
        setReply(m)
        $('#histBody').focus()
        return
      case 'histCancel':
        return setReply(null)
      case 'histSend': {
        const submitted = value('histBody'),
          content = submitted.trim(),
          f = $('#histFile').files[0]
        if (!content && !f) throw Error('本文かファイルを指定してください。')
        if (f?.size === 0) throw Error('0 バイトのファイルは添付できません。')
        if (f?.size > 10 * 1024 * 1024) throw Error('添付は 10 MB 以下にしてください。')
        const p = { content, channel, reply: reply?.id }
        if (f) p.file = { bytes: new Uint8Array(await f.arrayBuffer()), name: f.name }
        await call('send', p)
        outbox.clearSent(p.channel, submitted)
        if (channel !== p.channel || !active()) return
        setReply(null)
        if (f && $('#histFile')?.files[0] === f) $('#histFile').value = ''
        showFile()
        notify(target().name + ' に送信しました。')
        return load()
      }
      case 'histReact':
        return details(
          m,
          '<div class="emojiBar">' +
            emoji
              .map((x, i) =>
                btn(
                  'histEmoji',
                  x,
                  null,
                  m.reactions?.some((r) => r.name === x && r.me) ? 'chosen' : '',
                  String(i),
                ),
              )
              .join('') +
            '</div><small>選択済みの絵文字を押すと Bot のリアクションを取り消します。</small>',
        )
      case 'histEmoji': {
        const post = get(postId),
          symbol = emoji[Number(id)]
        const list = (post.reactions ??= [])
        const r = list.find((r) => r.name === symbol && !r.custom)
        await call('reaction', { ...params(post), emoji: symbol, remove: !!r?.me })
        if (r) {
          r.count += r.me ? -1 : 1
          r.me = !r.me
        } else list.push({ name: symbol, count: 1, me: true })
        post.reactions = list.filter((r) => r.count)
        close()
        return replacePost(post)
      }
      case 'histFile':
      case 'histRevealFile': {
        const [key, n] = id.split('-'),
          message = get(key),
          file = message.files[+n],
          spoiler = isSpoilerAttachment(file),
          revealed = a === 'histRevealFile'
        const image = canPreviewAttachment(file, revealed)
          ? `<img src="${esc(file.image)}" class="filePreview" alt="画像を取得できません。Discord で投稿を確認してください。">`
          : spoiler && file.image
            ? '<p>スポイラー画像のため、プレビューを伏せています。</p>' +
              btn('histRevealFile', 'スポイラーを表示', Image, 'soft', id)
            : ''
        return dialog(
          file.name,
          image + '<small>' + size(file.size) + '</small>',
          btn('histOpen', 'Discord で投稿を開く', ExternalLink, 'primary', key, !!demo),
          canPreviewAttachment(file, revealed),
        )
      }
      case 'histMore':
        return details(
          m,
          '<div class="postMenu">' +
            btn('histCopy', '本文をコピー', Copy, '', id, !postText(m)) +
            btn('histId', '投稿 ID をコピー', Hash, '', id) +
            btn('histLink', 'リンクをコピー', Link2, '', id, !!demo) +
            btn('histOpen', 'Discord で開く', ExternalLink, '', id, !!demo) +
            btn('histContext', '前後の投稿を表示', History, '', id) +
            btn('histAuthor', '投稿者の情報', AtSign, '', id) +
            (env().g.vc ? btn('histSpeak', 'VC で読み上げ', AudioLines, '', id, !postText(m)) : '') +
            (target().archived ? '' : btn('deleteMessage', '投稿を削除', Trash2, 'red', id)) +
            '</div>',
        )
      case 'histOpen':
        return call('openPost', params(m))
      case 'histLink':
        return copy('https://discord.com/channels/' + env().g.id + '/' + channel + '/' + id)
      case 'histCopy':
        return copy(postText(m))
      case 'histId':
        return copy(id)
      case 'histSpeak': {
        const g = env().g
        const text = postText(m).slice(0, 300).toWellFormed()
        if (
          !ask(
            '「' +
              g.channels.find((c) => c.id === g.vc).name +
              '」で次の文章を読み上げますか？（最大 300 文字）\n\n' +
              text,
          )
        )
          return
        await call('speak', { text, session: g.room.session, ...env().speech() })
        close()
        notify('再生待ちに追加しました。')
        return
      }
      case 'editMessage':
        return dialog(
          'メッセージを編集',
          `<textarea id="edit" required rows="6" maxlength="2000">${esc(m.content)}</textarea>`,
          btn('saveMessage', '保存', Check, 'primary', id),
        )
      case 'saveMessage': {
        const content = value('edit').trim()
        if (!content) throw Error('本文を入力してください。')
        await call('editMessage', { ...params(m), content })
        m.content = content
        m.edited = true
        close()
        replacePost(m)
        notify('投稿を編集しました。')
        return
      }
      case 'pin':
        await call('pin', { ...params(m), value: !m.pinned })
        m.pinned = !m.pinned
        if (!m.pinned && (query.mode === 'pins' || query.kind === 'pinned')) return load(query, back)
        replacePost(m)
        notify(m.pinned ? 'ピン留めしました。' : 'ピン留めを解除しました。')
        return
      case 'deleteMessage':
        if (
          !ask(
            target().name +
              ' で ' +
              m.name +
              ' の投稿を削除しますか？ 元に戻せません。\n' +
              postText(m).slice(0, 100),
          )
        )
          return
        await call('deleteMessage', params(m))
        close()
        if (reply?.id === id) setReply(null)
        page.items = page.items.filter((x) => x.id !== id)
        if (page.total) page.total--
        const scroll = $('#postList').scrollTop
        draw()
        if (query.dir !== 'around' && page.more) await load(query, back)
        $('#postList').scrollTop = scroll
        notify('投稿を削除しました。')
        return
    }
  }
  function replacePost(m) {
    const el = $('#post-' + m.id)
    if (el) el.outerHTML = renderPost(m)
  }
  function canSwitch() {
    return (
      (!reply && !$('#histFile')?.files.length) ||
      confirm('返信先と添付を解除してチャンネルを変更しますか？ 本文の下書きは保存されます。')
    )
  }
  return {
    template,
    channel: () => channel,
    load,
    execute,
    reset,
    active,
    showFile,
    refreshAccess() {
      const access = canReadHistory(env().user)
      $('#histSearchBar').hidden = !access
      $('.intentHint').hidden = !!access
      if (!access && query.mode === 'search') return load()
      return load(query, back)
    },
    handles: (a) =>
      a.startsWith('hist') || ['pin', 'editMessage', 'saveMessage', 'deleteMessage'].includes(a),
    changed(data) {
      if (active() && page && data.channel === channel && data.guild === env().g.id && !get(data.id)) {
        newCount++
        summary()
      }
    },
    switchChannel(el, run, busy) {
      if (busy || !canSwitch()) {
        el.value = channel
        return
      }
      run(() => pick(el.value))
    },
  }
}
