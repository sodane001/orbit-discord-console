const metrics = {
  messages: ['投稿数', '件', 'Bot・Webhook・システム投稿を除きます。'],
  members: ['メンバー数', '人', 'その日に最後に確認した人数です。Bot を含みます。'],
  visits: ['VC 参加回数', '回', 'VC 間の移動、Bot、ユーザー情報を確認できなかった参加を除きます。'],
  peak: ['VC 同時参加の最大人数', '人', '全 VC の合計です。Bot を含みます。'],
  joins: ['サーバー参加', '人', '参加回数を集計します。Bot を含みます。'],
  leaves: ['サーバー退出', '人', '退出回数を集計します。Bot を含みます。'],
}
export function createStatistics({ esc, select, call }) {
  let data,
    metric = 'messages',
    range = 7
  const number = (n) => n.toLocaleString('ja-JP')
  function chart() {
    const [label, unit, note] = metrics[metric]
    const days = data.days.slice(-range)
    const values = days.map((d) => d[metric]).filter(Number.isFinite)
    const high = Math.max(0, ...values)
    const top = Math.max(2, Math.ceil(high / 2) * 2),
      left = Math.max(73, number(top).length * 9 + 16),
      step = (863 - left) / range,
      width = Math.min(step * 0.63, 40)
    const total =
      metric === 'members' ? values.at(-1) : metric === 'peak' ? high : values.reduce((s, n) => s + n, 0)
    const summary = metric === 'members' ? '直近' : metric === 'peak' ? '期間最大' : '期間合計'
    const ticks = [0, top / 2, top]
      .map(
        (v, i) =>
          `<line x1="${left}" x2="862" y1="${132 - i * 55}" y2="${132 - i * 55}"/><text x="${left - 12}" y="${137 - i * 55}" text-anchor="end">${number(v)}</text>`,
      )
      .join('')
    const bars = days
      .map(({ date, [metric]: value }, i) => {
        const x = left + step * (i + 0.5)
        const height = value ? Math.max(2, (value / top) * 110) : 0
        const text = esc(date) + '　' + (value == null ? '未集計' : number(value) + unit)
        const flag = i === range - 1 || (i % Math.ceil(range / 7) === 0 && (range === 7 || i < range - 2))
        return `<g role="img" aria-label="${text}" class="day${i === range - 1 ? ' today' : ''}"><title>${text}</title>
        <rect class="hit" x="${x - step / 2}" y="2" width="${step}" height="150"/>
        ${value == null ? `<text x="${x}" y="126">–</text>` : `<rect class="bar" x="${x - width / 2}" y="${132 - height}" width="${width}" height="${height}" rx="${Math.min(4, height / 2)}"/>`}
        ${range === 7 && value != null ? `<text class="value" x="${x}" y="${124 - height}">${number(value)}</text>` : ''}
        ${flag ? `<text x="${x}" y="154">${i === range - 1 ? '今日' : esc(date.slice(5).replace('-', '/'))}</text>` : ''}</g>`
      })
      .join('')
    return `<div class="between"><div class="flex"><strong>${values.length ? number(total) + unit : '未集計'}</strong><small>${summary}</small></div><small>集計日数　${values.length} / ${range}日</small></div>
      <svg viewBox="0 0 880 164" role="group" aria-label="過去${range}日間の${label}">${ticks}${bars}</svg>
      <small>${note}${['joins', 'leaves'].includes(metric) && !data.memberEvents ? '現在は Server Members Intent が無効です。' : ''}
      この Bot の接続中に確認できた分を PC の日付で集計します。– は未集計です。</small>`
  }
  return {
    async page(isDemo) {
      data = await call('statistics')
      return `<section class="card stack tight activity"><div class="between">
        <h3>利用状況${isDemo ? ' ・ サンプル' : ''}</h3><div class="flex">
        ${select(
          'statMetric',
          Object.entries(metrics).map(([id, [name]]) => [id, name]),
          metric,
          'aria-label="集計項目"',
        )}
        ${select(
          'statPeriod',
          [
            [7, '7日間'],
            [14, '14日間'],
            [30, '30日間'],
          ],
          range,
          'aria-label="集計期間"',
        )}</div></div>
        ${data.problem ? '<p class="note">一部の統計を読み書きできませんでした。</p>' : ''}
        <div id="statChart" class="stack tight" aria-live="polite">${chart()}</div></section>`
    },
    change(el) {
      if (el.id === 'statMetric') metric = el.value
      else range = Number(el.value)
      document.querySelector('#statChart').innerHTML = chart()
    },
  }
}
