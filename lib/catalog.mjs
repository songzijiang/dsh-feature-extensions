// dsh-feature-extensions — 功能目录（宿主与客户端共用的元数据）
//
// 字段：
//   id      稳定标识（同时是状态文件里的键、设置页的行 id）
//   title   设置页里的功能名称
//   summary 面向用户的一句话功能说明
//   host    是否包含后端能力
//   client  是否包含界面扩展
//   tail    细项设置入口提示

export const FEATURES = [
  {
    id: 'active-sessions',
    title: '运行中会话',
    summary: '在侧边栏顶部聚合正在运行与未读会话，并将插件、自动化任务与连接器整合为轻量切换栏。',
    host: false,
    client: true,
    tail: '开启即生效，无需额外配置。',
  },
  {
    id: 'ui-scale',
    title: '界面缩放',
    summary: '在输入框工具栏提供一键缩放按钮，可在 100% / 150% / 200% 间快速切换并记住偏好。',
    host: false,
    client: true,
    tail: '点击输入框左侧的缩放按钮即可循环切换。',
  },
  {
    id: 'status-effects',
    title: '状态动效',
    summary: '任务完成烟花、工具调用流光、等待回复光环与异常涟漪，可选桌面小宠物；全屏透明不遮挡操作。',
    host: true,
    client: true,
    tail: '可在设置页「状态动效」自定义各状态动效、强度与小宠物。',
  },
  {
    id: 'deepseek-usage',
    title: '用量与花费',
    summary: '在回复旁显示单轮与本会话预估花费，并在侧边栏提供多 API Key 用量趋势与账户余额面板。',
    host: true,
    client: true,
    tail: '详细统计与平台令牌配置位于侧边栏「DeepSeek 用量」面板。',
  },
  {
    id: 'ai-approval',
    title: 'AI 审批',
    summary: '权限提升请求先由模型自动审查风险并记录审计日志；判定拒绝时直接拒绝本次请求，由 Agent 换方案继续，不再弹人工审批。',
    host: true,
    client: false,
    tail: '开启后自动启用「AI 审批」权限预设，可在对话中使用 /ai-approval 查看状态。',
  },
  {
    id: 'multi-workspace',
    title: '多文件夹工作区',
    summary: '允许单个会话关联多个项目目录作为授权工作根，方便跨仓库协作与读写。',
    host: true,
    client: true,
    tail: '点击输入框左侧的文件夹图标管理当前会话的附加目录。',
  },
  {
    id: 'tool-gate',
    title: '工具披露',
    summary: '按规则控制扩展工具的注入时机（始终启用 / 命中关键词按需启用 / 始终隐藏），精简上下文占用。',
    host: true,
    client: true,
    tail: '可在设置页「工具披露」配置分组规则与逐工具状态。',
  },
]

/** 按 id 取条目。 */
export function featureById(id) {
  return FEATURES.find((feature) => feature.id === id)
}

/** 全部 id（状态表的形状）。 */
export const FEATURE_IDS = FEATURES.map((feature) => feature.id)
