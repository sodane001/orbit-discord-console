import {
  WandSparkles,
  Users,
  Ticket,
  TicketCheck,
  ShieldAlert,
  ScrollText,
  AudioLines,
  Plus,
  SlidersHorizontal,
  Save,
  Send,
  CircleStop,
  X,
} from 'lucide'
import { canOffer, logLabels, roleUsage } from '../app/automation-rules.cjs'
export function createWorkflows(ui) {
  const {
    $,
    btn,
    ib,
    esc,
    title,
    field,
    input,
    num,
    select,
    check,
    on,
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
    pairs,
    validate,
    go,
    date,
  } = ui
  let state, person, record
  const guild = () => context().g
  const usage = () => state.usage || roleUsage([state])
  const eligible = () =>
    guild().roles.filter((r) => canOffer(guild(), r, context().user.perm) && !usage().staff.includes(r.id))
  const postTargets = () => pairs(guild().channels.filter((c) => [0, 5].includes(c.type)))
  const categories = () => pairs(guild().channels.filter((c) => c.type === 4))
  const ch = (id) => findCh(id)?.name || (id ? '削除されたチャンネル' : '未設定')
  const role = (id) => guild().roles.find((r) => r.id === id)?.name || (id ? '削除されたロール' : '未設定')
  const description = (id, label, body, extra = 'maxlength="1000"') =>
    field(label, `<textarea id="${id}" rows="3" ${extra}>${esc(body)}</textarea>`)
  const area = (i, name, summary, key, detail) =>
    card(
      title(icon(i) + ' ' + name, ib('flowConfigure', '設定を開く', SlidersHorizontal, key)) +
        '<b>' +
        esc(summary) +
        '</b><small>' +
        esc(detail) +
        '</small>',
      'workflowTile',
    )
  async function page() {
    state = await call('workflows')
    const { options: o, panels, tickets, temporary } = state
    const intro = `<div class="flex wrap flowIntro"><div class="grow">${title(icon(WandSparkles) + ' Bot の自動化')}<small>この Bot が接続中に動作します。サーバーごとに設定できます。</small></div>${btn('flowPanel', 'ロール選択パネル', Users, 'soft', 'role')}${btn('flowPanel', '受付パネル', Ticket, 'primary', 'ticket')}</div>`
    return (
      intro +
      (!context().user.members
        ? '<p class="note">参加・退出やロール変更には、接続時に Server Members Intent を有効にしてください。</p>'
        : '') +
      '<div class="split workflowGrid">' +
      area(
        Users,
        '参加・退出',
        o.role ? '自動付与　' + role(o.role) : 'ロール付与なし',
        'welcome',
        o.welcome ? '案内先　# ' + ch(o.welcome) : '案内メッセージなし',
      ) +
      area(
        AudioLines,
        '一時 VC',
        o.lobby ? '入口　' + ch(o.lobby) : 'オフ',
        'voice',
        o.lobby
          ? '上限　' + (o.limit ? o.limit + ' 人' : 'なし') + ' ・ 管理中 ' + temporary.length + ' 室'
          : '入室したメンバーの通話部屋を自動作成',
      ) +
      area(
        ScrollText,
        'ログチャンネル',
        o.logs ? '# ' + ch(o.logs) : 'オフ',
        'log',
        o.types.map((k) => logLabels[k]).join(' ・ ') || '記録するイベントを選択',
      ) +
      area(
        ShieldAlert,
        '警告ポイント',
        o.threshold ? o.threshold + ' 点以上で ' + o.minutes + ' 分タイムアウト' : '自動タイムアウトなし',
        'warn',
        '「メンバー」→「管理」から警告を記録',
      ) +
      '</div>' +
      card(
        title('公開中のパネル', '<small>' + panels.length + ' / 30</small>') +
          '<div class="list">' +
          (panels
            .map((t) =>
              row(
                icon(t.kind === 'ticket' ? Ticket : Users) +
                  info(
                    ch(t.channel) + ' ・ ' + t.content.slice(0, 58),
                    t.kind === 'ticket'
                      ? '問い合わせ　担当 ' + role(t.staff)
                      : (t.menu ? '選択メニュー　' : 'ボタン　') + t.roles.map(role).join('、'),
                  ),
                (context().demo ? btn('flowTry', '試す', WandSparkles, 'soft', t.id) : '') +
                  btn('flowStop', '停止', CircleStop, 'red', t.id),
              ),
            )
            .join('') || blank('パネルはありません。右上から公開できます。')) +
          '</div>',
      ) +
      card(
        title('対応中のチケット', '<small>' + tickets.length + ' 件</small>') +
          '<div class="list">' +
          (tickets
            .map((t) =>
              row(
                info(ch(t.channel), date(t.time) + ' ・ 依頼者 ' + t.user + ' ・ 担当 ' + role(t.staff)),
                btn('openHistory', '履歴', ScrollText, '', t.channel) +
                  btn('flowClose', '対応終了', TicketCheck, 'soft', t.id),
              ),
            )
            .join('') || blank('対応中の問い合わせはありません。')) +
          '</div>',
      ) +
      (temporary.length
        ? card(
            title('管理中の一時 VC') +
              '<div class="list">' +
              temporary
                .map((item) =>
                  row(
                    info(ch(item.id), '作成者 ' + item.owner),
                    btn('flowKeep', '自動削除から外す', X, '', item.id),
                  ),
                )
                .join('') +
              '</div>',
          )
        : '')
    )
  }
  function configure(type) {
    const o = state.options
    const ok = btn('flowSave', '保存', Save, 'primary', type)
    if (type === 'welcome')
      return dialog(
        'ロールの自動付与と参加・退出の案内',
        field('参加者に付与するロール', select('flowRole', [['', 'なし'], ...pairs(eligible())], o.role)) +
          field(
            'メッセージの送信先',
            select('flowWelcome', [['', '送信しない'], ...postTargets()], o.welcome),
          ) +
          description(
            'flowJoin',
            '参加時（空欄で無効）',
            o.join,
            'maxlength="1000" placeholder="{name} さん、{server} へようこそ！"',
          ) +
          description(
            'flowLeave',
            '退出時（空欄で無効）',
            o.leave,
            'maxlength="1000" placeholder="{name} さんが退出しました。"',
          ) +
          '<small>{name} 表示名　{user} メンション表示　{id} ID　{server} サーバー名　{count} 人数。メンション通知は無効です。Bot は対象外です。参加審査中は完了後に付与します。</small>',
        ok,
      )
    if (type === 'voice')
      return dialog(
        '入室時に一時 VC を作成',
        field(
          '入口の VC',
          select(
            'flowLobby',
            [
              ['', 'オフ'],
              ...pairs(
                guild().channels.filter((c) => c.type === 2 && !state.temporary.some((t) => t.id === c.id)),
              ),
            ],
            o.lobby,
          ),
        ) +
          field(
            '作成先',
            select('flowCategory', [['', '入口と同じカテゴリー・権限'], ...categories()], o.category),
          ) +
          field('人数の上限（0 で無制限）', num('flowLimit', o.limit, 0, 99)) +
          '<small>指定したカテゴリーの権限を引き継ぎます。メンバーを新しい VC に移動し、無人が 10 秒続くと自動削除します。オフにしても作成済みの部屋は自動削除の対象です。</small>',
        ok,
      )
    if (type === 'log')
      return dialog(
        'ログチャンネル',
        field('送信先', select('flowLogs', [['', 'オフ'], ...postTargets()], o.logs)) +
          Object.entries(logLabels)
            .map(([k, v]) => check('log-' + k, esc(v), o.types.includes(k)))
            .join('') +
          '<small>投稿本文は転送しません。ユーザー ID などを含むので、管理担当だけが閲覧できるチャンネルを選んでください。ログ送信先自身の投稿は監視しません。</small>',
        ok,
      )
    return dialog(
      '警告ポイントの設定',
      field('自動タイムアウトのしきい値（0 で無効）', num('flowThreshold', o.threshold, 0, 1000)) +
        field('タイムアウト時間（分）', num('flowMinutes', o.minutes, 1, 40320)) +
        '<small>警告を追加した時点で累計がしきい値以上なら適用します。累計はリセットするまで残ります。既存の長いタイムアウトは短縮しません。</small>',
      ok,
    )
  }
  async function save(type) {
    if (!validate()) return
    const settings = { ...state.options }
    if (type === 'welcome') {
      settings.role = value('flowRole')
      settings.welcome = value('flowWelcome')
      settings.join = settings.welcome ? value('flowJoin') : ''
      settings.leave = settings.welcome ? value('flowLeave') : ''
      if (
        !settings.welcome &&
        (value('flowJoin').trim() || value('flowLeave').trim()) &&
        !ask('案内先が未設定です。参加・退出メッセージを消去して無効にしますか？')
      )
        return
      if (
        settings.role &&
        !ask(
          '新しい参加者に「' +
            role(settings.role) +
            '」を付与します。見えるチャンネルと権限を確認しましたか？',
        )
      )
        return
    }
    if (type === 'voice')
      Object.assign(settings, {
        lobby: value('flowLobby'),
        category: value('flowCategory'),
        limit: +value('flowLimit'),
      })
    if (type === 'log') {
      settings.logs = value('flowLogs')
      settings.types = settings.logs ? Object.keys(logLabels).filter((k) => on('log-' + k)) : []
      if (settings.logs && !settings.types.length) throw Error('記録するイベントを選択してください。')
      if (
        settings.logs &&
        !ask('「' + ch(settings.logs) + '」に選択したイベントを記録しますか？ 閲覧範囲を確認してください。')
      )
        return
    }
    if (type === 'warn')
      Object.assign(settings, { threshold: +value('flowThreshold'), minutes: +value('flowMinutes') })
    await call('saveWorkflows', { settings })
    close()
    await go()
    notify('自動化の設定を保存しました。')
  }
  function panel(kind) {
    const ticket = kind === 'ticket'
    dialog(
      ticket ? '問い合わせの受付パネル' : 'ロール選択パネル',
      field('公開先', select('panelChannel', postTargets())) +
        description(
          'panelText',
          'パネルに表示するメッセージ',
          ticket
            ? '運営へのお問い合わせは、下のボタンからお願いします。'
            : 'ロールを 1 つ選ぶと付与されます。もう一度選ぶと外れます。',
          'required maxlength="2000"',
        ) +
        (ticket
          ? field(
              '対応担当ロール',
              select('ticketStaff', [
                ['', '担当を選択'],
                ...pairs(
                  guild().roles.filter(
                    (r) => r.id !== guild().id && !r.managed && !usage().publicRoles.includes(r.id),
                  ),
                ),
              ]),
            ) +
            field('作成先カテゴリー', select('ticketCategory', [['', 'カテゴリーなし'], ...categories()])) +
            '<small>依頼者・担当者・Bot・サーバー管理者が閲覧できます。接続中の Bot が自動付与または選択パネルで配布しているロールは除外します。担当ロールの所持者と他の配布経路を確認してください。対応後もチャンネルは残ります。</small>'
          : field(
              '表示形式',
              select('panelFormat', [
                ['buttons', 'ボタン'],
                ['menu', '選択メニュー'],
              ]),
            ) +
            '<b>付け外しを許可するロール（最大 20 個）</b><div class="split">' +
            (eligible()
              .map((r) => check('offer-' + r.id, esc(r.name)))
              .join('') || blank('対象ロールがありません。')) +
            '</div><small>管理権限などを持つロールは選べません。限定チャンネルの閲覧権限にもご注意ください。</small>'),
      btn('flowPublish', '公開する', Send, 'primary', kind),
    )
  }
  function warningDialog() {
    const { history, threshold, minutes } = record
    const total = history[0]?.total || 0
    dialog(
      person.name + ' の警告ポイント',
      title(
        '累計 ' + total + ' 点',
        '<small>' +
          (threshold ? threshold + ' 点以上で ' + minutes + ' 分タイムアウト' : '自動タイムアウトなし') +
          '</small>',
      ) +
        field('追加ポイント', num('warnPoints', 1, 1, 100)) +
        field('理由（リセット時も必須）', input('warnReason', '', 'maxlength="300" required')) +
        '<small>理由と履歴はこの PC に保存されます。タイムアウト時には監査ログにも理由が残ります。リセットではタイムアウトは解除されません。</small>' +
        '<div class="list">' +
        (history
          .map((item) =>
            row(
              info(
                (item.reset ? 'リセット' : '＋' + item.points + ' 点') + ' ・ ' + item.reason,
                date(item.time) +
                  ' ・ 累計 ' +
                  item.total +
                  ' 点' +
                  ({
                    ok: ' ・ タイムアウト適用',
                    retained: ' ・ 元の期限を維持',
                    failed: ' ・ タイムアウト失敗',
                    pending: ' ・ 適用結果を要確認',
                  }[item.timeout] || ''),
              ),
            ),
          )
          .join('') || blank('履歴はありません。')) +
        '</div>',
      btn('flowReset', 'リセット', X, '', person.id, !total) +
        btn('flowAdd', '警告を記録', ShieldAlert, 'primary', person.id),
    )
  }
  async function action(a, id) {
    switch (a) {
      case 'flowConfigure':
        return configure(id)
      case 'flowSave':
        return save(id)
      case 'flowPanel':
        return panel(id)
      case 'flowPublish': {
        const p = {
          channel: value('panelChannel'),
          kind: id,
          menu: id === 'role' && value('panelFormat') === 'menu',
          content: value('panelText'),
          roles: eligible()
            .filter((r) => on('offer-' + r.id))
            .map((r) => r.id),
          staff: value('ticketStaff'),
          category: value('ticketCategory'),
        }
        if (!p.channel || !p.content.trim() || (id === 'ticket' ? !p.staff : !p.roles.length))
          throw Error('送信先、本文、ロールを指定してください。')
        if (p.roles.length > 20) throw Error('選択できるロールは 20 個までです。')
        if (
          !ask(
            '「' +
              ch(p.channel) +
              '」にパネルを投稿しますか？\n' +
              (id === 'ticket'
                ? '対応担当 ' + role(p.staff)
                : '付け外しできるロール　' + p.roles.map(role).join('、')),
          )
        )
          return
        await call('createPanel', p)
        close()
        await go()
        return notify('パネルを公開しました。')
      }
      case 'flowTry':
      case 'flowChoose': {
        if (!context().demo) return
        const panel = state.panels.find((p) => p.id === id)
        if (!panel) throw Error('パネルが見つかりません。')
        if (panel.menu && a === 'flowTry')
          return dialog(
            'Rei として選択メニューを試す',
            field(
              '付け外しするロール',
              select(
                'testRole',
                panel.roles.map((r) => [r, role(r)]),
              ),
            ),
            btn('flowChoose', '選択する', Users, 'primary', id),
          )
        await call('tryPanel', { id, role: panel.menu ? value('testRole') : undefined })
        if (panel.menu) close()
        await go()
        return notify('Rei のパネル操作を再現しました。')
      }
      case 'flowStop':
        if (!ask('このパネルを停止しますか？ 既存のチケットと付与済みロールは残ります。')) return
        const edited = await call('disablePanel', { id })
        await go()
        return notify(
          edited ? 'パネルを停止しました。' : '停止しました。操作欄の表示は Discord 側に残っています。',
          !edited,
        )
      case 'flowClose':
        if (!ask('このチケットを閉じますか？ 依頼者は閲覧のみになります。')) return
        await call('closeTicket', { id })
        return go()
      case 'flowKeep':
        if (!ask('この VC を残し、無人になっても自動削除しないようにしますか？')) return
        await call('releaseTemporary', { id })
        return go()
      case 'flowWarnings':
        person = context().members.find((m) => m.id === id)
        record = await call('warnings', { member: id })
        return warningDialog()
      case 'flowReset':
      case 'flowAdd': {
        if (!validate()) return
        const reset = a === 'flowReset'
        const points = +value('warnPoints')
        const timeout =
          !reset && record.threshold && (record.history[0]?.total || 0) + points >= record.threshold
        if (
          !ask(
            person.name +
              ' の警告を' +
              (reset ? 'リセット' : points + ' 点追加') +
              'しますか？' +
              (timeout ? ' ' + record.minutes + ' 分のタイムアウトを適用します。' : ''),
          )
        )
          return
        record.history = await call('warn', {
          member: id,
          points,
          reset,
          reason: value('warnReason'),
          confirmThreshold: record.threshold,
        })
        await go()
        warningDialog()
        if (record.history[0].timeout === 'failed')
          notify('警告は保存しました。タイムアウトは適用できませんでした。', true)
      }
    }
  }
  return { page, action }
}
