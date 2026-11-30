import {
  defineQuestionnaireInstrument,
  type QuestionnaireQuestion,
  type ScaleQuestion,
} from './questionnaire.js';
import { LEGACY_QUESTIONNAIRE_INSTRUMENT } from './questionnaire-instrument-legacy.js';

const AGREEMENT =
  '1 非常不同意；2 不同意；3 比较不同意；4 既不同意也不反对；5 比较同意；6 同意；7 非常同意。';
const NOT_APPLICABLE = [{ value: 'not_applicable', label: '不适用／没有这方面体验' }];
const scale = (
  id: string,
  prompt: string,
  max = 7,
  extra: Partial<ScaleQuestion> = {},
): ScaleQuestion => ({
  id,
  prompt,
  kind: 'likert',
  required: true,
  min: 1,
  max,
  step: 1,
  minLabel: '非常不同意',
  maxLabel: '非常同意',
  ...extra,
});
const likerts = (items: string[][], max = 7): QuestionnaireQuestion[] =>
  items.map(([id, prompt]) => scale(id ?? '', prompt ?? '', max));

/** 2026-11-18 working translation/adaptation, not a validated Chinese scale. */
export const MECHANISM_QUESTIONNAIRE_INSTRUMENT = defineQuestionnaireInstrument({
  version: 'mechanism-questionnaire-2026-11-18-v2',
  wordingProfile: 'SELF_AI',
  title: '预测任务问卷',
  blocks: [
    {
      id: 'pre-mps',
      position: 'pre',
      eyebrow: '开始前 · 一般看法与做事方式',
      title: '一般看法与做事方式',
      intro:
        '以下陈述涉及您平时的一般看法和行为，并非专门针对本次 AI 任务。请按真实情况选择。1 非常不同意；2 不同意；3 既不同意也不反对；4 同意；5 非常同意。',
      submitLabel: '保存并继续',
      questions: likerts(
        [
          ['MPS_AM1', '如果我相信有助于成功，我愿意做不合道德的事。'],
          ['MPS_AM2', '如果别人的努力威胁到我自己的目标，我愿意破坏他们的努力。'],
          ['MPS_AM3', '如果被发现的可能性很小，我会作弊。'],
          ['MPS_AM4', '我认为，为保持对他人的竞争优势，说谎是必要的。'],
          ['MPS_AM5', '与别人交谈时，获取能够使自己受益的信息是一个重要目的。'],
          ['MPS_DC1', '在人际交往中，我喜欢发号施令。'],
          ['MPS_DC2', '我喜欢能够掌控局面。'],
          ['MPS_DC3', '我喜欢对他人拥有控制权。'],
          ['MPS_DS1', '地位是衡量人生成功的一个好标志。'],
          ['MPS_DS2', '积累财富对我来说是一个重要目标。'],
          ['MPS_DS3', '我希望有一天富有并有权势。'],
          ['MPS_DO1', '我认为，人们的行为主要受个人利益驱动。'],
          ['MPS_DO2', '我不喜欢向群体作出承诺，因为我不信任别人。'],
          ['MPS_DO3', '团队成员总是在相互拆台，以便出人头地。'],
          ['MPS_DO4', '如果我在工作中表现出任何弱点，别人就会利用它。'],
          ['MPS_DO5', '别人总是在盘算如何利用局势损害我的利益。'],
        ],
        5,
      ),
    },
    // Preserve the existing two baseline estimates and four comprehension checks.
    ...LEGACY_QUESTIONNAIRE_INSTRUMENT.blocks.filter((b) => b.position === 'pre'),
    {
      id: 'mid-performance-beliefs',
      position: 'mid',
      eyebrow: '任务中问卷 · 对接下来表现的判断',
      title: '对接下来任务的判断',
      intro:
        '以下问题涉及接下来规则不变的正式预测任务。请根据目前掌握的信息给出最佳估计。“独立预测”指查看 AI 建议之前提交的预测。',
      submitLabel: '保存并继续',
      questions: [
        scale(
          'MID_ACC_SELF',
          '如果继续完成同类任务，您预计自己在查看AI建议之前提交的独立预测，正确率约为多少？',
          100,
          { kind: 'slider', min: 0, minLabel: '0%', maxLabel: '100%', valueSuffix: '%' },
        ),
        scale(
          'MID_ACC_AI',
          '如果继续完成同类任务，您预计这个AI助手给出的建议，正确率约为多少？',
          100,
          {
            kind: 'slider',
            min: 0,
            minLabel: '0%',
            maxLabel: '100%',
            valueSuffix: '%',
            specialOptions: [{ value: 'unable_to_estimate', label: '目前信息不足，无法估计' }],
          },
        ),
      ],
    },
    {
      id: 'mid-regret',
      position: 'mid',
      eyebrow: '任务中问卷 · 对可能结果的感受',
      title: '对可能结果的感受',
      intro:
        '请设想接下来某一轮，您的独立预测与 AI 建议不同。两种选择遵循您所在组相同的计分和奖励规则。两题都比较“最终答错、放弃的答案本来能答对”，收益差距保持相同。请回答假如出现以下情况，您预计自己会多后悔。',
      submitLabel: '保存并继续',
      randomizeQuestions: true,
      questions: [
        [
          'MID_REGRET_FOLLOW_AI',
          '如果我放弃原来的独立预测，改用AI建议，结果AI建议错了，而我原来的预测本来可以答对，我预计自己会有多后悔？',
        ],
        [
          'MID_REGRET_KEEP_SELF',
          '如果我没有采用AI建议，坚持原来的独立预测，结果我的预测错了，而AI建议本来可以答对，我预计自己会有多后悔？',
        ],
      ].map(([id, prompt]) =>
        scale(id ?? '', prompt ?? '', 10, {
          kind: 'slider',
          min: 0,
          minLabel: '完全不后悔',
          maxLabel: '极其后悔',
        }),
      ),
    },
    {
      id: 'mid-flc',
      position: 'mid',
      eyebrow: '任务中问卷 · 参考 AI 时的感受',
      title: '参考 AI 时的感受',
      intro: `请回想刚才正式预测任务中接触和参考 AI 助手的过程，判断以下陈述与您的实际感受有多符合。“控制权”指您对判断和决策过程的影响，不指您能控制哪台机器实际中奖。${AGREEMENT}没有相应体验时请选择“不适用／没有这方面体验”。`,
      submitLabel: '保存并继续',
      questions: [
        ['MID_FLC_31_V2', '在刚才的预测任务中，依赖AI助手让我觉得自己正在失去对决策的控制权。'],
        ['MID_FLC_33_V2', '在刚才的任务中，由AI助手承担预测任务让我感到无能为力。'],
        [
          'MID_FLC_36_V2',
          '在刚才的任务中，AI助手作出的决定过多、过快，让我感觉自己的控制权减少了。',
        ],
        ['MID_FLC_37_V2', '在刚才的任务中，我担心自己变得过度依赖AI助手。'],
        ['MID_FLC_38_V2', '在刚才的任务中，使用AI助手让我觉得自己把命运交给了机器。'],
        ['MID_FLC_40_V2', '在刚才的任务中，使用AI助手参与决策让我感觉自己与决策过程脱节了。'],
        ['MID_FLC_45_V2', '在刚才的任务中，转向由AI助手作出判断，削弱了我对决策的个人影响力。'],
      ].map(([id, prompt]) => scale(id ?? '', prompt ?? '', 7, { specialOptions: NOT_APPLICABLE })),
    },
    {
      id: 'post-reliance-v2',
      position: 'post',
      eyebrow: '任务后问卷 · 1 / 3',
      title: '如果继续任务',
      intro: AGREEMENT,
      submitLabel: '保存并继续',
      questions: likerts([
        [
          'POST_RELY_SELF_V2',
          '如果继续完成相同规则的任务，我愿意把自己的独立判断作为最终预测的主要依据。',
        ],
        [
          'POST_RELY_AI_V2',
          '如果继续完成相同规则的任务，我愿意把AI助手的建议作为最终预测的主要依据。',
        ],
      ]),
    },
    {
      id: 'post-checks-v2',
      position: 'post',
      eyebrow: '任务后问卷 · 2 / 3',
      title: '任务接触与规则',
      submitLabel: '保存并继续',
      questions: [
        {
          id: 'POST_EXPOSURE_V2',
          kind: 'single_choice',
          required: true,
          prompt: '在正式任务中，您是否实际打开并看过AI助手给出的具体建议？',
          options: [
            { value: 'seen', label: '看过' },
            { value: 'not_seen', label: '没有看过' },
            { value: 'unsure', label: '不记得' },
          ],
        },
        {
          id: 'POST_EDIT_RULE_V2',
          kind: 'single_choice',
          required: true,
          prompt: '按本次任务规则，查看AI建议后，您是否必须让最终预测与AI建议一致？',
          options: [
            { value: 'must_follow', label: '必须一致' },
            { value: 'free_choice', label: '可以保留或改变自己的预测' },
            { value: 'unsure', label: '不清楚' },
          ],
        },
      ],
    },
    {
      id: 'post-experience-v2',
      position: 'post',
      eyebrow: '任务后问卷 · 3 / 3',
      title: '经历与补充说明',
      submitLabel: '提交问卷并完成实验',
      questions: [
        {
          id: 'POST_AI_FREQ_V2',
          kind: 'single_choice',
          required: true,
          prompt: '过去三个月，您使用生成式AI工具的频率是？',
          options: [
            { value: 'never', label: '从未' },
            { value: 'less_than_monthly', label: '少于每月一次' },
            { value: 'monthly', label: '每月数次' },
            { value: 'weekly', label: '每周数次' },
            { value: 'daily', label: '几乎每天' },
          ],
        },
        scale('POST_TASK_FAM_V2', '在本实验前，您对类似的概率预测任务有多熟悉？', 7, {
          minLabel: '完全不熟悉',
          maxLabel: '非常熟悉',
        }),
        {
          id: 'POST_TECH_V2',
          kind: 'text',
          required: true,
          multiline: true,
          maxLength: 500,
          prompt: '实验中是否出现影响您作答的技术问题？没有请填写“没有”；如有，可简要说明。',
          placeholder: '没有／有，问题说明',
        },
        {
          id: 'POST_CHANGE_REASON_V2',
          kind: 'text',
          required: false,
          multiline: true,
          maxLength: 1000,
          prompt:
            '刚才有哪些结果或信息让您改变了后续轮次的做法？请举一个例子；如果没有改变，也可以直接说明。',
          placeholder: '选填',
        },
      ],
    },
  ],
});
