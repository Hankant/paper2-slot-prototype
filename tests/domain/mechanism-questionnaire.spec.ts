import { expect, it } from 'vitest';
import {
  QUESTIONNAIRE_INSTRUMENT as instrument,
  POST_TASK_QUESTIONNAIRE_V5,
  getQuestionnaireInstrument,
} from '../../src/domain/questionnaire-instrument-demo.js';
import { answerError } from '../../src/domain/questionnaire-validation.js';
import {
  AI_VERSIONS, AI_VERSION_ORDER_COUNT, aiVersionForRound, aiVersionHitCount, aiVersionSchedule,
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
      const hits = Array.from({ length: 25 }, (_, index) => aiVersionHitCount(version, start + index));
      expect(hits.reduce((total, hit) => total + hit, 0)).toBe(version.percent);
    }
});

it('derives all six ordered pairs and assigns the original accuracy scripts per version', () => {
  const orders = new Set<string>();
  for (let pair = 0; pair < AI_VERSION_ORDER_COUNT; pair += 1) {
    const schedule = aiVersionSchedule(`seed:${pair},8,14`, true);
    expect(schedule).toHaveLength(2);
    expect(schedule[0]?.version.id).not.toBe(schedule[1]?.version.id);
    expect(schedule.map(({ version, hitCount }) => hitCount ===
      aiVersionHitCount(version, version === schedule[0]?.version ? 8 : 14))).toEqual([true, true]);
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
  expect(answerError(acc.questions[1]!, 61)).toBeNull();
  expect(answerError(acc.questions[1]!, 'unable_to_estimate')).not.toBeNull();
  expect(answerError(acc.questions[0]!, 'unable_to_estimate')).not.toBeNull();
  const historical = getQuestionnaireInstrument(POST_TASK_QUESTIONNAIRE_V5.version);
  expect(answerError(historical.blocks.find((b) => b.id === 'mid-flc')!.questions[0]!, 'not_applicable')).toBeNull();
  expect(answerError(historical.blocks.find((b) => b.id === 'mid-performance-beliefs')!.questions[1]!, 'unable_to_estimate')).toBeNull();
  expect(getQuestionnaireInstrument('demo-questionnaire-0.1.2').blocks).toHaveLength(6);
  expect(() => getQuestionnaireInstrument('unpublished')).toThrow();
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
