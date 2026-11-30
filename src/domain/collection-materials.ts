/**
 * Entry copy for the server-backed classroom experiment.
 *
 * Unlike the memory-only preview material, this copy explicitly describes
 * server storage and restart recovery. It is injected into mountEntry via
 * options; the preview default (ENTRY_MATERIAL) is unchanged.
 */

import type { EntryAcknowledgement } from './entry-materials.js';

export interface EntryMaterialShape {
  readonly consentVersion: string;
  readonly instructionsVersion: string;
  readonly title: string;
  readonly status: string;
  readonly sections: ReadonlyArray<{ readonly title: string; readonly text: string }>;
  readonly pending: string;
  readonly checks: ReadonlyArray<string>;
}

export const PREVIOUS_COLLECTION_CONSENT_VERSIONS = [
  'collect-consent-2026-11-29-v4',
  'collect-consent-2026-11-29-v6',
  'collect-consent-2026-11-29-v7',
  'collect-consent-2026-11-30-v8',
  'collect-consent-2026-11-30-v9',
];


export const PREVIOUS_COLLECTION_INSTRUCTIONS_VERSION = 'collect-instructions-2026-11-29-v4';

export const COLLECTION_MATERIAL: EntryMaterialShape = {
  consentVersion: 'collect-consent-2026-11-30-v10',
  instructionsVersion: 'collect-instructions-2026-11-30-v5',
  title: '预测任务参与知情同意书',
  status: '研究参与说明',
  sections: [
    {
      title: '参与内容',
      text: '本任务关注人们如何根据历史信息和 AI 助手建议做出预测。任务包含操作引导、问卷与正式预测。操作引导中会说明正式轮数与 AI 助手安排。每轮从三台机器中预测本轮实际中奖的一台，报告信心，并在查看参考建议后确认最终答案。每轮只有一台机器中奖。',
    },
    {
      title: '自愿参与与退出',
      text: '是否参与由你决定。你可以在过程中随时关闭页面；已完成并保存的步骤会保留，在同一浏览器会话中刷新可从已保存位置继续，也可以选择不再继续。退出不会删除已保存的记录。',
    },
    {
      title: '记录哪些信息',
      text: '系统分配匿名参与者编号（不含姓名，不保存参与码），并记录参与方式、设备类型、同意版本、试玩选择、正式选择、信心、作答时间、助手对话、页面呈现、积分与结果。请勿在对话中输入姓名、电话或其他个人资料。',
    },
    {
      title: '记录如何保存',
      text: '你的作答与对话记录保存在研究服务器数据库中。每次保存以服务器回执为准。在同一浏览器和标签页中刷新时，已确认的作答会从服务器恢复，未确认的作答会以相同记录 ID 自动重试。完成后可下载本人记录。关闭标签页可能丢失尚未确认的缓存，清除 Cookie 或更换浏览器后暂不能自行找回会话。如有疑问，可联系现场研究人员。',
    },
    {
      title: '体验与报酬',
      text: '任务可能带来短暂的犹豫或答错后的挫败感，不适时可停止。正式轮预测正确可获得积分，免费试拉不计分。本次实验积分暂不兑换报酬。',
    },
    {
      title: 'AI 助手',
      text: '任务过程中可查看 AI 助手给出的本轮建议。建议会在当前页面的助手弹窗中显示；你可以保留自己的判断，也可以据此调整最终预测。',
    },
  ],
  pending: '',
  checks: ['我已阅读并知晓'],
};

/** Entry acknowledgement extended with the collect-mode credential probes. */
export interface CollectionEntryAcknowledgement extends EntryAcknowledgement {
  entry_code: string;
  participation_mode: 'on_site' | 'remote';
  device_class: 'mobile' | 'desktop' | 'tablet' | 'unknown';
}
