import { expect, it } from 'vitest';
import {
  AI_FIRST_QUESTIONNAIRE,
  SELF_FIRST_QUESTIONNAIRE,
  QUESTIONNAIRE_INSTRUMENT as instrument,
  POST_TASK_QUESTIONNAIRE_V5,
  POST_TASK_QUESTIONNAIRE_V6,
  getQuestionnaireInstrument,
} from '../../src/domain/questionnaire-instrument-demo.js';
import {
  answerError,
  validateQuestionnaireSubmission,
} from '../../src/domain/questionnaire-validation.js';
import type { QuestionnaireBlockPayload } from '../../src/domain/questionnaire.js';
import {
  AI_VERSIONS,
  AI_VERSION_ORDER_COUNT,
  aiVersionForRound,
  aiVersionHitCount,
  aiVersionSchedule,
} from '../../src/domain/ai-versions.js';
import {
  createMechanismExperimentPlan,
  randomizeMechanismOrder,
} from '../../src/domain/experiment-plan.js';

it('allocates each four-round AI version and reaches its exact rate across every 25 scripts', () => {
  const orders = new Set<string>();
  for (let slot = 0; slot < 6; slot++) {
    const assignment = Array.from({ length: 12 }, (_, round) => aiVersionForRound(round, slot));
    for (const version of AI_VERSIONS)
      expect(assignment.filter((assigned) => assigned === version)).toHaveLength(4);
    orders.add(assignment.map(({ id }) => id).join(','));
  }
  expect(orders.size).toBe(6);
  for (const start of [0, 25, 50])
    for (const version of AI_VERSIONS) {
      const hits = Array.from({ length: 25 }, (_, index) =>
        aiVersionHitCount(version, start + index),
      );
      expect(hits.reduce((total, hit) => total + hit, 0)).toBe(version.percent);
    }
});

it('derives all six ordered pairs and assigns the original accuracy scripts per version', () => {
  const orders = new Set<string>();
  for (let pair = 0; pair < AI_VERSION_ORDER_COUNT; pair += 1) {
    const schedule = aiVersionSchedule(`seed:${pair},8,14`, true);
    expect(schedule).toHaveLength(2);
    expect(schedule[0]?.version.id).not.toBe(schedule[1]?.version.id);
    expect(
      schedule.map(
        ({ version, hitCount }) =>
          hitCount === aiVersionHitCount(version, version === schedule[0]?.version ? 8 : 14),
      ),
    ).toEqual([true, true]);
    orders.add(schedule.map(({ version }) => version.id).join(','));
  }
  expect(orders.size).toBe(6);
});

it('accepts numeric post-task answers and preserves historical missing options', () => {
  const flc = instrument.blocks.find((b) => b.id === 'mid-flc')!;
  expect(flc.questions).toHaveLength(7);
  for (const q of flc.questions) {
    expect(answerError(q, 4)).toBeNull();
    expect(answerError(q, 'not_applicable')).not.toBeNull();
    expect(answerError(q, 'unable_to_estimate')).not.toBeNull();
    expect(answerError(q, null)).not.toBeNull();
    expect(answerError(q, 0)).not.toBeNull();
    expect(answerError(q, 8)).not.toBeNull();
  }
  const acc = instrument.blocks.find((b) => b.id === 'mid-performance-beliefs')!;
  const aiEstimate = acc.questions.find((q) => q.id === 'MID_ACC_AI')!;
  expect(answerError(aiEstimate, 61)).toBeNull();
  expect(answerError(aiEstimate, 'unable_to_estimate')).not.toBeNull();
  expect(answerError(acc.questions[0]!, 'unable_to_estimate')).not.toBeNull();
  const historical = getQuestionnaireInstrument(POST_TASK_QUESTIONNAIRE_V5.version);
  expect(
    answerError(historical.blocks.find((b) => b.id === 'mid-flc')!.questions[0]!, 'not_applicable'),
  ).toBeNull();
  expect(
    answerError(
      historical.blocks.find((b) => b.id === 'mid-performance-beliefs')!.questions[1]!,
      'unable_to_estimate',
    ),
  ).toBeNull();
  expect(getQuestionnaireInstrument('demo-questionnaire-0.1.2').blocks).toHaveLength(6);
  expect(() => getQuestionnaireInstrument('unpublished')).toThrow();
});

it('requires a bounded difference only for higher and lower comparisons', () => {
  const block = instrument.blocks.find((b) => b.id === 'mid-performance-beliefs')!;
  const itemIds = block.questions.map((q) => q.id);
  expect(itemIds).not.toContain('MID_ACC_SELF');
  const previous = getQuestionnaireInstrument(POST_TASK_QUESTIONNAIRE_V6.version);
  expect(previous.blocks.find((b) => b.id === block.id)!.questions.map((q) => q.id)).toEqual([
    'MID_ACC_SELF',
    'MID_ACC_AI',
  ]);
  const submit = (direction: string, higher: number | null, lower: number | null) => {
    const values = [direction, higher, lower, 60];
    const payload: QuestionnaireBlockPayload = {
      block_id: block.id,
      instrument_version: instrument.version,
      wording_profile: instrument.wordingProfile,
      position: block.position,
      item_order: itemIds,
      responses: itemIds.map((item_id, index) => {
        const value = values[index] ?? null;
        return { item_id, value, skipped: value === null, response_ms: 0 };
      }),
    };
    validateQuestionnaireSubmission(instrument, payload);
  };
  expect(() => submit('higher', 54, null)).not.toThrow();
  expect(() => submit('lower', null, 46)).not.toThrow();
  expect(() => submit('about_same', null, null)).not.toThrow();
  expect(() => submit('not_credible', null, null)).not.toThrow();
  expect(() => submit('higher', null, null)).toThrow();
  expect(() => submit('higher', 55, null)).toThrow();
  expect(() => submit('lower', null, 47)).toThrow();
  expect(() => submit('lower', 8, 5)).toThrow();
  expect(() => submit('not_credible', 3, null)).toThrow();
});

it('freezes both mechanism block orders without changing the original plan or total formal rounds', () => {
  const plan = createMechanismExperimentPlan(3, 9);
  const post = (p: typeof plan) => p.modules.at(-1);
  expect(post(randomizeMechanismOrder(plan, () => 0))).toMatchObject({
    position: 'post',
    block_ids: [
      'mid-performance-beliefs',
      'mid-flc',
      'mid-regret',
      'post-reliance-v2',
      'post-checks-v2',
      'post-experience-v2',
    ],
  });
  expect(post(randomizeMechanismOrder(plan, () => 1))).toEqual(post(plan));
  expect(plan.modules.map((m) => (m.kind === 'trials' ? m.block.block_kind : m.position))).toEqual([
    'pre',
    'test',
    'pre',
    'formal',
    'post',
  ]);
  expect(
    plan.modules.flatMap((m) =>
      m.kind === 'trials' && m.block.block_kind === 'formal' ? [m.block.total_trials] : [],
    ),
  ).toEqual([9]);
});

it('adds a 0-100 fallback self-accuracy slider for not_credible and removes self-first wording in AI-first', () => {
  const beliefs = AI_FIRST_QUESTIONNAIRE.blocks.find((b) => b.id === 'mid-performance-beliefs')!;
  const itemIds = beliefs.questions.map((q) => q.id);
  expect(itemIds).toEqual([
    'POST_SELF_VS_HUMAN_REFERENCE',
    'POST_SELF_HIGHER_PP',
    'POST_SELF_LOWER_PP',
    'POST_SELF_ACC_FALLBACK',
    'MID_ACC_AI',
  ]);
  const submit = (
    direction: string,
    higher: number | null,
    lower: number | null,
    fallback: number | null,
  ) => {
    const values = [direction, higher, lower, fallback, 55];
    const payload: QuestionnaireBlockPayload = {
      block_id: beliefs.id,
      instrument_version: AI_FIRST_QUESTIONNAIRE.version,
      wording_profile: AI_FIRST_QUESTIONNAIRE.wordingProfile,
      position: beliefs.position,
      item_order: itemIds,
      responses: itemIds.map((item_id, index) => {
        const value = values[index] ?? null;
        return { item_id, value, skipped: value === null, response_ms: 0 };
      }),
    };
    validateQuestionnaireSubmission(AI_FIRST_QUESTIONNAIRE, payload);
  };
  expect(() => submit('not_credible', null, null, 42)).not.toThrow();
  expect(() => submit('not_credible', null, null, 0)).not.toThrow();
  expect(() => submit('not_credible', null, null, 100)).not.toThrow();
  expect(() => submit('not_credible', null, null, null)).toThrow();
  expect(() => submit('not_credible', null, null, 101)).toThrow();
  expect(() => submit('about_same', null, null, null)).not.toThrow();
  expect(() => submit('about_same', null, null, 42)).toThrow();
  expect(() => submit('higher', 10, null, null)).not.toThrow();
  expect(() => submit('higher', 10, null, 42)).toThrow();

  // AI-first removes residual self-first wording while SELF_FIRST keeps it intact.
  const aiComp = AI_FIRST_QUESTIONNAIRE.blocks.find((b) => b.id === 'pre-comprehension')!;
  const aiCompJson = JSON.stringify(aiComp.questions);
  expect(aiCompJson).toContain('机器 A，因为之前选过它');
  expect(aiCompJson).toContain('不必跟随，可以自由选择任意一台机器');
  expect(aiCompJson).not.toContain('因为它是初选');
  const aiChecks = AI_FIRST_QUESTIONNAIRE.blocks.find((b) => b.id === 'post-checks-v2')!;
  expect(JSON.stringify(aiChecks.questions)).toContain('不必一致，可以自由选择任意一台机器');

  const selfComp = SELF_FIRST_QUESTIONNAIRE.blocks.find((b) => b.id === 'pre-comprehension')!;
  expect(JSON.stringify(selfComp.questions)).toContain('机器 A，因为它是初选');
  const selfChecks = SELF_FIRST_QUESTIONNAIRE.blocks.find((b) => b.id === 'post-checks-v2')!;
  expect(JSON.stringify(selfChecks.questions)).toContain('可以保留或改变自己的预测');
});
