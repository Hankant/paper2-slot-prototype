import {
  isAiFirstOrder,
  INLINE_AI_PLAN,
  type ExperimentPlan,
} from '../contracts/experiment-plan.js';
import {
  AI_VERSION_ROUNDS,
  aiVersionPair,
} from './ai-versions.js';
import {
  createInlineAiPlan,
  createMechanismExperimentPlan,
  createSelfFirstPlan,
} from './experiment-plan.js';
import {
  isQuestionVisible,
  type QuestionnaireBlock,
  type QuestionnaireBlockPayload,
  type QuestionnaireInstrument,
  type QuestionnairePosition,
  type QuestionnaireResponseValue,
} from './questionnaire.js';
import { getQuestionnaireInstrument } from './questionnaire-instrument-demo.js';
import { ImmersiveRun } from '../experiment/immersive-run.js';
import { RunOrchestrator } from '../experiment/run-orchestrator.js';

export type TestPreviewOrder = 'self-first' | 'ai-first' | 'legacy';

export interface TestPreviewPreset {
  readonly id: TestPreviewOrder;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly createPlan: () => ExperimentPlan;
}

export const TEST_PREVIEW_PRESETS: ReadonlyArray<TestPreviewPreset> = [
  {
    id: 'self-first',
    label: '个人先选 · 两版本 8 轮 (v12)',
    shortLabel: '个人先选 v12',
    description: '独立选机 → 报告把握 → AI 建议 → 可改选 → 拉杆',
    createPlan: createSelfFirstPlan,
  },
  {
    id: 'ai-first',
    label: 'AI 先建议 · 两版本 8 轮 (v13)',
    shortLabel: 'AI 先建议 v13',
    description: '自动显示建议 → 选机或换台 → 拉杆锁定 → 转动时报告把握 → 开奖',
    createPlan: createInlineAiPlan,
  },
  {
    id: 'legacy',
    label: '随机两版本 8 轮 · 旧版 (v10)',
    shortLabel: '旧版 v10',
    description: '课堂原版两版本 8 轮流程',
    createPlan: createMechanismExperimentPlan,
  },
];

export function resolvePreviewOrder(raw: string | null | undefined): TestPreviewOrder {
  if (raw === 'ai-first') return 'ai-first';
  if (raw === 'legacy' || raw === 'v10') return 'legacy';
  return 'self-first';
}

export function getPreviewPreset(order: TestPreviewOrder): TestPreviewPreset {
  return (
    TEST_PREVIEW_PRESETS.find((p) => p.id === order) ?? {
      id: 'self-first',
      label: '个人先选 · 两版本 8 轮 (v12)',
      shortLabel: '个人先选 v12',
      description: '独立选机 → 报告把握 → AI 建议 → 可改选 → 拉杆',
      createPlan: createSelfFirstPlan,
    }
  );
}

export type PreviewStepGroup = '入场' | '前测与引导' | '正式任务' | '后测问卷' | '结束页';

export interface PreviewStep {
  readonly id: string;
  readonly group: PreviewStepGroup;
  readonly label: string;
  readonly shortLabel: string;
  readonly quickShortcut?: boolean;
}

export function buildPreviewSteps(plan: ExperimentPlan, aiPairSlot: number): PreviewStep[] {
  const steps: PreviewStep[] = [
    {
      id: 'entry',
      group: '入场',
      label: '0. 知情同意 / 入场页',
      shortLabel: '知情同意',
      quickShortcut: true,
    },
  ];
  const pair = aiVersionPair(aiPairSlot);

  for (const mod of plan.modules) {
    if (mod.kind === 'questionnaire') {
      const instrument = getQuestionnaireInstrument(mod.instrument_version);
      const group: PreviewStepGroup = mod.position === 'post' ? '后测问卷' : '前测与引导';
      mod.block_ids.forEach((blockId, idx) => {
        const block = instrument.blocks.find((b) => b.id === blockId);
        const title = block?.title ?? blockId;
        const isFirstPost = mod.position === 'post' && idx === 0;
        const shortLabel =
          blockId === 'pre-mps'
            ? '前测问卷'
            : blockId === 'pre-comprehension'
              ? '规则理解题'
              : isFirstPost
                ? '后测问卷'
                : title.slice(0, 8);
        steps.push({
          id: `q:${blockId}`,
          group,
          label: `${mod.position === 'post' ? `后测 ${idx + 1}` : '前测'}：${title}`,
          shortLabel,
          quickShortcut: blockId === 'pre-mps' || blockId === 'pre-comprehension' || isFirstPost,
        });
      });
    } else if (mod.block.continuous_practice && mod.block.block_kind === 'test') {
      steps.push({
        id: `practice:${mod.block.block_id}`,
        group: '前测与引导',
        label: `操作引导：${mod.block.display_label}`,
        shortLabel: '操作引导',
        quickShortcut: true,
      });
    } else {
      for (let i = 0; i < mod.block.total_trials; i++) {
        const isFormal = mod.block.block_kind === 'formal';
        const aiVer = isFormal ? pair[Math.floor(i / AI_VERSION_ROUNDS)] : undefined;
        const switchTag = isFormal && i === AI_VERSION_ROUNDS ? '（切换版本）' : '';
        const aiSuffix = aiVer ? ` · ${aiVer.label} ${aiVer.percent}%${switchTag}` : '';
        steps.push({
          id: `trial:${mod.block.block_id}:${i}`,
          group: isFormal ? '正式任务' : '前测与引导',
          label: `${mod.block.display_label} 第 ${i + 1}/${mod.block.total_trials} 轮${aiSuffix}`,
          shortLabel:
            isFormal && i === 0
              ? '正式 R1'
              : isFormal && i === AI_VERSION_ROUNDS
                ? `正式 R${i + 1} 换版`
                : `R${i + 1}`,
          quickShortcut: isFormal && (i === 0 || i === AI_VERSION_ROUNDS),
        });
      }
    }
  }

  steps.push({
    id: 'completed',
    group: '结束页',
    label: '实验完成与结束说明页',
    shortLabel: '完成页',
    quickShortcut: true,
  });

  return steps;
}

export function buildSyntheticQuestionnairePayload(
  instrument: QuestionnaireInstrument,
  block: QuestionnaireBlock,
  position: QuestionnairePosition,
): QuestionnaireBlockPayload {
  const answers = new Map<string, QuestionnaireResponseValue>();
  const responses: QuestionnaireBlockPayload['responses'] = [];
  for (const q of block.questions) {
    const visible = isQuestionVisible(q, (id) => answers.get(id));
    if (!visible) {
      responses.push({
        item_id: q.id,
        value: null,
        skipped: true,
        response_ms: 0,
      });
      continue;
    }
    let value: QuestionnaireResponseValue;
    if (q.kind === 'single_choice') {
      value = q.correctAnswer ?? q.options[0]?.value ?? '';
    } else if (q.kind === 'slider' || q.kind === 'likert') {
      const steps = Math.max(0, Math.round((q.max - q.min) / q.step));
      value = q.min + Math.floor(steps / 2) * q.step;
    } else {
      value = q.required ? 'TEST 预览自动填充' : '';
    }
    answers.set(q.id, value);
    responses.push({
      item_id: q.id,
      value: value === '' && !q.required ? null : value,
      skipped: value === '' && !q.required,
      response_ms: 100,
    });
  }
  return {
    instrument_version: instrument.version,
    wording_profile: instrument.wordingProfile,
    position,
    block_id: block.id,
    item_order: block.questions.map((q) => q.id),
    responses,
  };
}

/**
 * Advances a memory-only ImmersiveRun using valid protocol events until it
 * reaches `targetStepId` (ready for mountExperimentFlow to render that exact step).
 */
export async function fastForwardToStep(
  run: ImmersiveRun,
  plan: ExperimentPlan,
  targetStepId: string,
): Promise<void> {
  if (targetStepId === 'entry') return;
  const orchestrator = new RunOrchestrator(run, plan);
  const aiFirst = isAiFirstOrder(plan.version);

  for (const mod of plan.modules) {
    if (mod.kind === 'questionnaire') {
      const instrument = getQuestionnaireInstrument(mod.instrument_version);
      for (const blockId of mod.block_ids) {
        if (targetStepId === `q:${blockId}`) return;
        const block = instrument.blocks.find((b) => b.id === blockId);
        if (!block) throw new Error(`问卷区块不存在：${blockId}`);
        await run.submitQuestionnaireBlock(
          buildSyntheticQuestionnairePayload(instrument, block, mod.position),
        );
      }
      continue;
    }

    const block = mod.block;
    if (block.continuous_practice && block.block_kind === 'test') {
      if (targetStepId === `practice:${block.block_id}`) return;
      if (!orchestrator.introduced(block)) await orchestrator.enter(block);
      await orchestrator.advance(block, true);
      continue;
    }

    const targetPrefix = `trial:${block.block_id}:`;
    const isTargetInBlock = targetStepId.startsWith(targetPrefix);
    const targetTrialIndex = isTargetInBlock
      ? Number(targetStepId.slice(targetPrefix.length))
      : block.total_trials;

    if (!orchestrator.introduced(block)) await orchestrator.enter(block);
    const roundsToComplete = Math.max(0, Math.min(block.total_trials, targetTrialIndex));
    for (let i = 0; i < roundsToComplete; i++) {
      const trialId = `${block.block_id}-trial-${i}`;
      if (run.trialId !== trialId) await run.swapTrial(trialId);
      const pick = (['A', 'B', 'C'] as const)[i % 3] ?? 'A';
      if (aiFirst && block.block_kind === 'formal') {
        await run.chooseSource('ai');
        await run.markAdvicePresented();
        run.chatCompleted = true;
        run.finishChat();
        if (plan.version === INLINE_AI_PLAN) await run.lockAtPull([pick]);
        await run.predict(pick, 65);
        await run.confirmFinal(pick);
      } else {
        await run.predict(pick, 65);
        await run.chooseSource('ai');
        await run.markAdvicePresented();
        run.chatCompleted = true;
        run.finishChat();
        await run.confirmFinal(pick);
      }
      const feedback = await run.startDraw();
      await run.presentFeedback(feedback);
      await orchestrator.advance(block);
    }

    if (isTargetInBlock) return;
  }
}
