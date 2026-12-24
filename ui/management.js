import {
  ShieldAlert,
  DatabaseBackup,
  ShieldCheck,
  ShieldOff,
  Plus,
  Undo2,
  Eye,
  Trash2,
  RotateCcw,
  ChevronRight,
  Users,
  Search,
  X,
  Check,
  Clock,
  ArrowRight,
} from 'lucide'
import { simulate } from '../app/permissions.cjs'

const fields = {
  name: '名前',
  topic: 'トピック',
  parent: '親カテゴリー',
  overwrites: '個別権限',
  overwrite: '個別権限',
  position: '位置',
  permissions: '権限',
  color: '色',
  colors: '色',
  mentionable: 'メンション可',
  hoist: '別表示',
  nsfw: '年齢制限',
  bitrate: 'ビットレート',
  userLimit: '人数制限',
  rateLimitPerUser: '低速モード',
  settings: '設定',
  nickname: '表示名',
  assigned: 'ロール所持',
  verification_level: '認証レベル',
  description: '説明',
  enabled: '有効',
  channel_id: '送信先',
}
const kinds = { role: 'ロール', category: 'カテゴリー', channel: 'チャンネル' }
const restrictions = { invites: '招待停止', slow: '低速モード', lock: '投稿制限' }
function describe(v) {
  if (v == null) return 'なし'
  if (typeof v === 'boolean') return v ? 'はい' : 'いいえ'
  if (typeof v === 'object' && Number.isInteger(v.primaryColor))
    return [v.primaryColor, v.secondaryColor, v.tertiaryColor]
      .filter(Number.isInteger)
      .map((n) => '#' + n.toString(16).padStart(6, '0').toUpperCase())
      .join(' → ')
  if (typeof v === 'object') return JSON.stringify(v, null, 2)
  return String(v)
}
export function createManagement(ui) {
  const {
    $,
    btn,
    ib,
    esc,
    title,
    field,
    input,
    select,
    num,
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
    date,
    pairs,
    validate,
    go,
  } = ui
  let state, review, projection, source
  const guild = () => context().g
  const who = () => context().user
  const itemList = (xs) => '<div class="list">' + xs.join('') + '</div>'
  async function page() {
    state = await call('management')
    const { raid, raidOwner, backups, journal } = state
    const protectedGuild = !!(raid || raidOwner)
    return (
      `<div class="split guardGrid">
      ${card(title(icon(ShieldCheck) + ' 権限シミュレーター') + '<p>メンバーやロールを指定し、閲覧・送信・通話などの権限を確認します。</p>' + btn('guardChoose', '権限を確認', Eye, 'soft'))}
      ${card(
        title(
          icon(ShieldAlert) + ' 荒らし対策',
          protectedGuild ? '<span class="tag yellow">解除記録あり</span>' : '',
        ) +
          '<p>' +
          (raid
            ? esc(date(raid.time)) + ' から ' + raid.steps.length + ' 項目を記録中。'
            : raidOwner
              ? '「' + esc(raidOwner) + '」に切り替えて適用内容を確認・解除できます。'
              : '招待停止・低速モード・投稿制限を選んで適用できます。') +
          '</p>' +
          btn(
            'guardRaid',
            raid ? '適用内容・解除' : '対策を選ぶ',
            raid ? ShieldOff : ShieldAlert,
            raid ? 'red' : 'soft',
            '',
            !!raidOwner && !raid,
          ),
        protectedGuild ? 'raidLive' : '',
      )}
      </div>` +
      card(
        title(
          icon(DatabaseBackup) + ' サーバーバックアップ',
          btn('guardNew', 'バックアップを作成', Plus, 'primary'),
        ) +
          '<small>この PC に最大 10 件保存。カテゴリー・チャンネル・ロール・個別権限を同じサーバーに復元できます。</small>' +
          (backups.length
            ? itemList(
                backups.map((b) =>
                  row(
                    info(
                      b.name,
                      date(b.time) +
                        ' ・ チャンネル ' +
                        b.channels +
                        ' ・ 編集可能ロール ' +
                        b.roles +
                        ' ・ 個別権限 ' +
                        b.overwrites,
                    ),
                    btn('guardReview', '復元内容', RotateCcw, '', b.id, protectedGuild) +
                      ib('guardDrop', 'バックアップを削除', Trash2, b.id, 'red'),
                  ),
                ),
              )
            : blank('保存済みのバックアップはありません。')) +
          (protectedGuild ? '<small>復元するには先に荒らし対策を解除してください。</small>' : ''),
      ) +
      card(
        title(icon(Clock) + ' Orbit の操作履歴', '<small>この PC ・ 直近 200 件</small>') +
          '<small>変更前後の情報がある操作は内容を確認できます。削除した投稿やメンバーの退出は元に戻せません。</small>' +
          (journal.length
            ? itemList(
                journal.map((e) =>
                  row(
                    info(
                      e.label + (e.partial ? ' ・ 一部失敗' : ''),
                      date(e.time) + (e.target ? ' ・ ' + e.target : ''),
                    ),
                    e.undone
                      ? '<span class="tag">取り消し済み</span>'
                      : e.before
                        ? btn('guardEntry', '変更内容', ChevronRight, '', e.id)
                        : '<small>記録のみ</small>',
                  ),
                ),
              )
            : blank('操作履歴はありません。')),
      )
    )
  }
  function choose() {
    dialog(
      '権限シミュレーター',
      title('メンバーから選ぶ') +
        '<div class="flex">' +
        input('projectSearch', '', 'placeholder="名前またはユーザー ID" maxlength="100"') +
        btn('guardSearch', '検索', Search, 'soft') +
        '</div>' +
        '<div class="list" id="projectMembers"></div>' +
        title('ロールの組み合わせを試す') +
        '<small>@everyone を含めて計算します。サーバーには変更を加えません。</small>' +
        '<div class="split">' +
        guild()
          .roles.filter((r) => r.id !== guild().id)
          .map((r) => check('project-' + r.id, esc(r.name)))
          .join('') +
        '</div>',
      btn('guardProject', '選択したロールで確認', Eye, 'primary'),
      true,
    )
  }
  async function search() {
    const found = await call('members', { q: value('projectSearch').trim() })
    $('#projectMembers').innerHTML =
      found.map((m) => row(info(m.name, m.id), btn('guardPerson', '確認', Eye, '', m.id))).join('') ||
      blank('メンバーが見つかりません。')
  }
  const mark = (b) =>
    b
      ? '<span class="okMark" aria-label="許可">' + icon(Check, 17) + '</span>'
      : '<span class="noMark" aria-label="不可">' + icon(X, 15) + '</span>'
  function project(person) {
    source = person
    projection = simulate(guild(), person, who().perm)
    const { owner, admin, timed, channels } = projection
    const names = guild()
      .roles.filter((r) => r.id === guild().id || person.roles.includes(r.id))
      .map((r) => r.name)
    const detail = owner
      ? 'サーバー所有者'
      : admin
        ? '管理者'
        : timed
          ? 'タイムアウト中'
          : person.pending
            ? '参加審査中'
            : '通常'
    dialog(
      person.name + ' の権限',
      '<div class="flex wrap">' +
        icon(Users) +
        info(
          names.join(' ・ '),
          detail + ' ・ 閲覧可能 ' + channels.filter((c) => c.view).length + ' / ' + channels.length + ' 件',
        ) +
        btn('guardChoose', '対象を変更', Users, 'soft') +
        '</div>' +
        (projection.unavailable
          ? '<small>Bot が情報を取得できない ' +
            projection.unavailable +
            ' 件は判定から除外しています。</small>'
          : '') +
        '<small>権限から計算した目安です。年齢・認証・人数制限、ステージの発言状態、個別のスレッドは含みません。行を開くと個別の設定を確認できます。</small>' +
        '<div class="projectTable"><div class="projectRow projectHead"><b>チャンネル</b><span>閲覧</span><span>履歴</span><span>送信</span><span>接続</span><span>発言</span><span>管理</span></div>' +
        channels
          .map(
            (c) => `<button data-do="guardDetail" data-id="${esc(c.id)}" class="projectRow">
      <b>${esc((c.voice ? 'VC　' : c.type === 4 ? '▸　' : '# ') + c.name)}</b>${mark(c.view)}${c.type === 4 ? '<span>—</span><span>—</span>' : mark(c.history) + mark(c.send)}${c.voice ? mark(c.connect) + mark(c.speak) : '<span>—</span><span>—</span>'}${mark(c.manage)}</button>`,
          )
          .join('') +
        '</div>',
      btn('close', '閉じる'),
      true,
    )
  }
  function detail(id) {
    const c = projection.channels.find((c) => c.id === id)
    const allowed = (bits) =>
      Object.entries(who().perm)
        .filter(([, v]) => BigInt(bits || 0) & BigInt(v))
        .map(([k]) => context().labels[k] || k)
        .join('、') || 'なし'
    dialog(
      c.name + ' ・ ' + source.name,
      '<small>チャンネルの個別設定は @everyone、該当ロール全体、本人の順で反映します。管理者とサーバー所有者は個別設定の対象外です。</small>' +
        title('サーバーでの権限') +
        '<p>' +
        esc(allowed(projection.base)) +
        '</p>' +
        title('適用する個別設定') +
        (c.overrides
          .map((o) =>
            row(
              info(
                guild().roles.find((r) => r.id === o.id)?.name || source.name,
                '許可　' + allowed(o.allow) + '　／　拒否　' + allowed(o.deny),
              ),
            ),
          )
          .join('') || blank('該当する個別設定はありません。')) +
        title('閲覧や投稿の制限を反映した権限') +
        '<p>' +
        esc(allowed(c.bits)) +
        '</p>',
      btn('guardBack', '一覧へ戻る', Eye),
      true,
    )
  }
  function raidDialog() {
    const active = state.raid
    if (active)
      return dialog(
        '荒らし対策を解除',
        '<p>適用前の値に戻します。適用後に別の変更が見つかった項目はそのまま残り、後で再試行できます。</p>' +
          itemList(
            active.steps.map((s) =>
              row(
                info(s.name, restrictions[s.kind]),
                s.kind === 'slow' ? '<small>' + s.before + ' 秒 → ' + s.after + ' 秒</small>' : '',
              ),
            ),
          ),
        btn('guardForget', '解除せず記録を破棄', Trash2, 'link red') +
          btn('guardRevert', '解除する', ShieldOff, 'primary'),
      )
    const targets = guild().channels.filter((c) => [0, 5].includes(c.type) && c.viewable !== false)
    dialog(
      '荒らし対策を選ぶ',
      check('raidInvites', 'サーバーへの招待を一時停止') +
        field('低速モード（秒・0 で変更なし）', num('raidSlow', 30, 0, 21600)) +
        check('raidLock', '@everyone のメッセージ送信・スレッド作成と送信を制限') +
        '<p class="note">招待停止はサーバー全体に適用します。より長い低速モードは維持します。管理者や個別に許可されたロール・メンバーは投稿できる場合があります。</p>' +
        title('低速モード・投稿制限の対象', btn('guardAll', 'すべて選択・解除', Check, 'link')) +
        '<div class="split" id="raidSelection">' +
        targets.map((c) => check('raid-' + c.id, '# ' + esc(c.name))).join('') +
        '</div>',
      btn('guardApply', '選んだ対策を適用', ShieldAlert, 'red'),
      true,
    )
  }
  async function result(op, p) {
    const report = await call(op, p)
    close()
    await go('management')
    const restoring = op === 'restoreBackup'
    const notes = [...report.failed, ...(report.skipped || [])]
    dialog(
      '処理結果',
      '<p>' +
        (restoring ? '復元対象を処理 ' + report.applied : '設定変更 ' + report.changed) +
        ' 件 ・ 失敗 ' +
        report.failed.length +
        ' 件' +
        (restoring
          ? ' ・ 対象外 ' + report.skipped.length + ' 件'
          : ' ・ 解除記録 ' + report.remaining + ' 件') +
        '</p>' +
        (notes.length ? '<div class="list">' + notes.map((v) => row(info(v))).join('') + '</div>' : '') +
        (report.failed.length
          ? '<p class="note">権限と現在の状態を確認してください。変更済みの内容は残っています。</p>'
          : ''),
      btn('close', '閉じる'),
    )
  }
  async function action(a, id) {
    switch (a) {
      case 'guardChoose':
        return choose()
      case 'guardSearch':
        return search()
      case 'guardPerson': {
        const member = (await call('members', { q: id })).find((m) => m.id === id)
        if (!member) throw Error('メンバーが見つかりません。')
        return project(member)
      }
      case 'guardProject':
        return project({
          name: '選択したロール',
          roles: guild()
            .roles.filter((r) => on('project-' + r.id))
            .map((r) => r.id),
        })
      case 'guardDetail':
        return detail(id)
      case 'guardBack':
        return project(source)
      case 'guardRaid':
        return raidDialog()
      case 'guardAll': {
        const entries = [...document.querySelectorAll('#raidSelection input')]
        const yes = entries.some((el) => !el.checked)
        entries.forEach((el) => (el.checked = yes))
        return
      }
      case 'guardApply': {
        if (!validate()) return
        const channels = guild()
          .channels.filter((c) => on('raid-' + c.id))
          .map((c) => c.id)
        const p = { channels, slow: +value('raidSlow'), invites: on('raidInvites'), lock: on('raidLock') }
        if (!p.invites && (!channels.length || !(p.slow || p.lock)))
          throw Error('対策と対象を指定してください。')
        if (
          !ask(
            (p.invites ? 'サーバー全体の招待を停止します。\n' : '') +
              (channels.length
                ? channels.length +
                  ' チャンネルに' +
                  (p.slow ? '低速 ' + p.slow + ' 秒 ' : '') +
                  (p.lock ? '投稿制限' : '') +
                  'を設定します。\n'
                : '') +
              'この内容で対策を適用しますか？',
          )
        )
          return
        return result('startRaid', p)
      }
      case 'guardRevert':
        if (ask('記録した荒らし対策を解除しますか？')) return result('stopRaid', {})
        return
      case 'guardForget':
        if (!ask('現在の制限は残ります。適用前の記録を破棄すると自動で解除できなくなります。破棄しますか？'))
          return
        await call('forgetRaid')
        break
      case 'guardNew':
        return dialog(
          'サーバーバックアップ',
          field(
            '保存名',
            input(
              'backupName',
              guild().name.slice(0, 30) + ' ・ ' + date(Date.now()),
              'maxlength="64" required',
            ),
          ) +
            '<p>この PC に暗号化して保存します。投稿、スレッド、個人のロール所持状況、対応中のチケット、一時 VC は含みません。復元対象は同じサーバーです。</p>',
          btn('guardSave', '保存する', DatabaseBackup, 'primary'),
        )
      case 'guardSave':
        if (!validate()) return
        await call('backup', { name: value('backupName').trim() })
        break
      case 'guardDrop':
        if (!ask('バックアップ「' + state.backups.find((b) => b.id === id).name + '」を削除しますか？'))
          return
        await call('dropBackup', { id })
        break
      case 'guardReview': {
        review = await call('reviewBackup', { id })
        const { actions, skipped, item } = review
        return dialog(
          item.name + ' ・ 復元の確認',
          '<p class="note">新しい項目は削除しません。既存の設定や個別権限は保存時の状態に戻ります。ロールを作り直した場合、メンバーへの再付与は手動です。変更の影響範囲を確認してください。</p>' +
            title('変更 ' + actions.length + ' 件 ・ 対象外 ' + skipped.length + ' 件') +
            itemList(
              actions
                .map((t) =>
                  row(
                    info(kinds[t.kind] + ' ・ ' + t.name, t.keys.map((k) => fields[k] || k).join('、')),
                    '<span class="tag">' + (t.existing ? '更新' : '新規作成') + '</span>',
                  ),
                )
                .concat(skipped.map((v) => row(info(v)))),
            ) +
            (actions.length
              ? field(
                  '復元するサーバー名「' + esc(guild().name) + '」を入力',
                  input('confirmRestore', '', 'autocomplete="off"'),
                )
              : ''),
          btn('guardRestore', '復元する', RotateCcw, 'red', id, !actions.length),
          true,
        )
      }
      case 'guardRestore':
        if (value('confirmRestore') !== guild().name) throw Error('サーバー名が一致しません。')
        if (ask('構成と権限を復元します。完了までアプリを終了しないでください。実行しますか？'))
          return result('restoreBackup', { id, token: review.token })
        return
      case 'guardEntry': {
        const e = state.journal.find((t) => t.id === id)
        return dialog(
          e.label + ' ・ ' + date(e.time),
          '<p>操作後に値が変わった項目があれば、取り消しを中止します。</p>' +
            Object.keys(e.before)
              .map(
                (k) =>
                  title(esc(fields[k] || k)) +
                  `<div class="difference"><pre>${esc(describe(e.before[k]))}</pre>${icon(ArrowRight)}<pre>${esc(describe(e.after[k]))}</pre></div>`,
              )
              .join(''),
          btn('guardUndo', '変更を取り消す', Undo2, 'soft', id),
          true,
        )
      }
      case 'guardUndo':
        if (!ask('選択した変更を取り消し、変更前の値に戻しますか？')) return
        await call('undo', { id })
        break
    }
    close()
    await go('management')
    notify('操作が完了しました。')
  }
  return { page, action }
}
