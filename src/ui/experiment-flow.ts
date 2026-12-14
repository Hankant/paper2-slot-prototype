import { rewardCode } from '../domain/reward-code.js';
import { ADVICE_DISPLAY_NAME } from '../domain/chat-materials.js';
import { INLINE_AI_PLAN, isAiFirstOrder, isOrderComparisonPlan, hasScheduledAiVersions, hasFreePulls, isBettingPlan, trialIds, usesDirectGuide } from '@contracts';
import { RunOrchestrator } from '../experiment/run-orchestrator.js';
import type { ImmersiveRun } from '../experiment/immersive-run.js';
import { createScriptedChat } from '../adapters/local-chat/scripted-chat.js';
import { getQuestionnaireInstrument } from '../domain/questionnaire-instrument-demo.js';
import { mountQuestionnaireSequence } from './questionnaire-overlay.js';
import {
  mountImmersive,
  SCRIPTED_HUMAN_REFERENCE_RATE,
  type ImmersiveMountOptions,
} from './preview-immersive.js';
import { mountBlockSwitchScreen } from './atelier/block-switch-screen.js';
import { requireElement } from './atelier/dom.js';
import type { PracticeAttempt } from './continuous-practice-flow.js';

export type ExperimentFlowStage = 'practice' | 'questionnaire' | 'formal' | 'completed' | 'error';

export interface ExperimentFlowOptions extends ImmersiveMountOptions {
  readonly onStageChange?: (stage: ExperimentFlowStage, label: string) => void;
  readonly onNodeChange?: (nodeId: string) => void;
  readonly signal?: AbortSignal;
}

/** The same flow renderer is used by preview and SQLite collection. */
export async function mountExperimentFlow(
  run: ImmersiveRun,
  exportData: () => unknown,
  options: ExperimentFlowOptions = {},
): Promise<void> {
  const plan = run.session.experiment_plan;
  if (!plan) throw new Error('会话没有多轮流程配置');
  const root = requireElement(document, '#paper2-immersive-root');
  const betting = isBettingPlan(plan.version);
  const guideOnly = hasFreePulls(plan.version);
  const autoGuide = usesDirectGuide(plan.version);
  const scheduledAiVersions = hasScheduledAiVersions(plan.version);
  const aiFirst = isAiFirstOrder(plan.version);
  const inlineAi = plan.version === INLINE_AI_PLAN;
  const comparisonPlan = isOrderComparisonPlan(plan.version);
  const orchestrator = new RunOrchestrator(run, plan);
  const chat = createScriptedChat((request) => run.authorizeChat(request));
  let dispose: (() => void) | undefined;
  const aborted = () => options.signal?.aborted === true;
  options.signal?.addEventListener(
    'abort',
    () => {
      dispose?.();
      dispose = undefined;
    },
    { once: true },
  );
  await run.hydrateFeedbacks();
  if (aborted()) return;

  async function safeRender(): Promise<void> {
    if (aborted()) return;
    try {
      await render();
    } catch (error) {
      if (aborted()) return;
      dispose?.();
      dispose = undefined;
      root.innerHTML =
        '<main class="entry-main"><h1>暂时无法继续</h1><p role="alert"></p><button class="primary">重试连接</button></main>';
      options.onStageChange?.('error', '页面连接异常');
      requireElement(root, '[role="alert"]').textContent =
        error instanceof Error ? error.message : '请检查网络后重试';
      requireElement<HTMLButtonElement>(root, 'button').onclick = () => void safeRender();
    }
  }
  async function render(): Promise<void> {
    if (aborted()) return;
    dispose?.();
    dispose = undefined;
    const module = orchestrator.nextModule();
    if (!module) {
      root.innerHTML =
        '<main class="entry-main"><h1>正在确认全部记录</h1><p role="alert"></p><button class="primary" hidden>重试保存</button></main>';
      try {
        await run.finish();
      } catch (error) {
        requireElement(root, '[role="alert"]').textContent =
          error instanceof Error ? error.message : '保存失败';
        const retry = requireElement<HTMLButtonElement>(root, 'button');
        retry.hidden = false;
        retry.onclick = () => void safeRender();
        return;
      }
      const ref = run.trial.performance_reference;
      const points = run.points(false);
      const cashRate = ref.reward_per_point_cny;
      const localPreview = comparisonPlan && run.session.provider !== 'sqlite-collection';
      const rewardInfo =
        localPreview
          ? '<p>预览积分不兑换报酬。记录仅保存在本页，刷新或关闭前可下载。</p>'
          : cashRate === 0
          ? '<p>本次实验积分暂不兑换报酬。</p>'
          : `<p>兑奖编号：<strong class="reward-code">${rewardCode(run.session.session_id)}</strong></p><p>${cashRate === null ? '现金兑换率尚未配置，请联系实验者确认奖励。' : `按本会话规则计算的奖励：¥${(points * cashRate).toFixed(2)}（待实验者发放）`}</p>`;
      const aiLabelsDebrief = scheduledAiVersions
        ? '对话中的 DeepSeek 版本名称是本实验的助手标签。'
        : guideOnly
          ? '对话中的 ' + ADVICE_DISPLAY_NAME + ' 是本实验的助手标签。'
          : '';
      const humanReferenceDebrief =
        guideOnly && ref.human_average_hit_rate === SCRIPTED_HUMAN_REFERENCE_RATE
          ? comparisonPlan ? '人类参考命中率是预设的实验参照。' : '任务中所称的既往人类平均命中率（46%）是预先设定的实验参照值，未使用既往受试者的实测数据。'
          : '';
      root.innerHTML = `<main class="entry-main flow-completed"><p class="eyebrow">实验完成</p><h1>感谢完成本次任务</h1><p>${localPreview ? '离线预览已完成。' : '全部作答已确认保存。'}</p><h2>正式积分：${points}</h2>${rewardInfo}<p>研究结束说明：${humanReferenceDebrief}${aiLabelsDebrief}本次任务中的 AI 表现档位与建议输出由研究程序控制，并非由外部大语言模型实时生成。</p><button class="secondary download-record">下载全部记录 ↓</button><button class="primary restart">重新体验</button><p role="alert"></p></main>`;
      options.onStageChange?.('completed', '已完成实验');
      options.onNodeChange?.('completed');
      const report = (e: unknown) => {
        requireElement(root, '[role="alert"]').textContent =
          e instanceof Error ? e.message : '操作失败';
      };
      requireElement<HTMLButtonElement>(root, '.download-record').onclick = () =>
        void (async () => {
          const data = options.exportRemote ? await options.exportRemote() : exportData();
          const url = URL.createObjectURL(
            new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
          );
          const link = document.createElement('a');
          link.href = url;
          link.download = options.downloadName ?? (localPreview ? (aiFirst ? 'paper2-ai-first.json' : 'paper2-self-first.json') : 'paper2-multi-round.json');
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        })().catch(report);
      requireElement<HTMLButtonElement>(root, '.restart').onclick = () =>
        void (async () => {
          await options.onRestart?.();
          location.reload();
        })().catch(report);
      return;
    }
    if (module.kind === 'questionnaire') {
      const instrument = getQuestionnaireInstrument(module.instrument_version);
      const blocks = module.block_ids.map((id) => {
        const block = instrument.blocks.find((b) => b.id === id);
        if (!block) throw new Error(`问卷区块不存在：${id}`);
        return block;
      });
      root.replaceChildren();
      const qLabel =
        module.position === 'pre'
          ? '前测问卷作答中'
          : module.position === 'mid'
            ? '中测问卷作答中'
            : '后测问卷作答中';
      options.onStageChange?.('questionnaire', qLabel);
      const firstUnsent = blocks.find((b) => !run.hasQuestionnaireBlock(b.id));
      if (firstUnsent) options.onNodeChange?.(`q:${firstUnsent.id}`);
      await mountQuestionnaireSequence(root, { ...instrument, blocks }, module.position, {
        draftSessionId: run.session.session_id,
        isSubmitted: (id) => run.hasQuestionnaireBlock(id),
        submit: async (payload) => {
          await run.submitQuestionnaireBlock(payload);
          const nextBlock = blocks.find((b) => !run.hasQuestionnaireBlock(b.id));
          if (nextBlock) options.onNodeChange?.(`q:${nextBlock.id}`);
        },
        ...(autoGuide ? {
          reviewGuide: async (host: HTMLElement) => {
            const { mountContinuousPractice } = await import('./continuous-practice-flow.js');
            options.onStageChange?.('practice', '复看操作引导');
            try {
              await mountContinuousPractice(host, {
                limit: 0,
                optional: true,
                guideOnly: true,
                autoGuide: true,
                reviewGuide: true,
                aiFirst,
                inlineAi,
                comparisonPlan,
                sessionId: run.session.session_id,
                attempts: [],
                persistence: run.session.provider === 'sqlite-collection' ? 'remote' : 'memory',
                lockedMachine: () => '',
                pull: async () => false,
              });
            } finally {
              options.onStageChange?.('questionnaire', qLabel);
            }
          },
        } : {}),
      });
      if (aborted()) return;
      return safeRender();
    }
    const block = module.block;
    if (block.continuous_practice && block.block_kind === 'test') {
      if (!orchestrator.introduced(block)) await orchestrator.enter(block);
      if (aborted()) return;
      options.onStageChange?.('practice', '试玩练习中');
      options.onNodeChange?.(`practice:${block.block_id}`);
      const { mountContinuousPractice } = await import('./continuous-practice-flow.js');
      const attempts = trialIds(block).flatMap<PracticeAttempt>((id) => {
        const feedback = run.feedbacks.get(id);
        const prediction = run
          .savedEvents()
          .find((e) => e.trial_id === id && e.event_type === 'prediction_submitted');
        const presented = run
          .savedEvents()
          .some((e) => e.trial_id === id && e.event_type === 'feedback_presented');
        if (!feedback || !presented || prediction?.event_type !== 'prediction_submitted') return [];
        const machine = prediction.payload.machine_id;
        return machine === 'A' || machine === 'B' || machine === 'C'
          ? [{ machine, hit: feedback.final_correct }]
          : [];
      });
      if (attempts.length === block.total_trials && !betting) await orchestrator.advance(block);
      else if (attempts.length < block.total_trials) {
        const target = orchestrator.currentTrialId(block);
        if (run.trialId !== target) await run.swapTrial(target);
      }
      await mountContinuousPractice(root, {
        limit: block.total_trials,
        optional: betting,
        guideOnly,
        autoGuide,
        aiFirst,
        inlineAi,
        comparisonPlan,
        sessionId: run.session.session_id,
        attempts,
        persistence: run.session.provider === 'sqlite-collection' ? 'remote' : 'memory',
        lockedMachine: () => run.independent,
        pull: async (machine, animate) => {
          const feedback = await run.prepareContinuousPractice(machine);
          await animate(feedback.final_correct);
          await run.presentFeedback(feedback);
          if (!betting || run.trial.trial_index_in_block + 1 < block.total_trials)
            await orchestrator.advance(block);
          return feedback.final_correct;
        },
      });
      if (aborted()) return;
      if (betting) await orchestrator.advance(block, true);
      return safeRender();
    }
    // A refresh can occur after the last feedback acknowledgement but before
    // the participant clicks Continue. Close that completed block before opening
    // the next questionnaire; never reopen its final prediction.
    if (
      trialIds(block).every((id) =>
        run.savedEvents().some((e) => e.trial_id === id && e.event_type === 'feedback_presented'),
      )
    ) {
      await orchestrator.advance(block);
      return render();
    }
    if (betting && !orchestrator.introduced(block)) await orchestrator.enter(block);
    if (!orchestrator.introduced(block)) {
      mountBlockSwitchScreen({
        root,
        mode: 'intro',
        block,
        badge: block.display_label,
        excludedNotice: block.scores_excluded_from_formal ? '本环节积分不计入正式奖励' : '',
        onContinue: async () => {
          await orchestrator.enter(block);
          await safeRender();
        },
      });
      return;
    }
    const target = orchestrator.currentTrialId(block);
    if (run.trialId !== target) await run.swapTrial(target);
    if (run.stage === 'feedback') await run.resumeFeedback();
    if (aborted()) return;
    options.onStageChange?.(
      block.block_kind === 'test' ? 'practice' : 'formal',
      `${block.block_kind === 'test' ? '试玩' : '正式任务'} 第 ${run.trial.trial_index_in_block + 1}/${block.total_trials} 轮`,
    );
    options.onNodeChange?.(`trial:${block.block_id}:${run.trial.trial_index_in_block}`);
    dispose = mountImmersive(run, chat, exportData, {
      ...options,
      ...(run.feedback ? { completedFeedback: run.feedback } : {}),
      onTrialCompleted: async () => {
        if (aborted()) return;
        await orchestrator.advance(block);
        await render();
      },
    });
    window.scrollTo(0, 0);
  }
  await render();
}
