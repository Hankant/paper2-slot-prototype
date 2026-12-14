import { z } from 'zod';
import { AI_VERSION_FORMAL_ROUNDS, PAIRED_AI_FORMAL_ROUNDS } from '../domain/ai-versions.js';

export const BETTING_PLAN_VERSION = 'flow-mechanism-betting-v5';
export const REQUIRED_ADVICE_PLAN_VERSION = 'flow-mechanism-betting-v6';
export const FREE_PULL_PLAN_VERSION = 'flow-mechanism-free-pull-v7';
export const DIRECT_GUIDE_PLAN_VERSION = 'flow-mechanism-direct-guide-v8';
export const THREE_AI_VERSIONS_PLAN = 'flow-mechanism-three-ai-versions-v9';
export const PAIRED_AI_VERSIONS_PLAN = 'flow-mechanism-paired-ai-versions-v10';

export const AI_FIRST_PLAN = 'flow-mechanism-paired-ai-first-v11';
export const SELF_FIRST_PLAN = 'flow-mechanism-paired-self-first-v12';
export const INLINE_AI_PLAN = 'flow-mechanism-paired-inline-ai-v13';

export function isAiFirstOrder(version?: string): boolean {
  return version === AI_FIRST_PLAN || version === INLINE_AI_PLAN;
}

/** Same eight-round material and score display, differing in advice timing. */
export function isOrderComparisonPlan(version?: string): boolean {
  return version === SELF_FIRST_PLAN || isAiFirstOrder(version);
}

export function isPairedPlan(version?: string): boolean {
  return version === PAIRED_AI_VERSIONS_PLAN || isOrderComparisonPlan(version);
}

export function hasScheduledAiVersions(version?: string): boolean {
  return version === THREE_AI_VERSIONS_PLAN || isPairedPlan(version);
}

export function usesDirectGuide(version?: string): boolean {
  return version === DIRECT_GUIDE_PLAN_VERSION || hasScheduledAiVersions(version);
}

export function hasFreePulls(version?: string): boolean {
  return version === FREE_PULL_PLAN_VERSION || usesDirectGuide(version);
}

export function requiresAdvice(version?: string): boolean {
  return version === REQUIRED_ADVICE_PLAN_VERSION || hasFreePulls(version);
}

export function isBettingPlan(version?: string): boolean {
  return version === BETTING_PLAN_VERSION || requiresAdvice(version);
}

export const blockSpecSchema = z
  .object({
    block_id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
    block_kind: z.enum(['test', 'formal']),
    block_index: z.number().int().nonnegative(),
    total_trials: z.number().int().min(1).max(500),
    display_label: z.string().min(1),
    intro_notice: z.string().min(1),
    outro_notice: z.string().min(1),
    scores_excluded_from_formal: z.boolean(),
    continuous_practice: z.boolean().optional(),
  })
  .strict();

export const experimentPlanSchema = z
  .object({
    version: z.string().min(1),
    modules: z
      .array(
        z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('trials'), block: blockSpecSchema }).strict(),
          z
            .object({
              kind: z.literal('questionnaire'),
              module_id: z.string().min(1),
              position: z.enum(['pre', 'mid', 'post']),
              instrument_version: z.string().min(1),
              block_ids: z.array(z.string().min(1)).min(1),
            })
            .strict(),
        ]),
      )
      .min(1),
  })
  .strict()
  .superRefine((plan, ctx) => {
    const blocks = plan.modules.flatMap((m) => (m.kind === 'trials' ? [m.block] : []));
    const ids = plan.modules.map((m) => (m.kind === 'trials' ? m.block.block_id : m.module_id));
    const questions = plan.modules.flatMap((m) => (m.kind === 'questionnaire' ? m.block_ids : []));
    if (
      !blocks.length ||
      new Set(ids).size !== ids.length ||
      new Set(questions).size !== questions.length ||
      blocks.some((b, i) => b.block_index !== i)
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: '流程需要试次模块、唯一模块/问卷 ID，以及连续的试次模块索引',
      });
    if (hasScheduledAiVersions(plan.version)) {
      const formal = blocks.filter((block) => block.block_kind === 'formal');
      const rounds = isPairedPlan(plan.version)
        ? PAIRED_AI_FORMAL_ROUNDS
        : AI_VERSION_FORMAL_ROUNDS;
      if (formal.length !== 1 || formal[0]?.total_trials !== rounds) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `AI 版本流程需要一个包含 ${rounds} 轮的正式任务区块`,
        });
      }
    }
  });

export type ExperimentPlan = z.infer<typeof experimentPlanSchema>;
export type FlowModule = ExperimentPlan['modules'][number];

export function trialIds(block: { block_id: string; total_trials: number }): string[] {
  return Array.from({ length: block.total_trials }, (_, i) => `${block.block_id}-trial-${i}`);
}
