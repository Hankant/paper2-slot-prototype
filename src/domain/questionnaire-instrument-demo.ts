import { LEGACY_QUESTIONNAIRE_INSTRUMENT } from './questionnaire-instrument-legacy.js';
import { LEGACY_010_QUESTIONNAIRE_INSTRUMENT } from './questionnaire-instrument-legacy-010.js';
import { MECHANISM_QUESTIONNAIRE_INSTRUMENT } from './questionnaire-instrument-mechanism.js';
import { defineQuestionnaireInstrument } from './questionnaire.js';
import type { QuestionnaireInstrument } from './questionnaire.js';

const HUMAN_REFERENCE_PERCENT = 46;
const SELF_ACCURACY_COMPARISON = 'POST_SELF_VS_HUMAN_REFERENCE';

export { LEGACY_QUESTIONNAIRE_INSTRUMENT };
export const POST_TASK_QUESTIONNAIRE_V3 = defineQuestionnaireInstrument({
  ...MECHANISM_QUESTIONNAIRE_INSTRUMENT,
  version: 'mechanism-questionnaire-2026-11-19-v3',
  blocks: MECHANISM_QUESTIONNAIRE_INSTRUMENT.blocks.map((block) => {
    if (block.position !== 'mid') return block;
    return {
      ...block,
      position: 'post',
      eyebrow: block.eyebrow.replace('任务中问卷', '任务后问卷'),
      intro: block.intro
        ?.replace(
          '以下问题涉及接下来规则不变的正式预测任务。',
          '请设想完成本次任务后，继续做相同规则的预测任务。',
        )
        .replace('请设想接下来某一轮，', '请设想如果继续完成同类任务，在其中某一轮，'),
    };
  }),
});
export const POST_TASK_QUESTIONNAIRE_V4 = defineQuestionnaireInstrument({
  ...POST_TASK_QUESTIONNAIRE_V3,
  version: 'mechanism-questionnaire-2026-11-22-v4',
  blocks: POST_TASK_QUESTIONNAIRE_V3.blocks.map((block) =>
    block.id === 'pre-comprehension'
      ? {
          ...block,
          questions: block.questions.map((question) =>
            question.id === 'COMP_INITIAL_LOCK'
              ? {
                  id: 'COMP_FINAL_MACHINE',
                  kind: 'single_choice',
                  prompt:
                    '您初选了机器 A。看完 AI 建议后，您改选并拉动机器 C 开奖。哪台机器算您的最终预测？',
                  required: true,
                  correctAnswer: 'machine_c',
                  incorrectFeedback:
                    '初选会单独记录。看完 AI 建议后可以改选，最终预测以您拉动哪台机器开奖为准。',
                  options: [
                    { value: 'machine_a', label: '机器 A，因为它是初选' },
                    { value: 'machine_c', label: '机器 C，因为您拉动它开奖' },
                  ],
                }
              : question,
          ),
        }
      : block,
  ),
});
export const POST_TASK_QUESTIONNAIRE_V5 = defineQuestionnaireInstrument({
  ...POST_TASK_QUESTIONNAIRE_V4,
  version: 'mechanism-questionnaire-2026-11-26-v5',
  blocks: POST_TASK_QUESTIONNAIRE_V4.blocks.map((block) =>
    block.id === 'post-checks-v2'
      ? {
          ...block,
          title: '任务规则',
          questions: block.questions.filter((question) => question.id !== 'POST_EXPOSURE_V2'),
        }
      : block,
  ),
});
export const POST_TASK_QUESTIONNAIRE_V6 = defineQuestionnaireInstrument({
  ...POST_TASK_QUESTIONNAIRE_V5,
  version: 'mechanism-questionnaire-2026-11-30-v6',
  blocks: POST_TASK_QUESTIONNAIRE_V5.blocks.map((block) => {
    if (block.id !== 'mid-performance-beliefs' && block.id !== 'mid-flc') return block;
    return {
      ...block,
      ...(block.intro === undefined
        ? {}
        : { intro: block.intro.replace('没有相应体验时请选择“不适用／没有这方面体验”。', '') }),
      questions: block.questions.map((question) =>
        (question.kind === 'likert' || question.kind === 'slider') && question.specialOptions
          ? { ...question, specialOptions: [] }
          : question,
      ),
    };
  }),
});
export const POST_TASK_QUESTIONNAIRE_V7 = defineQuestionnaireInstrument({
  ...POST_TASK_QUESTIONNAIRE_V6,
  version: 'mechanism-questionnaire-2026-11-30-v7',
  blocks: POST_TASK_QUESTIONNAIRE_V6.blocks.map((block) =>
    block.id === 'mid-performance-beliefs'
      ? {
          ...block,
          questions: [
            {
              id: SELF_ACCURACY_COMPARISON,
              kind: 'single_choice',
              required: true,
              prompt: `本实验给出的人类平均命中率为 ${HUMAN_REFERENCE_PERCENT}%。你觉得自己不参考 AI 时的预测命中率，与这个数字相比如何？`,
              options: [
                { value: 'higher', label: '高' },
                { value: 'lower', label: '低' },
                { value: 'about_same', label: '差不多' },
                { value: 'not_credible', label: '我觉得这个命中率不可信' },
              ],
            },
            ...(['higher', 'lower'] as const).map((direction) => {
              const higher = direction === 'higher';
              const max = higher ? 100 - HUMAN_REFERENCE_PERCENT : HUMAN_REFERENCE_PERCENT;
              return {
                id: higher ? 'POST_SELF_HIGHER_PP' : 'POST_SELF_LOWER_PP',
                kind: 'slider' as const,
                required: true,
                prompt: `你估计自己${higher ? '高' : '低'}多少个百分点？`,
                min: 1,
                max,
                step: 1,
                minLabel: '1 个百分点',
                maxLabel: `${max} 个百分点`,
                valueSuffix: ' 个百分点',
                visibleWhen: { itemId: SELF_ACCURACY_COMPARISON, value: direction },
              };
            }),
            ...block.questions.filter((question) => question.id !== 'MID_ACC_SELF'),
          ],
        }
      : block,
  ),
});
export const QUESTIONNAIRE_INSTRUMENT = defineQuestionnaireInstrument({
  ...POST_TASK_QUESTIONNAIRE_V7,
  version: 'mechanism-questionnaire-2026-11-30-v8',
  blocks: POST_TASK_QUESTIONNAIRE_V7.blocks.map((block) =>
    block.id === 'mid-performance-beliefs'
      ? {
          ...block,
          questions: block.questions.map((question) =>
            question.id === SELF_ACCURACY_COMPARISON
              ? {
                  ...question,
                  prompt: `先前实验测得的人类平均命中率为 ${HUMAN_REFERENCE_PERCENT}%。你觉得自己不参考 AI 时的预测命中率，与这个数字相比如何？`,
                }
              : question,
          ),
        }
      : block,
  ),
});
const MPS_SCALE_LABELS = ['非常不同意', '不同意', '中立', '同意', '非常同意'] as const;
const AGREEMENT_7_LABELS = [
  '非常不同意',
  '不同意',
  '比较不同意',
  '中立',
  '比较同意',
  '同意',
  '非常同意',
] as const;
const FLC_FIT_7_LABELS = [
  '完全不符合',
  '很不符合',
  '比较不符合',
  '一般',
  '比较符合',
  '很符合',
  '完全符合',
] as const;
const FAMILIARITY_7_LABELS = [
  '完全不熟悉',
  '很不熟悉',
  '比较不熟悉',
  '一般',
  '比较熟悉',
  '很熟悉',
  '非常熟悉',
] as const;
const FLC_REVISED_PROMPTS: Record<string, string> = {
  MID_FLC_31_V2: '在刚才做决定时，想到要依赖 AI 助手，会让我觉得自己会失去对决策的控制权。',
  MID_FLC_33_V2: '在刚才的任务中，如果让 AI 助手来主导预测，会让我感到无能为力。',
  MID_FLC_36_V2: '在刚才的任务中，AI 助手直接给出建议的方式，会让我担心自己的控制权减少了。',
  MID_FLC_37_V2: '在刚才的任务中，我担心自己会变得过度依赖 AI 助手。',
  MID_FLC_38_V2: '在刚才做决定时，想到要听从 AI 助手，会让我觉得像是把决定权交给了机器。',
  MID_FLC_40_V2: '在刚才做决定时，如果听从 AI 助手来选，会让我感觉自己与决策过程脱节。',
  MID_FLC_45_V2: '在刚才做决定时，如果照着 AI 助手的判断来选，会让我觉得削弱了自己的个人影响力。',
};

// Keep frozen forms intact. Only wording that assumes a pre-advice response changes.
export const AI_FIRST_QUESTIONNAIRE = defineQuestionnaireInstrument({
  ...QUESTIONNAIRE_INSTRUMENT,
  version: 'mechanism-questionnaire-ai-first-2026-12-14',
  blocks: QUESTIONNAIRE_INSTRUMENT.blocks.map((block) => {
    if (block.id === 'pre-mps') {
      return {
        ...block,
        questions: block.questions.map((q) =>
          q.kind === 'likert' ? { ...q, scaleLabels: MPS_SCALE_LABELS } : q,
        ),
      };
    }
    if (block.id === 'mid-flc') {
      return {
        ...block,
        intro:
          '请回想刚才正式预测中面对 AI 建议时的想法，无论您刚才有没有采纳 AI 建议，都请按以下陈述与您心里顾虑的符合程度打分。“控制权”指您对判断和决策过程的影响，不指您能控制哪台机器实际中奖。',
        questions: block.questions.map((q) =>
          q.kind === 'likert'
            ? {
                ...q,
                prompt: FLC_REVISED_PROMPTS[q.id] ?? q.prompt,
                minLabel: '1 完全不符合（完全没有这种担忧）',
                maxLabel: '7 完全符合（这种担忧非常强烈）',
                scaleLabels: FLC_FIT_7_LABELS,
              }
            : q,
        ),
      };
    }
    if (block.id === 'post-reliance-v2') {
      return {
        ...block,
        questions: block.questions.map((q) =>
          q.kind === 'likert' ? { ...q, scaleLabels: AGREEMENT_7_LABELS } : q,
        ),
      };
    }
    if (block.id === 'post-checks-v2') {
      return {
        ...block,
        questions: block.questions.map((q) =>
          q.id === 'POST_EDIT_RULE_V2' && q.kind === 'single_choice'
            ? {
                ...q,
                options: q.options.map((opt) =>
                  opt.value === 'free_choice'
                    ? { ...opt, label: '不必一致，可以自由选择任意一台机器' }
                    : opt,
                ),
              }
            : q,
        ),
      };
    }
    if (block.id === 'post-experience-v2') {
      return {
        ...block,
        questions: block.questions.map((q) =>
          q.id === 'POST_TASK_FAM_V2' && q.kind === 'likert'
            ? { ...q, scaleLabels: FAMILIARITY_7_LABELS }
            : q,
        ),
      };
    }
    if (block.id === 'mid-regret') return {
      ...block,
      intro: '请设想另一次任务中，你已经独立选好一台机器，之后看到 AI 建议选另一台。两种情况的计分规则相同。请估计自己会有多后悔。',
    };
    if (block.id === 'mid-performance-beliefs') {
      const updated = block.questions.flatMap((q) => {
        if (q.id === SELF_ACCURACY_COMPARISON) {
          return [
            {
              ...q,
              prompt:
                '本任务给出的人类参考命中率为 46%。假设没有 AI 建议，你预计自己的命中率与它相比如何？',
            },
          ];
        }
        if (q.id === 'POST_SELF_LOWER_PP') {
          return [
            q,
            {
              id: 'POST_SELF_ACC_FALLBACK',
              kind: 'slider' as const,
              required: true,
              prompt: '如果不参考这个数字，你预计自己不参考 AI 时的预测命中率约为多少？',
              min: 0,
              max: 100,
              step: 1,
              minLabel: '0%',
              maxLabel: '100%',
              valueSuffix: '%',
              visibleWhen: { itemId: SELF_ACCURACY_COMPARISON, value: 'not_credible' },
            },
          ];
        }
        return [q];
      });
      return {
        ...block,
        intro:
          '请设想继续预测。对自己的估计请假设没有 AI 建议，对助手的估计请参考刚才使用的最后一个版本。',
        questions: updated,
      };
    }
    if (block.id !== 'pre-comprehension') return block;
    return {
      ...block,
      questions: block.questions.map((q) => {
        if (q.id === 'COMP_FINAL_MACHINE' && q.kind === 'single_choice') {
          return {
            ...q,
            prompt: '看完 AI 建议，你先选了 A，随后改选并拉动 C 开奖。哪台算你的最终预测？',
            incorrectFeedback: '拉动哪台机器开奖，哪台就算你的最终预测。',
            options: q.options.map((opt) =>
              opt.value === 'machine_a' ? { ...opt, label: '机器 A，因为之前选过它' } : opt,
            ),
          };
        }
        if (q.id === 'COMP_FINAL_CHOICE' && q.kind === 'single_choice') {
          return {
            ...q,
            prompt: '查看 AI 建议后，最终预测是否必须跟随建议？',
            incorrectFeedback: 'AI 建议仅供参考，您可以自由选择任意一台机器作为最终预测。',
            options: q.options.map((opt) =>
              opt.value === 'free_choice'
                ? { ...opt, label: '不必跟随，可以自由选择任意一台机器' }
                : opt,
            ),
          };
        }
        return q;
      }),
    };
  }),
});

// Both orders share the same post-task items. The rule example follows the actual order.
export const SELF_FIRST_QUESTIONNAIRE = defineQuestionnaireInstrument({
  ...AI_FIRST_QUESTIONNAIRE,
  version: 'mechanism-questionnaire-self-first-2026-12-14',
  blocks: AI_FIRST_QUESTIONNAIRE.blocks.map((block) => {
    if (block.id === 'pre-comprehension') {
      return {
        ...block,
        questions: block.questions.map((question) => {
          if (question.id === 'COMP_FINAL_MACHINE' && question.kind === 'single_choice') {
            return {
              ...question,
              prompt: '你先选了 A，看完 AI 建议后改选并拉动 C 开奖。哪台算你的最终预测？',
              options: question.options.map((opt) =>
                opt.value === 'machine_a' ? { ...opt, label: '机器 A，因为它是初选' } : opt,
              ),
            };
          }
          if (question.id === 'COMP_FINAL_CHOICE' && question.kind === 'single_choice') {
            return {
              ...question,
              prompt: '查看建议后，最终预测是否必须跟随建议？',
              incorrectFeedback: '您可以保留原判断，也可以改变最终预测。',
              options: question.options.map((opt) =>
                opt.value === 'free_choice'
                  ? { ...opt, label: '可以保留或改变自己的预测' }
                  : opt,
              ),
            };
          }
          return question;
        }),
      };
    }
    if (block.id === 'post-checks-v2') {
      return {
        ...block,
        questions: block.questions.map((question) =>
          question.id === 'POST_EDIT_RULE_V2' && question.kind === 'single_choice'
            ? {
                ...question,
                options: question.options.map((opt) =>
                  opt.value === 'free_choice'
                    ? { ...opt, label: '可以保留或改变自己的预测' }
                    : opt,
                ),
              }
            : question,
        ),
      };
    }
    return block;
  }),
});
export const QUESTIONNAIRE_INSTRUMENTS = [
  SELF_FIRST_QUESTIONNAIRE,
  AI_FIRST_QUESTIONNAIRE,
  LEGACY_010_QUESTIONNAIRE_INSTRUMENT,
  LEGACY_QUESTIONNAIRE_INSTRUMENT,
  MECHANISM_QUESTIONNAIRE_INSTRUMENT,
  POST_TASK_QUESTIONNAIRE_V3,
  POST_TASK_QUESTIONNAIRE_V4,
  POST_TASK_QUESTIONNAIRE_V5,
  POST_TASK_QUESTIONNAIRE_V6,
  POST_TASK_QUESTIONNAIRE_V7,
  QUESTIONNAIRE_INSTRUMENT,
];

/** Resolve frozen session material; never silently substitute new questions. */
export function getQuestionnaireInstrument(version: string): QuestionnaireInstrument {
  const instrument = QUESTIONNAIRE_INSTRUMENTS.find((i) => i.version === version);
  if (!instrument) throw new Error('问卷版本未发布：' + version);
  return instrument;
}
