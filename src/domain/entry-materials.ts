/** Draft copy for the local preview only; replace with approved study copy before recruitment. */
export const ENTRY_MATERIAL = {
  consentVersion: 'preview-consent-2026-11-30-v7',
  instructionsVersion: 'preview-instructions-2026-11-30-v4',
  title: '预测任务参与知情同意书',
  status: '演示草稿 · 非正式招募',
  sections: [
    {
      title: '参与内容',
      text: '本任务关注人们如何根据历史信息和 AI 助手建议做出预测。任务包含试玩、问卷与多轮正式预测。每轮从三台机器中预测本轮实际中奖的一台，报告信心，并在查看参考建议后确认最终答案。',
    },
    {
      title: '自愿参与与退出',
      text: '是否体验由你决定。你可以选择不参加，也可以在过程中关闭页面。关闭或刷新会清空当前演示记录；你已下载的文件仍保留在自己的设备上。',
    },
    {
      title: '记录哪些信息',
      text: '本任务记录同意版本、试玩选择、正式选择、信心、作答时间、助手对话、页面呈现、积分与结果，用于研究分析。请勿在对话中输入姓名、电话或其他个人资料。',
    },
    {
      title: '记录如何保存',
      text: '作答与对话记录仅保存在当前页面内存中，不上传到远程研究数据库。完成后可自行下载 JSON 记录；刷新后不能恢复。本说明仅适用于当前本地演示。',
    },
    {
      title: '体验与报酬',
      text: '任务可能带来短暂的犹豫或答错后的挫败感，不适时可停止。预测正确将获得积分；正式积分用于计算任务奖励；试玩不显示积分，不计入正式成绩或奖励，具体兑换规则以研究现场说明为准。',
    },
    {
      title: 'AI 助手',
      text: '任务过程中可查看 AI 助手给出的本轮建议。建议会在当前页面的助手弹窗中显示；你可以保留自己的判断，也可以据此调整最终预测。',
    },
  ],
  pending:
    '正式参与资格、预计时长、报酬、研究负责人及联系方式、伦理审批信息、数据保存期限与撤回办法尚待确认。正式招募前须替换为研究团队确认的完整文本。',
  checks: [],
} as const;

export interface EntryAcknowledgement {
  consent_version: string;
  instructions_version: string;
  accepted_at: string;
  started_at: string;
}
