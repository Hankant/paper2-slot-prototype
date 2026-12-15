import type { EventPayloadMap } from '@contracts';

export type QuestionnairePosition = 'pre' | 'mid' | 'post';
export type QuestionnaireResponseValue = string | number | string[] | null;

export interface QuestionnaireOption {
  readonly value: string;
  readonly label: string;
}

interface QuestionBase {
  readonly id: string;
  readonly prompt: string;
  readonly help?: string;
  readonly required: boolean;
  readonly visibleWhen?: { readonly itemId: string; readonly value: string };
}

export interface ChoiceQuestion extends QuestionBase {
  readonly kind: 'single_choice';
  readonly options: ReadonlyArray<QuestionnaireOption>;
  readonly correctAnswer?: string;
  readonly incorrectFeedback?: string;
}

export interface ScaleQuestion extends QuestionBase {
  readonly kind: 'slider' | 'likert';
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly minLabel: string;
  readonly maxLabel: string;
  /** Optional per-point text labels aligned to each Likert integer value. */
  readonly scaleLabels?: ReadonlyArray<string>;
  readonly valueSuffix?: string;
  /** Explicit nonnumeric responses, saved as strings rather than zero/midpoint. */
  readonly specialOptions?: ReadonlyArray<QuestionnaireOption>;
}

export interface TextQuestion extends QuestionBase {
  readonly kind: 'text';
  readonly multiline?: boolean;
  readonly maxLength: number;
  readonly placeholder?: string;
}

export type QuestionnaireQuestion = ChoiceQuestion | ScaleQuestion | TextQuestion;

export interface QuestionnaireBlock {
  readonly id: string;
  readonly position: QuestionnairePosition;
  readonly title: string;
  readonly eyebrow: string;
  readonly intro?: string;
  readonly submitLabel: string;
  readonly randomizeQuestions?: boolean;
  readonly questions: ReadonlyArray<QuestionnaireQuestion>;
}

export interface QuestionnaireInstrument {
  readonly version: string;
  readonly wordingProfile: 'SELF_AI' | 'HUMAN_AI';
  readonly title: string;
  readonly blocks: ReadonlyArray<QuestionnaireBlock>;
}

export type QuestionnaireBlockPayload = EventPayloadMap['questionnaire_block_submitted'];

export function isQuestionVisible(
  question: QuestionnaireQuestion,
  answer: (itemId: string) => QuestionnaireResponseValue | undefined,
): boolean {
  const condition = question.visibleWhen;
  return !condition || answer(condition.itemId) === condition.value;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`问卷配置错误：${message}`);
}

/** Runtime-check the editable instrument once when the module loads. */
export function defineQuestionnaireInstrument(
  instrument: QuestionnaireInstrument,
): QuestionnaireInstrument {
  assert(instrument.version.trim().length > 0, '缺少 instrument version');
  assert(instrument.blocks.length > 0, '至少需要一个问卷区块');
  const blockIds = new Set<string>();
  const itemIds = new Set<string>();
  for (const block of instrument.blocks) {
    assert(!blockIds.has(block.id), `重复 block id: ${block.id}`);
    blockIds.add(block.id);
    assert(block.questions.length > 0, `${block.id} 没有题目`);
    for (const [index, question] of block.questions.entries()) {
      assert(!itemIds.has(question.id), `重复 item id: ${question.id}`);
      itemIds.add(question.id);
      assert(question.prompt.trim().length > 0, `${question.id} 缺少题干`);
      if (question.visibleWhen) {
        const condition = question.visibleWhen;
        const parent = block.questions.slice(0, index).find((q) => q.id === condition.itemId);
        assert(
          question.kind === 'slider' &&
            !block.randomizeQuestions &&
            parent?.kind === 'single_choice' &&
            !parent.visibleWhen &&
            parent.options.some((option) => option.value === condition.value),
          `${question.id} 的追问条件无效`,
        );
      }
      if (question.kind === 'single_choice') {
        assert(question.options.length >= 2, `${question.id} 至少需要两个选项`);
        const values = new Set(question.options.map((option) => option.value));
        assert(values.size === question.options.length, `${question.id} 存在重复选项值`);
        if (question.correctAnswer !== undefined)
          assert(values.has(question.correctAnswer), `${question.id} 的正确答案不在选项中`);
      } else if (question.kind === 'slider' || question.kind === 'likert') {
        assert(question.max > question.min, `${question.id} 的量尺上限必须大于下限`);
        assert(question.step > 0, `${question.id} 的步长必须大于 0`);
        if (question.scaleLabels) {
          const count = Math.round((question.max - question.min) / question.step) + 1;
          assert(
            question.scaleLabels.length === count,
            `${question.id} 刻度标签数量(${question.scaleLabels.length})与刻度数(${count})不一致`,
          );
        }
        const values = question.specialOptions?.map((o) => o.value) ?? [];
        assert(
          new Set(values).size === values.length && values.every((v) => v.trim().length > 0),
          `${question.id} 特殊选项无效`,
        );
      } else if (question.kind === 'text') {
        assert(question.maxLength > 0, `${question.id} 的最大长度必须大于 0`);
      }
    }
  }
  return instrument;
}

export function blocksAt(
  instrument: QuestionnaireInstrument,
  position: QuestionnairePosition,
): ReadonlyArray<QuestionnaireBlock> {
  return instrument.blocks.filter((block) => block.position === position);
}
