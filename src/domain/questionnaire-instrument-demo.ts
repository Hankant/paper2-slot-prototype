import { LEGACY_QUESTIONNAIRE_INSTRUMENT } from './questionnaire-instrument-legacy.js';
import { LEGACY_010_QUESTIONNAIRE_INSTRUMENT } from './questionnaire-instrument-legacy-010.js';
import { MECHANISM_QUESTIONNAIRE_INSTRUMENT } from './questionnaire-instrument-mechanism.js';
import { defineQuestionnaireInstrument } from './questionnaire.js';
import type { QuestionnaireInstrument } from './questionnaire.js';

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
export const QUESTIONNAIRE_INSTRUMENT = defineQuestionnaireInstrument({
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
export const QUESTIONNAIRE_INSTRUMENTS = [
  LEGACY_010_QUESTIONNAIRE_INSTRUMENT,
  LEGACY_QUESTIONNAIRE_INSTRUMENT,
  MECHANISM_QUESTIONNAIRE_INSTRUMENT,
  POST_TASK_QUESTIONNAIRE_V3,
  POST_TASK_QUESTIONNAIRE_V4,
  POST_TASK_QUESTIONNAIRE_V5,
  QUESTIONNAIRE_INSTRUMENT,
];

/** Resolve frozen session material; never silently substitute new questions. */
export function getQuestionnaireInstrument(version: string): QuestionnaireInstrument {
  const instrument = QUESTIONNAIRE_INSTRUMENTS.find((i) => i.version === version);
  if (!instrument) throw new Error('问卷版本未发布：' + version);
  return instrument;
}
