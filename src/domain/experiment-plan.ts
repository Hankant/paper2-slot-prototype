import {
  AI_FIRST_PLAN,
  INLINE_AI_PLAN,
  SELF_FIRST_PLAN,
  DIRECT_GUIDE_PLAN_VERSION,
  PAIRED_AI_VERSIONS_PLAN,
  THREE_AI_VERSIONS_PLAN,
  experimentPlanSchema,
  type ExperimentPlan,
  type FlowModule,
} from '../contracts/experiment-plan.js';
import { AI_VERSION_FORMAL_ROUNDS, PAIRED_AI_FORMAL_ROUNDS } from './ai-versions.js';
import {
  AI_FIRST_QUESTIONNAIRE,
  SELF_FIRST_QUESTIONNAIRE,
  QUESTIONNAIRE_INSTRUMENT,
  LEGACY_QUESTIONNAIRE_INSTRUMENT,
  POST_TASK_QUESTIONNAIRE_V3,
  POST_TASK_QUESTIONNAIRE_V4,
  POST_TASK_QUESTIONNAIRE_V5,
  POST_TASK_QUESTIONNAIRE_V6,
  POST_TASK_QUESTIONNAIRE_V7,
} from './questionnaire-instrument-demo.js';
import { MECHANISM_QUESTIONNAIRE_INSTRUMENT } from './questionnaire-instrument-mechanism.js';

/** Engineering defaults, not a finalized research protocol. Edit counts/order here.
 * Server freezes this public plan in each new session; existing sessions keep their plan.
 * Consent/instructions remain the mandatory entry gate; completion is automatic at the end.
 */
export function createExperimentPlan(practiceRounds = 3, formalRounds = 8): ExperimentPlan {
  const questionnaire = (position: 'pre' | 'post'): FlowModule => ({
    kind: 'questionnaire',
    module_id: `${position}-questionnaire`,
    position,
    instrument_version: LEGACY_QUESTIONNAIRE_INSTRUMENT.version,
    block_ids: LEGACY_QUESTIONNAIRE_INSTRUMENT.blocks
      .filter((b) => b.position === position)
      .map((b) => b.id),
  });
  const practice: FlowModule = {
    kind: 'trials',
    block: {
      block_id: 'practice',
      block_kind: 'test',
      block_index: 0,
      total_trials: practiceRounds,
      display_label: '试玩',
      intro_notice: `共 ${practiceRounds} 轮，熟悉独立预测、来源选择与开奖。试玩不显示积分，不计入正式成绩或奖励。`,
      outro_notice: '试玩结束',
      scores_excluded_from_formal: true,
    },
  };
  const formal: FlowModule = {
    kind: 'trials',
    block: {
      block_id: 'formal',
      block_kind: 'formal',
      block_index: 1,
      total_trials: formalRounds,
      display_label: '正式实验',
      intro_notice: `共 ${formalRounds} 轮。每轮最终预测正确即可获得积分，正式积分用于奖励计算。`,
      outro_notice: '正式实验结束',
      scores_excluded_from_formal: false,
    },
  };
  // Move questionnaire('pre') before practice here when needed. Individual
  // questionnaire blocks may also be split into separate modules using block_ids.
  return experimentPlanSchema.parse({
    version: 'flow-2026-09-23-v1',
    modules: [practice, questionnaire('pre'), formal, questionnaire('post')],
  });
}

/** Keep createExperimentPlan as the legacy factory for frozen plans and replay tests. */
export function createMechanismExperimentPlan(
  practiceRounds = 5,
  formalRounds = PAIRED_AI_FORMAL_ROUNDS,
): ExperimentPlan {
  return buildMechanismExperimentPlan(practiceRounds, formalRounds, false);
}

/** Reconstruct the previous split flow for compatibility checks. */
export function createHistoricalSplitPlan(
  practiceRounds: number,
  formalRounds: number,
): ExperimentPlan {
  return buildMechanismExperimentPlan(practiceRounds, formalRounds, true);
}

function buildMechanismExperimentPlan(
  practiceRounds: number,
  formalRounds: number,
  historicalMid: boolean,
): ExperimentPlan {
  if (historicalMid && formalRounds < 2)
    throw new Error('中段问卷流程至少需要2轮正式任务，分别安排在问卷前后');
  const legacy = createExperimentPlan(practiceRounds, formalRounds);
  const practice = legacy.modules.find((m) => m.kind === 'trials' && m.block.block_kind === 'test');
  const formal = legacy.modules.find((m) => m.kind === 'trials' && m.block.block_kind === 'formal');
  if (practice?.kind !== 'trials' || formal?.kind !== 'trials') throw new Error('缺少试次模块');
  const questionnaire = (
    id: string,
    position: 'pre' | 'mid' | 'post',
    ids: string[],
  ): FlowModule => ({
    kind: 'questionnaire',
    module_id: id,
    position,
    instrument_version: historicalMid
      ? MECHANISM_QUESTIONNAIRE_INSTRUMENT.version
      : QUESTIONNAIRE_INSTRUMENT.version,
    block_ids: ids,
  });
  const first = Math.floor(formalRounds / 2);
  const segment = (id: string, index: number, count: number, label: string): FlowModule => ({
    kind: 'trials',
    block: {
      ...formal.block,
      block_id: id,
      block_index: index,
      total_trials: count,
      display_label: label,
      intro_notice: `本段共 ${count} 轮。每轮最终预测正确即可获得积分，两段正式任务积分累计计算。`,
      outro_notice: `${label}结束`,
    },
  });
  const mechanismBlocks = ['mid-performance-beliefs', 'mid-regret', 'mid-flc'];
  return experimentPlanSchema.parse({
    version: historicalMid
      ? 'flow-mechanism-continuous-2026-11-19-v3'
      : formalRounds === AI_VERSION_FORMAL_ROUNDS
        ? THREE_AI_VERSIONS_PLAN
        : formalRounds === PAIRED_AI_FORMAL_ROUNDS
          ? PAIRED_AI_VERSIONS_PLAN
          : DIRECT_GUIDE_PLAN_VERSION,
    modules: [
      questionnaire('personality-questionnaire', 'pre', ['pre-mps']),
      {
        kind: 'trials',
        block: {
          ...practice.block,
          continuous_practice: true,
          display_label: historicalMid ? '连续试玩' : '操作引导',
          intro_notice: historicalMid
            ? `三台机器共用 ${practiceRounds} 次试玩机会。未下注时可自由试拉，结果不计入筹码。准备好后即可开始下注。`
            : '了解机柜和下注操作后，到正式机柜自由试拉。',
        },
      },
      questionnaire(
        'pre-questionnaire',
        'pre',
        historicalMid ? ['pre-prior-beliefs', 'pre-comprehension'] : ['pre-comprehension'],
      ),
      ...(historicalMid
        ? [
            segment('formal', 1, first, '正式实验 · 第一段'),
            questionnaire('mid-questionnaire', 'mid', mechanismBlocks),
            segment('formal-followup', 2, formalRounds - first, '正式实验 · 第二段'),
          ]
        : [formal]),
      questionnaire('post-questionnaire', 'post', [
        ...(historicalMid ? [] : mechanismBlocks),
        'post-reliance-v2',
        'post-checks-v2',
        'post-experience-v2',
      ]),
    ],
  });
}

/** Participant-specific order is frozen in the session plan and survives restart. */
export function randomizeMechanismOrder(
  plan: ExperimentPlan,
  random: () => number,
): ExperimentPlan {
  const result = structuredClone(plan);
  for (const m of result.modules) {
    if (
      m.kind !== 'questionnaire' ||
      (m.instrument_version !== QUESTIONNAIRE_INSTRUMENT.version &&
        m.instrument_version !== AI_FIRST_QUESTIONNAIRE.version &&
        m.instrument_version !== SELF_FIRST_QUESTIONNAIRE.version &&
        m.instrument_version !== POST_TASK_QUESTIONNAIRE_V3.version &&
        m.instrument_version !== POST_TASK_QUESTIONNAIRE_V4.version &&
        m.instrument_version !== POST_TASK_QUESTIONNAIRE_V5.version &&
        m.instrument_version !== POST_TASK_QUESTIONNAIRE_V6.version &&
        m.instrument_version !== POST_TASK_QUESTIONNAIRE_V7.version &&
        m.instrument_version !== MECHANISM_QUESTIONNAIRE_INSTRUMENT.version)
    )
      continue;
    const b = m.block_ids.indexOf('mid-regret');
    const c = m.block_ids.indexOf('mid-flc');
    const bId = m.block_ids[b];
    const cId = m.block_ids[c];
    if (bId && cId && random() < 0.5) [m.block_ids[b], m.block_ids[c]] = [cId, bId];
  }
  return result;
}

function createOrderPlan(version: typeof AI_FIRST_PLAN | typeof SELF_FIRST_PLAN | typeof INLINE_AI_PLAN): ExperimentPlan {
  const plan = createMechanismExperimentPlan();
  plan.version = version;
  const form = version === SELF_FIRST_PLAN ? SELF_FIRST_QUESTIONNAIRE : AI_FIRST_QUESTIONNAIRE;
  for (const m of plan.modules) {
    if (m.kind === 'questionnaire') m.instrument_version = form.version;
  }
  return experimentPlanSchema.parse(plan);
}

export const createAiFirstPlan = () => createOrderPlan(AI_FIRST_PLAN);
export const createInlineAiPlan = () => createOrderPlan(INLINE_AI_PLAN);
export const createSelfFirstPlan = () => createOrderPlan(SELF_FIRST_PLAN);

export const EXPERIMENT_PLAN = createMechanismExperimentPlan();
