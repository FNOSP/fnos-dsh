/** 配置表单与用量区块的文案。 */

/** 简体中文文案。 */
export const zh = {
  // 区块标题
  sectionTitle: '平台用量',
  refreshHint: '用量来自平台免费查询端点，后台自动刷新',
  refresh: '刷新',
  refreshing: '刷新中',
  toggleOn: '智能搜索',
  loading: '正在读取用量快照…',
  unavailable: '用量快照不可用',
  stale: '快照已过期，搜索仍会正常发起',
  fetchedAt: '获取时间',
  tinyfishTitle: 'TinyFish',
  tavilyTitle: 'Tavily',
  noAccount: '未配置账号',
  balance: '钱包余额',
  autoReload: '自动充值',
  searchRate: '搜索单价',
  keyUsage: 'Key 用量',
  plan: '套餐',
  planUsage: '套餐用量',
  paygoUsage: '按量付费用量',

  // 官方配置表单的框架文案
  formUnavailable: '当前的 DSH 部署没有向本页提供该插件的配置。',
  formReadOnly: '当前部署以只读方式保存设置，无法修改。',
  formSaveFailed: '保存未生效，请检查填写内容后重试。',
  formSave: '保存',
  formSaving: '保存中…',
  formOverridden: '已覆盖',
  formReset: '重置',
  formInvalidNumber: '请输入正整数',

  // 配置项
  accountsTitle: '平台账号',
  accountsHint: '每个平台可配置多个 key，请求会在同一平台的账号之间轮转分摊。key 以密文存储，不会回显。',
  accountKey: 'API key',
  accountKeyPlaceholder: '粘贴平台 API key',
  accountLabel: '备注名',
  accountLabelPlaceholderTinyfish: '例如 tinyfish-{index}',
  accountLabelPlaceholderTavily: '例如 tavily-{index}',
  accountLabelPlaceholder: '例如 platform-{index}',
  accountAdd: '添加账号',
  accountRemove: '删除',
  accountCancel: '取消',
  accountConfirm: '添加',
  accountEmpty: '尚未配置账号，该平台当前禁用。',
  accountKeepBlank: '留空表示保持已存储的 key 不变。',
  accountIndex: '账号',
  accountKeySet: 'key 已保存',
  accountEdit: '编辑',
  accountCopy: '复制 key',
  accountCopied: '已复制',
  accountCopyFailed: '复制失败',
  accountSave: '保存',
  accountEditKeyPlaceholder: '留空表示不修改该 key',
  accountEditHint: '留空表示保持原 key 不变；备注名清空即删除备注。',

  orderTitle: '转移与均摊',
  sourceOrder: '来源顺序',
  sourceOrderHint: '按顺序尝试来源；官方搜索固定参与，作为链尾兜底。',
  sourceOrderOfficial: '官方搜索',
  timeoutMs: '每来源超时（毫秒）',
  timeoutMsHint: '单个账号一次搜索请求的超时时间，需小于工具层总预算。',
  samePlatformRetry: '同平台重试',
  samePlatformRetryHint: '某账号失败后是否继续尝试同平台其它账号。',

  usageTitle: '用量展示与探测',
  usageRefreshMinutes: '用量刷新间隔（分钟）',
  usageRefreshMinutesHint: '平台用量快照的后台刷新周期，取值范围 1–60。',
  requestProbe: '请求前探测',
  requestProbeHint: '根据用量快照提前跳过额度不足的账号。',
  on: '开',
  off: '关',
} as const

/** 英文文案。 */
export const en = {
  sectionTitle: 'Platform usage',
  refreshHint: 'Usage comes from free platform query endpoints and refreshes in the background',
  refresh: 'Refresh',
  refreshing: 'Refreshing',
  toggleOn: 'Smart search',
  loading: 'Reading the usage snapshot…',
  unavailable: 'Usage snapshot unavailable',
  stale: 'The snapshot is stale; searches still run normally',
  fetchedAt: 'Fetched',
  tinyfishTitle: 'TinyFish',
  tavilyTitle: 'Tavily',
  noAccount: 'No account configured',
  balance: 'Wallet balance',
  autoReload: 'Auto reload',
  searchRate: 'Search rate',
  keyUsage: 'Key usage',
  plan: 'Plan',
  planUsage: 'Plan usage',
  paygoUsage: 'Pay-as-you-go usage',

  formUnavailable: 'This DSH deployment does not serve this plugin\'s configuration.',
  formReadOnly: 'This deployment stores settings read-only, so they cannot be edited.',
  formSaveFailed: 'The save did not take effect; check the values and try again.',
  formSave: 'Save',
  formSaving: 'Saving…',
  formOverridden: 'Overridden',
  formReset: 'Reset',
  formInvalidNumber: 'Enter a positive whole number',

  accountsTitle: 'Platform accounts',
  accountsHint: 'Each platform takes one or more keys; requests spread across the accounts of the same platform. Keys are stored as secrets and never echoed back.',
  accountKey: 'API key',
  accountKeyPlaceholder: 'Paste the platform API key',
  accountLabel: 'Label',
  accountLabelPlaceholderTinyfish: 'for example tinyfish-{index}',
  accountLabelPlaceholderTavily: 'for example tavily-{index}',
  accountLabelPlaceholder: 'for example platform-{index}',
  accountAdd: 'Add account',
  accountRemove: 'Remove',
  accountCancel: 'Cancel',
  accountConfirm: 'Add',
  accountEmpty: 'No account configured; this platform is disabled.',
  accountKeepBlank: 'Leave blank to keep the stored key.',
  accountIndex: 'Account',
  accountKeySet: 'key stored',
  accountEdit: 'Edit',
  accountCopy: 'Copy key',
  accountCopied: 'Copied',
  accountCopyFailed: 'Copy failed',
  accountSave: 'Save',
  accountEditKeyPlaceholder: 'Leave blank to keep the stored key',
  accountEditHint: 'Leave blank to keep the current key; clearing the label removes it.',

  orderTitle: 'Failover and spreading',
  sourceOrder: 'Source order',
  sourceOrderHint: 'Sources are tried in order; the official search always participates as the final fallback.',
  sourceOrderOfficial: 'Official search',
  timeoutMs: 'Per-source timeout (ms)',
  timeoutMsHint: 'Timeout for one search request per account; must stay below the tool budget.',
  samePlatformRetry: 'Retry within platform',
  samePlatformRetryHint: 'Whether to try the platform\'s other accounts after one fails.',

  usageTitle: 'Usage and probing',
  usageRefreshMinutes: 'Usage refresh interval (minutes)',
  usageRefreshMinutesHint: 'Background refresh period for usage snapshots, between 1 and 60.',
  requestProbe: 'Pre-request probe',
  requestProbeHint: 'Skip accounts whose snapshot shows an exhausted quota.',
  on: 'On',
  off: 'Off',
} as const

/** 用量区块与配置表单的文案键。 */
export type UsageLocaleKey = keyof typeof zh

/** 备注名 placeholder 的 locale key：按平台给专属示例，未知平台回落通用文案。 */
export function labelPlaceholderKey(platform: string): UsageLocaleKey {
  if (platform === 'tinyfish') return 'accountLabelPlaceholderTinyfish'
  if (platform === 'tavily') return 'accountLabelPlaceholderTavily'
  return 'accountLabelPlaceholder'
}

/** 备注名 placeholder 模板里的序号占位符。 */
const LABEL_PLACEHOLDER_INDEX = '{index}'

/**
 * 按序号渲染备注名 placeholder（FNOS-061）。
 *
 * 模板留在各语言包里（`例如 tinyfish-{index}`），数字由调用方按「这会成为第几个
 * 账号」计算：新增行取「已有数量 + 1」，编辑行取该行自身序号。把序号交给调用方
 * 而不是写进语言包，是为了让示例始终与列表行号一致，也避免每种语言各写一套数字。
 *
 * @param template - 含 `{index}` 的语言包模板。
 * @param ordinal - 账号序号（从 1 开始）。
 * @returns 替换序号后的示例文案。
 */
export function formatLabelPlaceholder(template: string, ordinal: number): string {
  return template.replaceAll(LABEL_PLACEHOLDER_INDEX, String(ordinal))
}
