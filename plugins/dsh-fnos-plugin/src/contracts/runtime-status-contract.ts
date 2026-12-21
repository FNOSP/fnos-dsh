/**
 * 「运行」分组的契约：运行信息、实时指标、进程列表与日志流。
 *
 * 这一组数据只读、只用于展示，不参与任何控制流。契约放在这里是因为宿主与
 * 浏览器必须对「哪个数是从哪来的」用同一套说法——两边各写一份字段名，界面上
 * 就会出现「显示 CPU 0% 但进程在跑」这类无声漂移。
 *
 * FNOS-074：原先一次返回全部数据的聚合快照已拆成独立接口：
 * - `runtime/info`：进程号、平台、端口与用户信息（一次性 JSON）；
 * - `runtime/metrics/stream`：SSE 事件 `metrics`，每帧 `RuntimeMetrics`；
 * - `runtime/processes/stream`：SSE 事件 `processes`，每帧 `RuntimeProcessesSnapshot`；
 * - `runtime/logs/stream`：SSE 事件 `snapshot`（`RuntimeLogSnapshot`）后跟 `entry`（`RuntimeLogEntry`）。
 * 三条流都由宿主侧 `better-sse` 会话推送，前端不再轮询快照。
 *
 * ## 为什么区分 `source`
 *
 * 三类指标的可靠程度不同，混在一起会被当成同等可信：
 *
 * | 字段 | 来源 | 可靠性 |
 * | --- | --- | --- |
 * | 端口 | 配置变量 / 请求头 | 确定（就是实际监听的那个） |
 * | CPU、内存 | `process.cpuUsage()`、`process.memoryUsage()` | 确定（本进程实测） |
 * | 磁盘读写 | `/proc/<pid>/io` | 仅 Linux 有；读不到时给 `null`，**不要**填 0 |
 *
 * 读不到就是读不到：填 0 会让用户以为「没有读写」，与「读不到」是两回事。
 *
 * @module dsh-fnos/runtime-status-contract
 */

/** 运行信息（只读一次；不含实时指标与进程列表）。 */
export const FNOS_RUNTIME_INFO_ROUTE = '/plugins/dsh-fnos/runtime/info'

/** 实时指标 SSE 流；事件名 `metrics`，数据为 `RuntimeMetrics`。 */
export const FNOS_RUNTIME_METRICS_STREAM_ROUTE = '/plugins/dsh-fnos/runtime/metrics/stream'

/** 进程列表 SSE 流；事件名 `processes`，数据为 `RuntimeProcessesSnapshot`。 */
export const FNOS_RUNTIME_PROCESSES_STREAM_ROUTE = '/plugins/dsh-fnos/runtime/processes/stream'

/** 日志 SSE 流：首帧 `snapshot` 为 `RuntimeLogSnapshot`，增量事件 `entry` 为 `RuntimeLogEntry`。 */
export const FNOS_RUNTIME_LOGS_STREAM_ROUTE = '/plugins/dsh-fnos/runtime/logs/stream'

/** 实时指标推送间隔（毫秒）。 */
export const RUNTIME_METRICS_INTERVAL_MS = 1000

/** 进程列表推送间隔（毫秒）。 */
export const RUNTIME_PROCESSES_INTERVAL_MS = 2000

/** `runtime/info` 的响应。 */
export interface RuntimeInfo {
  /** 进程 pid。 */
  readonly pid: number
  /** 运行环境标识（如 `fnos` / `local`）。 */
  readonly platform: string
  readonly ports: RuntimePorts
  /** 进程枚举口径；与进程流一致。 */
  readonly processScope: 'tree' | 'user'
  /** 运行用户（uid）；读不到时缺省。 */
  readonly uid?: number
}

/** `runtime/processes/stream` 事件体。 */
export interface RuntimeProcessesSnapshot {
  /**
   * 本应用进程树；非 Linux 上为空数组（读不到 /proc）。
   *
   * 空数组表示「这个环境拿不到」，与「当前没有子进程」是两件事，
   * 界面需要结合 `processTreeAvailable` 区分。
   */
  readonly processes: readonly RuntimeProcess[]
  /** 是否能枚举进程树（Linux 上有 /proc 为 true）。 */
  readonly processTreeAvailable: boolean
  /**
   * 枚举口径。
   *
   * - `user`：同一应用用户（uid）下的全部进程——**包含网关进程**，它们由框架拉起、
   *   ppid 为 1，用进程树永远爬不到；
   * - `tree`：仅本进程的子进程树。
   */
  readonly processScope: 'tree' | 'user'
  /** 运行用户（uid）；读不到时缺省。 */
  readonly uid?: number
}

/**
 * 端口信息。
 *
 * 只含 DSH Web 的实际监听端口。应用网关只监听 Unix Socket，不占 TCP 端口，
 * 因此没有「网关端口」字段；运行页显示的是网关通道语义（NAS 应用网关）。
 */
export interface RuntimePorts {
  /** DSH Web 监听端口（浏览器访问应用链路中 DSH Web 自身的监听端口）。 */
  readonly web?: number
}

/** 一次性进程指标。 */
export interface RuntimeMetrics {
  /** 进程运行时长（毫秒）。 */
  readonly uptimeMs: number
  /**
   * CPU 占用百分比（0–100，按整机核数归一）。
   *
   * **首帧没有值**：百分比必须由两次采样求差得到，只有一个时间点算不出来。
   * 因此首次调用返回 `undefined`，客户端采集两次后才有曲线。
   */
  readonly cpuPercent?: number
  /** 常驻内存（字节）。 */
  readonly rssBytes: number
  /** 堆内存已用（字节）。 */
  readonly heapUsedBytes: number
  /** 堆内存上限（字节）。 */
  readonly heapTotalBytes: number
  /** 磁盘累计读字节；读不到时为 `null`（不是 0）。 */
  readonly diskReadBytes: number | null
  /** 磁盘累计写字节；读不到时为 `null`（不是 0）。 */
  readonly diskWriteBytes: number | null
  /** 本进程累计收字节（网络）；读不到时为 `null`。 */
  readonly netRxBytes: number | null
  /** 本进程累计发字节（网络）；读不到时为 `null`。 */
  readonly netTxBytes: number | null
  /** 采样时刻（epoch 毫秒）。 */
  readonly at: number
}

/** 结束进程的路由（写操作）。 */
export const FNOS_RUNTIME_KILL_ROUTE = '/plugins/dsh-fnos/runtime/kill'

/**
 * 本应用进程树里的一个进程。
 *
 * 字段刻意保持「操作系统本来就这样」的口径：`state` 是 /proc 的单字母状态，
 * 不在宿主侧翻译成中文——翻译属于展示层，契约这一层越少语义越不会漂。
 */
export interface RuntimeProcess {
  readonly pid: number
  readonly ppid: number
  /** /proc 里的进程名（comm）。 */
  readonly name: string
  /** 完整命令行，已把 NUL 换成空格。 */
  readonly command: string
  /** 常驻内存（字节）；读不到时缺省。 */
  readonly rssBytes?: number
  /** /proc stat 的状态字母，如 `R`/`S`/`Z`。 */
  readonly state: string
  /** 是否为进程树根（本应用主进程）。 */
  readonly isRoot: boolean
  /** 是否允许结束（根进程与 init 为 false）。 */
  readonly canKill: boolean
}


/**
 * 任务日志转交路由。
 *
 * 浏览器侧的功能执行链（插件安装 / nrm / 依赖修复）把日志 POST 到这里，宿主再
 * 写进运行日志服务——`ctx.logger` 只在宿主侧存在，浏览器直接调不到。
 */
export const FNOS_RUNTIME_TASK_LOG_ROUTE = '/plugins/dsh-fnos/runtime/task-log'

/** 一条待写入运行日志的记录。 */
export interface RuntimeTaskLogPayload {
  /** 级别；与宿主日志服务的三个方法一一对应。 */
  readonly level: 'info' | 'warn' | 'error'
  /** 正文（已含功能前缀）。 */
  readonly text: string
}

/** 日志级别；与 Cordis 的数字级别对应。 */
export type RuntimeLogLevel = 'error' | 'warn' | 'info' | 'debug'

/** 一条日志。 */
export interface RuntimeLogEntry {
  /** 单调递增序号，用于稳定排序与去重。 */
  readonly seq: number
  /** 产生时刻（epoch 毫秒）。 */
  readonly at: number
  /** 来源（Cordis 里的 logger 名，通常是插件名）。 */
  readonly name: string
  readonly level: RuntimeLogLevel
  /** 已压成一行的正文。 */
  readonly text: string
}

/** 日志快照。 */
/**
 * 日志条数的上限。
 *
 * 前后端共用这一个值：宿主用它截断查询（`readLogs`），界面用它钳制输入框。
 * 两处各写一个数字迟早会漂——界面允许 5000、服务端只给 2000，用户会以为丢日志。
 *
 * 值取 2000：单行平均约 120 字节，2000 条约 240 KiB，一次性传给浏览器不至于卡顿；
 * 再大就该靠虚拟化 + 分页，而不是把整份灌进内存。
 */
export const RUNTIME_LOG_MAX_LIMIT = 2000

/** 默认条数（首屏与「重置」用）。 */
export const RUNTIME_LOG_DEFAULT_LIMIT = 200

export interface RuntimeLogSnapshot {
  /** 过滤前的缓冲总数，便于界面显示「显示 N / 共 M」。 */
  readonly total: number
  /** 已按「新到旧」排序的条目。 */
  readonly entries: readonly RuntimeLogEntry[]
  /** 本次生效的条数上限。 */
  readonly limit: number
  /**
   * 日志落盘目录的绝对路径；宿主未接上时为 undefined。
   *
   * 界面用它渲染「查看日志」按钮——在 fnOS 文件管理器里定位到这个目录，用户能
   * 看到按大小轮转的历史 `.log` 文件。
   */
  readonly logDirectory?: string
  /**
   * 本次结果的来源范围。
   *
   * - `memory`：只查了内存缓冲（默认）；
   * - `files`：连磁盘上按大小轮转的历史 `.log` 一起查了。
   */
  readonly scope?: 'memory' | 'files'
}
