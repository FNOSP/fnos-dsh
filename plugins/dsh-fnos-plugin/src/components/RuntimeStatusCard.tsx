/**
 * 「运行」卡片：端口 + 进程指标，用 ECharts 画成时序折线。
 *
 * ## 为什么用图表而不是文字
 *
 * 这一组数据的价值在**趋势**：CPU 是不是一直贴在 90%、内存有没有一路涨。
 * 排版成「CPU: 12.3%」这样的行，只能看到当下一个点，判断不了「正常还是异常」。
 * 折线把最近几十秒摊开，一眼能看出形状，反而比文字更快读懂。
 *
 * ## 为什么按需引入 echarts
 *
 * 全量 echarts 约 1MB，而这个卡片只用折线 + 提示框。`echarts/core` +
 * `LineChart` + canvas 渲染器是能画出同样效果的最小集合，打进插件包也只有
 * 一百多 KB。
 *
 * @module dsh-fnos/components/RuntimeStatusCard
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
/*
  命名空间式导入：ECharts 的注册函数就叫 `use`，直接具名导入会被
  `react/rules-of-hooks` 当成 React Hook（"cannot be called at the top level"）。
  这是命名冲突而非真的 Hook 误用，用 `echartsCore.use(...)` 让 lint 无从误判。
*/
import * as echartsCore from 'echarts/core'
import type { ECharts } from 'echarts/core'
import type { FnosLocaleKey } from '../client/locales.ts'
import { fetchRuntimeInfo, subscribeRuntimeMetrics } from '../client/services/runtime-status-client.ts'
import { IconifyIcon } from './IconifyIcon.tsx'
import type { UsedIconName } from './IconifyIcon.tsx'
import type { RuntimeInfo, RuntimeMetrics } from '../contracts/runtime-status-contract.ts'
import { RuntimeProcessList } from './RuntimeProcessList.tsx'
import { MenuSkeleton } from './MenuSkeleton.tsx'
import { DshEmpty } from '@tnnevol/dsh-semi-ui'
import { FnosEmptyIllustration } from './FnosEmptyIllustration.tsx'

echartsCore.use([LineChart, GridComponent, TooltipComponent, CanvasRenderer])

type Translate = (key: FnosLocaleKey) => string

/** 卡片参数。 */
export interface RuntimeStatusCardProps {
  readonly t: Translate
}

/**
 * 折线保留的采样点数。
 *
 * 指标由 SSE 每秒推一帧，保留 300 个点仍是 **5 分钟**窗口（与原 5 秒 × 60 相同），
 * 也有界：页面开着再久也只留最近一段，不会无限增长。
 */
const POINTS = 300

/**
 * 一条指标的显示单位与换算。
 *
 * 换算放在这里而不是图表配置里：读数和坐标轴必须用同一个比例，否则轴上是 MB、
 * 提示框是字节，看起来像两个不同的量。
 */
interface Series {
  readonly key: 'cpu' | 'rss' | 'io' | 'netRx' | 'netTx'
  readonly labelKey: FnosLocaleKey
  /** 数值换算（字节 → MB 等）。 */
  readonly scale: number
  readonly unit: string
}

/*
  四个格子：CPU / 内存 / 磁盘 / 网络。

  网络这一格画**两条线**（下行、上行），而不是合成一条：合并后看不出方向，
  而「下载卡住还是上传卡住」恰恰是最常要判的。它们在同一个 grid 里，
  各自独立 y 轴，互不遮挡。
*/
const SERIES: readonly Series[] = [
  { key: 'cpu', labelKey: 'runtimeCpu', scale: 1, unit: '%' },
  { key: 'rss', labelKey: 'runtimeMemory', scale: 1024 * 1024, unit: 'MB' },
  { key: 'io', labelKey: 'runtimeDisk', scale: 1024 * 1024, unit: 'MB' },
  { key: 'netRx', labelKey: 'runtimeNetDown', scale: 1024 * 1024, unit: 'MB/s' },
  { key: 'netTx', labelKey: 'runtimeNetUp', scale: 1024 * 1024, unit: 'MB/s' },
]

/** 网络格容纳两条系列，其余各一条。 */
const NET_CELL_INDEX = 3

/** 一帧采样。 */
interface Frame {
  readonly at: number
  readonly cpu?: number
  readonly rss: number
  /** 读写速率（字节/秒）；首帧无从求差，忽略。 */
  readonly io?: number
  /** 下行速率（字节/秒）。 */
  readonly netRx?: number
  /** 上行速率（字节/秒）。 */
  readonly netTx?: number
}

/**
 * 把读数压成图表用的三组数列。
 * @param frames - 采样序列。
 * @returns 每条指标的数值数组。
 */
function toSeries(frames: readonly Frame[]): Record<Series['key'], (number | null)[]> {
  const pick = (key: Series['key'], scale: number): (number | null)[] => frames.map(f => {
    const raw = key === 'cpu' ? f.cpu
      : key === 'rss' ? f.rss
        : key === 'io' ? f.io
          : key === 'netRx' ? f.netRx
            : f.netTx
    if (raw === undefined) return null
    return Number((raw / scale).toFixed(3))
  })
  return {
    cpu: pick('cpu', 1),
    rss: pick('rss', 1024 * 1024),
    io: pick('io', 1024 * 1024),
    netRx: pick('netRx', 1024 * 1024),
    netTx: pick('netTx', 1024 * 1024),
  }
}

/**
 * 「运行」卡片。
 * @param props - 组合后的 props。
 * @param props.t - 翻译函数。
 * @returns 卡片元素。
 */
export function RuntimeStatusCard({ t }: RuntimeStatusCardProps): React.ReactNode {
  const [info, setInfo] = useState<RuntimeInfo>()
  const [frames, setFrames] = useState<readonly Frame[]>([])
  const [error, setError] = useState<string>()
  const [infoError, setInfoError] = useState<string>()
  const [metricsLoading, setMetricsLoading] = useState(true)
  const [infoRetryTick, setInfoRetryTick] = useState(0)
  const [metricsRetryTick, setMetricsRetryTick] = useState(0)
  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ECharts>(undefined)
  /** 上一帧的累计读写字节，用来求速率；跨渲染保留，所以放 ref。 */
  const lastIoRef = useRef<{ read: number, write: number, at: number }>(undefined)
  /** 上一帧的累计网络字节，同上。 */
  const lastNetRef = useRef<{ read: number, write: number, at: number }>(undefined)

  /** 收到一帧实时指标，换算速率并压入有界序列。 */
  const pushMetrics = useCallback((m: RuntimeMetrics) => {
    setError(undefined)
    setMetricsLoading(false)
    // 读写与网络都是**累计值**，画到图上必须换成每秒增量，否则是一条单调上升的
    // 斜线，看不出「此刻在不在动」。
    const io = m.diskReadBytes !== null && m.diskWriteBytes !== null
      ? { read: m.diskReadBytes, write: m.diskWriteBytes, at: m.at }
      : undefined
    const net = m.netRxBytes !== null && m.netTxBytes !== null
      ? { read: m.netRxBytes, write: m.netTxBytes, at: m.at }
      : undefined
    const rateOf = (cur: typeof io, prev: typeof io): number | undefined => {
      if (cur === undefined || prev === undefined) return undefined
      const elapsed = (cur.at - prev.at) / 1000
      if (elapsed <= 0) return undefined
      return Math.max(0, (cur.read - prev.read + cur.write - prev.write) / elapsed)
    }
    /** 单向速率：上行与下行分开算，合并会看不出方向。 */
    const oneWay = (cur: typeof io, prev: typeof io, side: 'read' | 'write'): number | undefined => {
      if (cur === undefined || prev === undefined) return undefined
      const elapsed = (cur.at - prev.at) / 1000
      if (elapsed <= 0) return undefined
      return Math.max(0, (cur[side] - prev[side]) / elapsed)
    }
    const rate = rateOf(io, lastIoRef.current)
    const rx = oneWay(net, lastNetRef.current, 'read')
    const tx = oneWay(net, lastNetRef.current, 'write')
    if (io !== undefined) lastIoRef.current = io
    if (net !== undefined) lastNetRef.current = net
    setFrames(prev => [...prev, {
      at: m.at,
      ...(m.cpuPercent === undefined ? {} : { cpu: m.cpuPercent }),
      rss: m.rssBytes,
      ...(rate === undefined ? {} : { io: rate }),
      ...(rx === undefined ? {} : { netRx: rx }),
      ...(tx === undefined ? {} : { netTx: tx }),
    }].slice(-POINTS))
  }, [])

  /*
    FNOS-074：运行信息与实时指标分开请求。
    运行信息只取一次（端口/进程号）；指标走 SSE 持续推送；进程列表由
    RuntimeProcessList 自行订阅独立的进程 SSE，三处状态互不阻塞。
  */
  useEffect(() => {
    let active = true
    void fetchRuntimeInfo().then(
      next => { if (active) { setInfo(next); setInfoError(undefined) } },
      (cause: unknown) => { if (active) setInfoError(cause instanceof Error ? cause.message : String(cause)) },
    )
    return () => { active = false }
  }, [infoRetryTick])

  useEffect(() => {
    const stream = subscribeRuntimeMetrics({
      onMetrics: pushMetrics,
      onOpen: () => { setError(undefined); setMetricsLoading(true) },
      onError: (message) => { setMetricsLoading(false); setError(message) },
    })
    return () => { stream.close() }
  }, [pushMetrics, metricsRetryTick])

  const infoLoading = info === undefined && infoError === undefined
  const showMetrics = !metricsLoading && error === undefined && frames.length > 0

  /** 建图 + 增量更新；只在有指标后创建实例，重新进入加载时销毁，避免闪烁。 */
  useEffect(() => {
    const host = hostRef.current
    if (!showMetrics || host === null) return
    const chart = echartsCore.init(host, undefined, { renderer: 'canvas' })
    chartRef.current = chart
    const onResize = (): void => { chart.resize() }
    globalThis.addEventListener('resize', onResize)
    return () => {
      globalThis.removeEventListener('resize', onResize)
      chart.dispose()
      chartRef.current = undefined
    }
  }, [showMetrics])

  /** 数据变化时刷新图表。 */
  useEffect(() => {
    const chart = chartRef.current
    if (chart === undefined) return
    const data = toSeries(frames)
    /*
      **时间格式化统一走 dayjs，不用 `toLocaleTimeString`。**

      后者依赖运行时的 locale 数据与实现差异（不同浏览器的分隔符、是否补零、12/24
      小时制都可能不同），同一张图在不同设备上刻度宽度会变、对不齐；而且它没有
      「时分秒」这一档——`hour` 选项一加就容易出现「下午3:04:05」这种长文案。

      `HH:mm:ss` 是定长 8 字符，刻度宽度稳定，图表左右两列也容易对齐。
    */
    const axis = frames.map(f => dayjs(f.at).format('HH:mm:ss'))
    /*
      2×2 四宫格：CPU / 内存 / 磁盘 / 网络。网络格画两条线（下行、上行）。

      ## 为什么左右边距要用固定的像素

      原来用百分比 + `containLabel: true`：纵轴数字被算进可用区，左侧因此多缩进
      约 20px，而右侧几乎是贴着容器边缘——**左右看起来不齐**，右侧那条曲线还容易
      被裁掉半个点。

      改成显式 `left: 34`（容纳纵轴刻度）与 `right: 4`（给最后一个数据点留一点余量），
      关掉 `containLabel`：绘图区边界因此是可预期的，两格各自的左右留白一致。

      纵轴名字（`CPU (%)`）用 `name` 画在网格上方，不占左侧宽度，所以左边距只需
      容纳刻度数字。
    */
    /*
      **不要用 `calc()` 混百分比与像素**：ECharts 把 `grid.width` 当纯数值或百分比
      解析，`calc(...)` 会被算错——实测两格宽度一起超出半幅，右列压到左列上，
      曲线直接叠在一起。
      全部改用百分比：左列从 6% 起、右列从 52% 起，各占 42%（左右各留 6%/6% 与
      中间 4% 间隙），纵轴刻度的空间由 6% 承担（559px 下约 33px，够放三位数）。
    */
    /*
      左列 6%–48%，右列 52.83%–94%：两列之间留 4.83%（559px 下 **27px**），
      比原 22px 多 5px。左右两侧各留 6%，视觉上对称。
    */
    /*
      **窄屏改成一行一个。**

      2×2 在手机上一格只有 170px 左右，两条时间轴刻度挤在一起、图例放不下，
      趋势基本读不出来。窄屏改为纵向四行，每格占满宽度。

      用**百分比定位**而不是固定像素：容器高度由 CSS 决定（窄屏会调高），
      这里只负责在容器内均分。
    */
    const narrow = globalThis.matchMedia('(max-width: 767px)').matches
    const cell = (i: number): { left: string, top: string, width: string, height: string } => {
      if (narrow) {
        /*
          四行排列，**格间留出明显间距**。

          纵轴名字画在网格**上方**（`nameGap`），所以每格要给名字留出空间，否则
          名字会压到上一格的横轴刻度上。

          早前是 24% 步进 + 18% 高度，算下来只有 6% 空隙——而这一格的名字加横轴
          刻度就要吃掉大半，视觉上两块图几乎贴在一起（实测截图里「磁盘读写 (MB)」
          紧贴着上一格的刻度）。

          改成 23% 步进 + 16% 高度：步进减去高度还剩 **7%** 纯间距，加上名字区与
          刻度区的留白，相邻两格之间是清楚的。
        */
        return { left: '10%', top: `${2 + i * 23}%`, width: '86%', height: '16%' }
      }
      return {
        left: i % 2 === 0 ? '6%' : '52.83%',
        top: Math.floor(i / 2) === 0 ? '12%' : '58%',
        width: i % 2 === 0 ? '42%' : '41.17%',
        height: '34%',
      }
    }
    /*
      tooltip 必须带单位：只有数字时，0.02 到底是 MB/s 还是 KB/s 看不出来，
      跨量级比较会误判。这里用 valueFormatter 统一补单位，避免每条系列各写一遍。
    */
    /*
      **图表文字颜色必须显式给，不能用 ECharts 默认值。**

      默认轴标签是深灰，在暗色主题的深底上几乎看不见——截图里纵轴刻度与单位名字
      都是黑压压一片。

      取值走 DSH 的语义变量：`getComputedStyle` 读出来的是当前主题解析后的颜色，
      亮暗自动跟随，不需要自己判断 `data-ds-dark-theme`。
    */
    const themeStyles = getComputedStyle(document.body)
    const axisColor = themeStyles.getPropertyValue('--dsw-alias-label-tertiary').trim() || '#8A8F99'
    const nameColor = themeStyles.getPropertyValue('--dsw-alias-label-secondary').trim() || '#6E7079'
    const splitColor = themeStyles.getPropertyValue('--dsw-alias-border-l1').trim() || 'rgba(0,0,0,0.06)'

    chart.setOption({
      animation: false,
      legend: { show: false },
      /*
        tooltip 用自定义 formatter，解决两个问题：

        1. **重复行**：series 名与 y 轴 name 都带单位（`内存 (MB)`），axis trigger 会
           把两者都列出来，看起来像同一项出现两次。这里只渲染 series 本身。
        2. **时间**：标题行用 `HH:mm:ss`，与横轴刻度同一格式。
      */
      tooltip: {
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'line' },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params]
          const first = list[0] as { axisValue?: string } | undefined
          const head = first?.axisValue ?? ''
          /*
            **单位跟在数值后面，不放标签里。**

            早前系列名是「磁盘读写 (MB)」，而值又不带单位——读起来是
            「磁盘读写 (MB)  0」，单位离数字很远，扫一眼对不上。

            现在标签只有名称，数值自带单位：「磁盘读写     0 MB」。
          */
          const unitOf = (name: string): string => {
            const found = SERIES.find(entry => t(entry.labelKey) === name)
            return found?.unit ?? ''
          }
          const rows = list.map((item) => {
            const p0 = item as { marker?: string, seriesName?: string, data?: unknown }
            const raw = typeof p0.data === 'number' ? p0.data : undefined
            const unit = unitOf(p0.seriesName ?? '')
            const value = raw === undefined ? '—' : (unit === '' ? String(raw) : `${String(raw)} ${unit}`)
            return `${p0.marker ?? ''}${p0.seriesName ?? ''}<strong style="float:right;margin-left:16px">${value}</strong>`
          })
          return [`<div style="margin-bottom:4px">${head}</div>`, ...rows].join('<br/>')
        },
      },
      xAxis: [0, 1, 2, 3].map(i => ({
        type: 'category',
        gridIndex: i,
        data: axis,
        boundaryGap: false,
        showAxisLine: false,
        axisLabel: { fontSize: 10, color: axisColor, interval: Math.max(0, Math.floor(axis.length / 4) - 1) },
        axisTick: { show: false },
      })),
      yAxis: [0, 1, 2, 3].map(i => {
        // 网格 0–2 对应 CPU/内存/磁盘；网格 3 是网络格，用它的下行系列命名纵轴。
        const s = SERIES[Math.min(i, NET_CELL_INDEX)]
        if (s === undefined) return { type: 'value' as const, gridIndex: i }
        return {
          type: 'value',
          gridIndex: i,
          name: s.unit === '%' ? `${t(s.labelKey)} (%)` : `${t(s.labelKey)} (${s.unit})`,
          nameTextStyle: { fontSize: 10, align: 'left', padding: [0, 0, 2, 0], color: nameColor },
          nameGap: 8,
          min: 0,
          axisLabel: { fontSize: 10, color: axisColor },
          splitNumber: 3,
          // 分隔线也用语义变量：写死 rgba(0,0,0,.06) 在暗色下是黑上叠黑。
          splitLine: { lineStyle: { color: splitColor } },
        }
      }),
      /*
        关掉 `containLabel`：它会把纵轴刻度算进绘图区，左侧被推、右侧不动，
        左右就不齐了（见上方 `cell` 的说明）。
      */
      grid: [0, 1, 2, 3].map(i => ({ ...cell(i) })),
      series: SERIES.map((s, idx) => {
        // 前三条各自独占一格；网络的两条都落在第 4 格。
        const gridIndex = idx < NET_CELL_INDEX ? idx : NET_CELL_INDEX
        return {
          type: 'line' as const,
          // 系列名不带单位：单位跟在数值后面（见 tooltip formatter），
          // 标签里再带一次会变成「磁盘读写 (MB) 0 MB」。
          name: t(s.labelKey),
          xAxisIndex: gridIndex,
          yAxisIndex: gridIndex,
          data: data[s.key],
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 1.4 },
          areaStyle: { opacity: idx === NET_CELL_INDEX ? 0.08 : 0.12 },
          connectNulls: false,
          // 值不带单位：单位已在系列名里，再拼一次会变成「内存 (MB) 531 MB」。
        }
      }),
    }, { notMerge: true })
  }, [frames, t, showMetrics])

  const latest = frames.at(-1)
  /*
    当前值四项，每项带图标。

    图标在这里不是装饰：一行四个数字时，眼睛要靠图标才能快速定位到「哪个是内存」，
    纯文字标签在小字号下扫读成本明显更高。
  */
  const cards: readonly { key: FnosLocaleKey, icon: UsedIconName, value: string }[] = [
    { key: 'runtimeCpu', icon: 'lucide:cpu', value: latest?.cpu === undefined ? '—' : `${latest.cpu.toFixed(1)}%` },
    { key: 'runtimeMemory', icon: 'lucide:memory-stick', value: `${((latest?.rss ?? 0) / 1024 / 1024).toFixed(0)} MB` },
    { key: 'runtimeDisk', icon: 'lucide:hard-drive', value: latest?.io === undefined ? '—' : `${(latest.io / 1024 / 1024).toFixed(2)} MB/s` },
    { key: 'runtimeNetDown', icon: 'lucide:arrow-down', value: latest?.netRx === undefined ? '—' : `${(latest.netRx / 1024 / 1024).toFixed(2)} MB/s` },
    { key: 'runtimeNetUp', icon: 'lucide:arrow-up', value: latest?.netTx === undefined ? '—' : `${(latest.netTx / 1024 / 1024).toFixed(2)} MB/s` },
  ]

  return (
    <section className="dsh-fnos-runtime" aria-labelledby="dsh-fnos-runtime-title">
      <header className="dsh-fnos-authorized-card-header">
        <div className="dsh-fnos-authorized-card-head-text">
          <h3 id="dsh-fnos-runtime-title" className="dsh-fnos-authorized-card-name">
            {/*
              不带 info 图标：标题旁边挂一个「i」在视觉上是噪音，而这段说明本身
              不是必须读的内容——真要解释可以写进正文。
            */}
            {t('runtimeTitle')}
          </h3>
        </div>
      </header>

      {/* 加载中只渲染骨架；错误与空结果不混入读数或图表。 */}
      {infoLoading ? (
        <MenuSkeleton rows={1} variant="runtime-ports" label={t('runtimeInfoLoading')} />
      ) : infoError !== undefined ? (
        <DshEmpty
          className="dsh-fnos-authorized-empty"
          image={<FnosEmptyIllustration size={96} />}
          title={t('runtimeFailed')}
          description={(
            <span className="dsh-fnos-proxy-empty-desc">
              {infoError}
              <button
                type="button"
                className="dsh-fnos-authorized-button"
                onClick={() => { setInfo(undefined); setInfoError(undefined); setInfoRetryTick(value => value + 1) }}
              >
                {t('retry')}
              </button>
            </span>
          )}
        />
      ) : (
        <dl className="dsh-fnos-runtime-ports">
          <div>
            <dt><IconifyIcon name="lucide:plug" />{t('runtimeWebPort')}</dt>
            <dd>{info?.ports.web === undefined ? '—' : String(info.ports.web)}</dd>
          </div>
          <div>
            <dt><IconifyIcon name="lucide:route" />{t('runtimeGatewayChannel')}</dt>
            <dd>{t('runtimeGatewayChannelValue')}</dd>
          </div>
          <div>
            <dt><IconifyIcon name="lucide:list-tree" />{t('runtimePid')}</dt>
            <dd>{info === undefined ? '—' : String(info.pid)}</dd>
          </div>
        </dl>
      )}

      {metricsLoading ? (
        <MenuSkeleton rows={1} variant="runtime-metrics" label={t('runtimeMetricsLoading')} />
      ) : error !== undefined ? (
        <DshEmpty
          className="dsh-fnos-authorized-empty"
          image={<FnosEmptyIllustration size={96} />}
          title={t('runtimeFailed')}
          description={(
            <span className="dsh-fnos-proxy-empty-desc">
              {error}
              <button
                type="button"
                className="dsh-fnos-authorized-button"
                onClick={() => { setFrames([]); setError(undefined); setMetricsLoading(true); setMetricsRetryTick(value => value + 1) }}
              >
                {t('retry')}
              </button>
            </span>
          )}
        />
      ) : frames.length === 0 ? (
        <DshEmpty
          className="dsh-fnos-authorized-empty"
          image={<FnosEmptyIllustration size={96} />}
          description={t('runtimeMetricsEmpty')}
        />
      ) : (
        <>
          {/* 当前值只保留五个数，细节交给曲线与提示框。 */}
          <div className="dsh-fnos-runtime-now">
            {cards.map(c => (
              <div key={c.key} className="dsh-fnos-runtime-now-item">
                <span className="dsh-fnos-runtime-now-label">
                  <IconifyIcon name={c.icon} />
                  {t(c.key)}
                </span>
                <strong className="dsh-fnos-runtime-now-value">{c.value}</strong>
              </div>
            ))}
          </div>

          <div ref={hostRef} className="dsh-fnos-runtime-chart" role="img" aria-label={t('runtimeTitle')} />
        </>
      )}

      {/* 进程树放在曲线下面：指标回答「忙不忙」，进程列表回答「忙在哪个进程上」。 */}
      <RuntimeProcessList t={t} />
    </section>
  )
}
