import './ui/preview-immersive.css';
import './ui/test-dock.css';
import { CONTRACT_VERSION } from '@contracts';
import { createOneTrialPreview } from './adapters/local-demo/one-trial-preview.js';
import { ImmersiveRun } from './experiment/immersive-run.js';
import { mountEntry } from './ui/atelier/entry-screen.js';
import { mountExperimentFlow } from './ui/experiment-flow.js';
import { requireElement } from './ui/atelier/dom.js';
import { ENTRY_MATERIAL } from './domain/entry-materials.js';
import { AI_VERSION_ORDER_COUNT, aiVersionPair } from './domain/ai-versions.js';
import {
  TEST_PREVIEW_PRESETS,
  buildPreviewSteps,
  fastForwardToStep,
  getPreviewPreset,
  resolvePreviewOrder,
  type PreviewStep,
  type PreviewStepGroup,
  type TestPreviewOrder,
} from './domain/test-preview-jump.js';

const dockRoot = requireElement<HTMLDivElement>(document, '#paper2-test-dock');

const params = new URLSearchParams(location.search);
let currentOrder: TestPreviewOrder = resolvePreviewOrder(params.get('order'));
let currentPairSlot = Number.isInteger(Number(params.get('pair')))
  ? ((Number(params.get('pair')) % AI_VERSION_ORDER_COUNT) + AI_VERSION_ORDER_COUNT) %
    AI_VERSION_ORDER_COUNT
  : 0;
let currentStepId = params.get('step') ?? 'entry';
// A shared link to a formal round should open directly on the participant view.
let dockCollapsed = currentOrder === 'ai-first' && currentStepId.startsWith('trial:formal:');
let activeController: AbortController | null = null;
let navSeq = 0;

const esc = (value: unknown) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

function entryMaterialFor(order: TestPreviewOrder) {
  if (order === 'legacy') return {};
  const aiFirst = order === 'ai-first';
  return {
    badge: aiFirst ? 'TEST · AI 先建议 8 轮' : 'TEST · 个人先选 8 轮',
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
                text: '答错可能让你感到挫败，不适时可随时停止。TEST 预览只演示积分，不写入服务器数据，不发放报酬。',
              }
            : section.title === 'AI 助手'
              ? {
                  ...section,
                  text: '助手名称是实验标签，建议由研究程序模拟。你可以选任意一台机器。',
                }
              : section,
      ),
    },
  };
}

function syncUrl(): void {
  const next = new URL(location.href);
  next.searchParams.set('order', currentOrder);
  next.searchParams.set('step', currentStepId);
  next.searchParams.set('pair', String(currentPairSlot));
  history.replaceState(null, '', next.pathname + next.search);
}

function currentSteps(): PreviewStep[] {
  const plan = getPreviewPreset(currentOrder).createPlan();
  return buildPreviewSteps(plan, currentPairSlot);
}

function renderDock(loading = false): void {
  const steps = currentSteps();
  const idx = Math.max(
    0,
    steps.findIndex((s) => s.id === currentStepId),
  );
  const activeStep: PreviewStep = steps[idx] ?? {
    id: 'entry',
    group: '入场',
    label: '0. 知情同意 / 入场页',
    shortLabel: '知情同意',
  };
  const pair = aiVersionPair(currentPairSlot);
  const pairLabel = `${pair[0].label} ${pair[0].percent}% → ${pair[1].label} ${pair[1].percent}%`;

  if (dockCollapsed) {
    dockRoot.innerHTML = `<button type="button" class="test-dock-collapsed" id="test-dock-expand" title="展开 TEST 流程自由切换栏">
      <span class="test-dock-brand-dot"></span>
      <span>TEST 工具栏<span class="test-dock-status"> · ${esc(activeStep.shortLabel)}</span> ▾</span>
    </button>`;
    requireElement(dockRoot, '#test-dock-expand').addEventListener('click', () => {
      dockCollapsed = false;
      renderDock(loading);
    });
    return;
  }

  const groupOrder: PreviewStepGroup[] = ['入场', '前测与引导', '正式任务', '后测问卷', '结束页'];
  const optionsHtml = groupOrder
    .map((group) => {
      const items = steps.filter((s) => s.group === group);
      if (items.length === 0) return '';
      return `<optgroup label="${esc(group)}">${items
        .map(
          (s) =>
            `<option value="${esc(s.id)}" ${s.id === activeStep.id ? 'selected' : ''}>${esc(s.label)}</option>`,
        )
        .join('')}</optgroup>`;
    })
    .join('');

  const shortcutsHtml = steps
    .filter((s) => s.quickShortcut)
    .map(
      (s) =>
        `<button type="button" data-jump-step="${esc(s.id)}" class="${s.id === activeStep.id ? 'active' : ''}">${esc(s.shortLabel)}</button>`,
    )
    .join('');

  const orderButtonsHtml = TEST_PREVIEW_PRESETS.map(
    (preset) =>
      `<button type="button" data-switch-order="${esc(preset.id)}" class="${preset.id === currentOrder ? 'active' : ''}" title="${esc(preset.description)}">${esc(preset.shortLabel)}</button>`,
  ).join('');

  dockRoot.innerHTML = `<nav class="test-dock" aria-label="TEST 自由预览控制栏">
    <div class="test-dock-row">
      <span class="test-dock-brand" title="纯内存预览，不会写入服务器数据库或影响正式采集">
        <span class="test-dock-brand-dot"></span>TEST 自由预览
      </span>
      <div class="test-dock-group" role="group" aria-label="切换实验流程版本">
        ${orderButtonsHtml}
      </div>
      <button type="button" id="test-prev-step" ${idx <= 0 || loading ? 'disabled' : ''}>← 上一步</button>
      <select id="test-step-select" aria-label="跳转到任意流程节点" ${loading ? 'disabled' : ''}>
        ${optionsHtml}
      </select>
      <button type="button" id="test-next-step" ${idx >= steps.length - 1 || loading ? 'disabled' : ''}>下一步 →</button>
      <button type="button" id="test-cycle-pair" title="点击切换随机两版本 AI 的组合与先后顺序">AI 组合：${esc(pairLabel)}</button>
      ${loading ? '<span class="test-dock-loading">正在切换…</span>' : ''}
      <span class="test-dock-spacer"></span>
      <button type="button" id="test-reset-step" title="重新加载当前节点">重播本页</button>
      <button type="button" id="test-dock-collapse" title="收起工具栏以检查无遮挡界面">收起 ▴</button>
    </div>
    <div class="test-dock-row">
      <div class="test-dock-shortcuts" role="group" aria-label="常用节点直达">
        ${shortcutsHtml}
      </div>
      <span class="test-dock-spacer"></span>
      <span class="test-dock-meta">仅本机内存演示 · 不写数据库 · 可随时切换顺序或跳轮</span>
    </div>
  </nav>`;

  dockRoot.querySelectorAll<HTMLButtonElement>('[data-switch-order]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextOrder = resolvePreviewOrder(btn.dataset.switchOrder);
      if (nextOrder === currentOrder) return;
      currentOrder = nextOrder;
      const nextSteps = currentSteps();
      if (!nextSteps.some((s) => s.id === currentStepId)) {
        currentStepId = 'entry';
      }
      void mountStep(currentStepId);
    });
  });

  dockRoot.querySelectorAll<HTMLButtonElement>('[data-jump-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const stepId = btn.dataset.jumpStep;
      if (stepId) void mountStep(stepId);
    });
  });

  requireElement<HTMLSelectElement>(dockRoot, '#test-step-select').addEventListener('change', (e) => {
    void mountStep((e.target as HTMLSelectElement).value);
  });

  requireElement(dockRoot, '#test-prev-step').addEventListener('click', () => {
    const prev = steps[idx - 1];
    if (prev) void mountStep(prev.id);
  });

  requireElement(dockRoot, '#test-next-step').addEventListener('click', () => {
    const next = steps[idx + 1];
    if (next) void mountStep(next.id);
  });

  requireElement(dockRoot, '#test-cycle-pair').addEventListener('click', () => {
    currentPairSlot = (currentPairSlot + 1) % AI_VERSION_ORDER_COUNT;
    void mountStep(currentStepId);
  });

  requireElement(dockRoot, '#test-reset-step').addEventListener('click', () => {
    void mountStep(currentStepId);
  });

  requireElement(dockRoot, '#test-dock-collapse').addEventListener('click', () => {
    dockCollapsed = true;
    renderDock(loading);
  });
}

function resetStageRoot(): HTMLDivElement {
  document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((d) => d.close());
  const existing = document.getElementById('paper2-immersive-root');
  const fresh = document.createElement('div');
  fresh.id = 'paper2-immersive-root';
  if (existing) {
    existing.replaceWith(fresh);
  } else {
    document.body.append(fresh);
  }
  return fresh;
}

async function startFlowAt(stepId: string, seq: number, signal: AbortSignal): Promise<void> {
  const preset = getPreviewPreset(currentOrder);
  const plan = preset.createPlan();
  const nowIso = new Date().toISOString();
  const entryAck = {
    consent_version: ENTRY_MATERIAL.consentVersion,
    instructions_version: ENTRY_MATERIAL.instructionsVersion,
    accepted_at: nowIso,
    started_at: nowIso,
    participation_mode: 'remote' as const,
    device_class: 'desktop' as const,
  };
  const adapter = createOneTrialPreview({
    adviceForSelf: false,
    requireConsentVersion: ENTRY_MATERIAL.consentVersion,
    plan,
    privateSeed: `test-preview-v1:${currentPairSlot},0,0`,
    seedSession: { questionnaire_validation_version: '1.0.0' },
  });
  const firstTrials = plan.modules.find((m) => m.kind === 'trials');
  if (firstTrials?.kind !== 'trials') throw new Error('缺少任务模块');
  const run = new ImmersiveRun(adapter, `${firstTrials.block.block_id}-trial-0`, {
    isLastInSession: () => false,
  });
  await run.initialize({ version: entryAck.consent_version, acceptedAt: entryAck.accepted_at });
  if (seq !== navSeq || signal.aborted) return;
  run.note('entry_completed', entryAck);

  await fastForwardToStep(run, plan, stepId);
  if (seq !== navSeq || signal.aborted) return;

  renderDock(false);
  await mountExperimentFlow(
    run,
    () => ({
      simulation: true,
      test_preview: true,
      order: currentOrder,
      advice_timing: currentOrder === 'ai-first' ? 'before_choice' : 'after_choice',
      persistence_scope: 'memory',
      contract_version: CONTRACT_VERSION,
      session: run.session,
      entry: entryAck,
      events: adapter.exportEvents(),
      feedbacks: [...run.feedbacks.values()],
      presentation_audit: run.audit,
      points: { practice: run.points(true), formal: run.points(false) },
    }),
    {
      signal,
      onNodeChange: (nodeId) => {
        if (seq !== navSeq || signal.aborted) return;
        if (currentStepId !== nodeId) {
          currentStepId = nodeId;
          syncUrl();
          renderDock(false);
        }
      },
      onRestart: async () => {
        void mountStep('entry');
      },
    },
  );
}

async function mountStep(stepId: string): Promise<void> {
  const steps = currentSteps();
  const resolved = steps.some((s) => s.id === stepId) ? stepId : 'entry';
  currentStepId = resolved;
  syncUrl();

  activeController?.abort();
  const controller = new AbortController();
  activeController = controller;
  const seq = ++navSeq;

  resetStageRoot();
  window.scrollTo(0, 0);

  if (resolved === 'entry') {
    renderDock(false);
    mountEntry(async (entry) => {
      if (seq !== navSeq || controller.signal.aborted) return;
      const plan = getPreviewPreset(currentOrder).createPlan();
      const firstAfterEntry = buildPreviewSteps(plan, currentPairSlot)[1]?.id ?? 'completed';
      currentStepId = firstAfterEntry;
      syncUrl();
      renderDock(false);
      const adapter = createOneTrialPreview({
        adviceForSelf: false,
        requireConsentVersion: ENTRY_MATERIAL.consentVersion,
        plan,
        privateSeed: `test-preview-v1:${currentPairSlot},0,0`,
        seedSession: { questionnaire_validation_version: '1.0.0' },
      });
      const firstTrials = plan.modules.find((m) => m.kind === 'trials');
      if (firstTrials?.kind !== 'trials') throw new Error('缺少任务模块');
      const run = new ImmersiveRun(adapter, `${firstTrials.block.block_id}-trial-0`, {
        isLastInSession: () => false,
      });
      await run.initialize({ version: entry.consent_version, acceptedAt: entry.accepted_at });
      if (seq !== navSeq || controller.signal.aborted) return;
      run.note('entry_completed', entry);
      await mountExperimentFlow(
        run,
        () => ({
          simulation: true,
          test_preview: true,
          order: currentOrder,
          persistence_scope: 'memory',
          contract_version: CONTRACT_VERSION,
          session: run.session,
          entry,
          events: adapter.exportEvents(),
          feedbacks: [...run.feedbacks.values()],
          presentation_audit: run.audit,
          points: { practice: run.points(true), formal: run.points(false) },
        }),
        {
          signal: controller.signal,
          onNodeChange: (nodeId) => {
            if (seq !== navSeq || controller.signal.aborted) return;
            if (currentStepId !== nodeId) {
              currentStepId = nodeId;
              syncUrl();
              renderDock(false);
            }
          },
          onRestart: async () => {
            void mountStep('entry');
          },
        },
      );
    }, entryMaterialFor(currentOrder));
    return;
  }

  renderDock(true);
  try {
    await startFlowAt(resolved, seq, controller.signal);
  } catch (error) {
    if (seq !== navSeq || controller.signal.aborted) return;
    renderDock(false);
    const root = resetStageRoot();
    root.innerHTML = `<main class="entry-main"><h1>TEST 跳转失败</h1><p role="alert"></p><button class="primary">返回入场页</button></main>`;
    requireElement(root, '[role="alert"]').textContent =
      error instanceof Error ? error.message : String(error);
    requireElement<HTMLButtonElement>(root, 'button').onclick = () => void mountStep('entry');
  }
}

void mountStep(currentStepId);
