import { createOneTrialPreview } from './adapters/local-demo/one-trial-preview.js';
import './ui/preview-immersive.css';
import { ImmersiveRun } from './experiment/immersive-run.js';
import { mountEntry } from './ui/atelier/entry-screen.js';
import { mountExperimentFlow } from './ui/experiment-flow.js';
import { ENTRY_MATERIAL } from './domain/entry-materials.js';
import {
  createInlineAiPlan,
  createSelfFirstPlan,
  EXPERIMENT_PLAN,
  randomizeMechanismOrder,
} from './domain/experiment-plan.js';
import { CONTRACT_VERSION } from '@contracts';
import { AI_VERSION_ORDER_COUNT } from './domain/ai-versions.js';

const order =
  document.documentElement.dataset.order ?? new URLSearchParams(location.search).get('order');
const aiFirst = order === 'ai-first';
const selfFirst = order === 'self-first';
const plan = aiFirst ? createInlineAiPlan() : selfFirst ? createSelfFirstPlan() : EXPERIMENT_PLAN;

mountEntry(
  async (entry) => {
    const adapter = createOneTrialPreview({
      adviceForSelf: false,
      requireConsentVersion: ENTRY_MATERIAL.consentVersion,
      plan: randomizeMechanismOrder(plan, Math.random),
      privateSeed: `preview-only-v2:${Math.floor(Math.random() * AI_VERSION_ORDER_COUNT)},0,0`,
      seedSession: { questionnaire_validation_version: '1.0.0' },
    });
    const first = plan.modules.find((m) => m.kind === 'trials');
    if (first?.kind !== 'trials') throw new Error('缺少任务模块');
    const run = new ImmersiveRun(adapter, `${first.block.block_id}-trial-0`, {
      isLastInSession: () => false,
    });
    await run.initialize({ version: entry.consent_version, acceptedAt: entry.accepted_at });
    run.note('entry_completed', entry);
    await mountExperimentFlow(run, () => ({
      simulation: true,
      advice_timing: aiFirst ? 'before_choice' : 'after_choice',
      persistence_scope: 'memory',
      contract_version: CONTRACT_VERSION,
      session: run.session,
      entry,
      events: adapter.exportEvents(),
      feedbacks: [...run.feedbacks.values()],
      presentation_audit: run.audit,
      points: { practice: run.points(true), formal: run.points(false) },
    }));
  },
  aiFirst || selfFirst
    ? {
        badge: aiFirst ? 'AI 先建议 · 8 轮预览' : '个人先选 · 8 轮预览',
        material: {
          ...ENTRY_MATERIAL,
          sections: ENTRY_MATERIAL.sections.map((section) =>
            section.title === '参与内容'
              ? {
                  ...section,
                  text:
                    '正式任务共 8 轮，每 4 轮使用一个模拟助手版本。' +
                    (aiFirst
                      ? '每轮直接显示 AI 建议。拉杆即锁定机器，转轮转动时报告把握，提交后显示结果。'
                      : '先独立选机器并报告把握，再看 AI 建议。') +
                    '拉杆前可以改选，只有拉杆确认的机器参与计分。',
                }
              : section.title === '体验与报酬'
                ? {
                    ...section,
                    text: '答错可能让你感到挫败，不适时可随时停止。离线预览只演示积分，不发放报酬。',
                  }
                : section.title === 'AI 助手'
                  ? {
                      ...section,
                      text: '助手名称是实验标签，建议由研究程序模拟。你可以选任意一台机器。',
                    }
                  : section,
          ),
        },
      }
    : {},
);
