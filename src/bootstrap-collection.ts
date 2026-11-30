import { mountExperimentFlow } from './ui/experiment-flow.js';
import {
  CLIENT_VERSION,
  CONTRACT_VERSION,
  ContractError,
  type EntryCredential,
  type DeviceClass,
} from '@contracts';
import { createRemoteAdapter, type RemoteAdapter } from './adapters/http/remote-adapter.js';
import { createPresenceReporter, type PresenceReporter } from './adapters/http/presence.js';
import { createScriptedChat } from './adapters/local-chat/scripted-chat.js';
import { ImmersiveRun } from './experiment/immersive-run.js';
import { mountImmersive } from './ui/preview-immersive.js';
import { mountEntry } from './ui/atelier/entry-screen.js';
import { requireElement } from './ui/atelier/dom.js';
import {
  COLLECTION_MATERIAL,
  type CollectionEntryAcknowledgement,
} from './domain/collection-materials.js';
import { QUESTIONNAIRE_INSTRUMENT } from './domain/questionnaire-instrument-demo.js';
import { mountQuestionnaireSequence } from './ui/questionnaire-overlay.js';
import { mountPractice } from './ui/practice-overlay.js';

function detectDeviceClass(): DeviceClass {
  if (/ipad|tablet|kindle|playbook/i.test(navigator.userAgent)) return 'tablet';
  return /mobi|iphone|android|phone/i.test(navigator.userAgent) ? 'mobile' : 'desktop';
}

let presence: PresenceReporter | null = null;
function ensurePresence(): PresenceReporter {
  if (!presence) {
    presence = createPresenceReporter(detectDeviceClass(), 'entry', '入场 / 知情同意');
  }
  return presence;
}

async function startCollection(
  adapter: RemoteAdapter,
  entry?: CollectionEntryAcknowledgement,
): Promise<void> {
  let snapshot = null;
  try {
    snapshot = await adapter.snapshot();
  } catch (error) {
    if (!(error instanceof ContractError) || error.code !== 'SESSION_EXPIRED') throw error;
  }
  if (snapshot) {
    // Resolve lost acknowledgements BEFORE constructing controller state.
    await adapter.flushPending();
    snapshot = await adapter.snapshot();
  }
  if (!snapshot && !entry) {
    ensurePresence().setStage('entry', '入场 / 知情同意');
    showEntry();
    return;
  }
  const observed = entry ?? snapshot?.session.metadata;
  if (!observed) throw new Error('缺少参与方式记录');
  const credential: EntryCredential = {
    entry_code: entry?.entry_code ?? '',
    observed_participation_mode: observed.participation_mode,
    observed_device_class: observed.device_class,
    client_versions: {
      contract_version: CONTRACT_VERSION,
      client_version: CLIENT_VERSION,
      material_version: '0.3.0',
      protocol_version: 'unreleased',
    },
  };
  if (!snapshot) {
    await adapter.sessionService.openSession(credential);
    snapshot = await adapter.snapshot();
    ensurePresence().setStage('connected', '已进入实验');
  } else {
    ensurePresence().ping();
  }
  const plan = snapshot.session.experiment_plan;
  const first = plan?.modules.find((m) => m.kind === 'trials');
  const activeId =
    snapshot.events.filter((e) => e.trial_id).at(-1)?.trial_id ??
    (first?.kind === 'trials' ? first.block.block_id + '-trial-0' : 'preview-trial-1');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const root = requireElement(document, '#paper2-immersive-root');
  function questionnaire(position: 'pre' | 'post'): Promise<void> {
    return mountQuestionnaireSequence(root, QUESTIONNAIRE_INSTRUMENT, position, {
      draftSessionId:run.session.session_id,
      isSubmitted: (blockId) => run.hasQuestionnaireBlock(blockId),
      submit: (payload) => run.submitQuestionnaireBlock(payload),
    });
  }
  const run: ImmersiveRun = new ImmersiveRun(adapter, activeId, {
    credential,
    ...(snapshot ? { snapshot } : {}),
    onAudit: (record) => {
      adapter.queueAudit(record);
      if (!timer)
        timer = setTimeout(() => {
          timer = undefined;
          void adapter.saveAudit([]).catch(() => {
            /* queued records retry before finish/reload */
          });
        }, 500);
    },
    flushAudit: () => adapter.flushPending(),
    ...(plan
      ? { isLastInSession: () => false }
      : { beforeCompletion: () => questionnaire('post') }),
  });
  const accepted = entry ?? (snapshot?.entry as CollectionEntryAcknowledgement);
  await run.initialize({ version: accepted.consent_version, acceptedAt: accepted.accepted_at });
  if (run.restored) {
    const exported = await adapter.export();
    run.restoreAudit(exported.presentation_audit);
    const confirmedTrials = new Set(
      run.savedEvents().flatMap((event) =>
        event.event_type === 'feedback_presented' && event.trial_id ? [event.trial_id] : [],
      ),
    );
    for (const feedback of exported.feedbacks) {
      if (confirmedTrials.has(feedback.trial_id)) run.feedbacks.set(feedback.trial_id, feedback);
    }
    if (run.stage === 'chat') run.note('chat_represented_after_reload');
  } else
    run.note('entry_completed', {
      consent_version: accepted.consent_version,
      instructions_version: accepted.instructions_version,
    });
  if (plan) {
    await mountExperimentFlow(run, () => ({}), {
      footer: '预测研究 · 服务器保存 · 刷新可继续',
      saveStatus: '每轮作答获得服务器回执后才能继续。',
      downloadName: 'paper2-collection-export.json',
      onStageChange: (stage, label) => ensurePresence().setStage(stage, label),
      exportRemote: async () => {
        await adapter.flushPending();
        return adapter.export();
      },
      onRestart: async () => {
        await adapter.flushPending();
        await adapter.logout();
        if (timer) clearTimeout(timer);
        ensurePresence().setStage('entry', '入场 / 知情同意');
      },
    });
    return;
  }
  if (!run.hasPractice()) {
    ensurePresence().setStage('practice', '试玩练习中');
    await mountPractice(root, run.trial.performance_reference, (payload) =>
      run.submitPractice(payload),
    );
  }
  if (!run.restored || run.stage === 'prediction') {
    ensurePresence().setStage('questionnaire', '前测问卷作答中');
    await questionnaire('pre');
  }
  if (run.stage === 'feedback') await run.resumeFeedback();
  ensurePresence().setStage(
    run.completed ? 'completed' : 'formal',
    run.completed ? '已完成实验' : '正式任务中',
  );
  mountImmersive(
    run,
    createScriptedChat((request) => run.authorizeChat(request)),
    () => ({}),
    {
      footer: '预测研究 · 服务器保存 · 同一浏览器会话内刷新可继续',
      saveStatus: '每次作答以服务器回执为准；完成前会确认全部作答与呈现记录。',
      downloadName: 'paper2-collection-export.json',
      exportRemote: async () => {
        await adapter.flushPending();
        return adapter.export();
      },
      onRestart: async () => {
        await adapter.flushPending();
        await adapter.logout();
        if (timer) clearTimeout(timer);
      },
      ...(run.feedback ? { completedFeedback: run.feedback } : {}),
    },
  );
  window.scrollTo(0, 0);
}

function showEntry(): void {
  mountEntry(
    async (base) => {
      const entry = base as CollectionEntryAcknowledgement;
      await startCollection(createRemoteAdapter({ entry }), entry);
    },
    {
      material: COLLECTION_MATERIAL,
      badge: '实验数据采集',
      footerLeft: '预测任务 · 服务器保存',
      footerRight: '研究参与说明',
      credential: {
        onSubmit: ({ entry_code }) => createRemoteAdapter().validateEntryCode(entry_code),
      },
      detectedDeviceClass: detectDeviceClass(),
    },
  );
}

function boot(): void {
  ensurePresence();
  void startCollection(createRemoteAdapter()).catch((error: unknown) => {
    ensurePresence().setStage('error', '暂时无法恢复连接');
    const root = document.getElementById('paper2-immersive-root');
    if (!root) return;
    root.innerHTML =
      '<main class="entry-main"><h1>暂时无法恢复连接</h1><p role="alert"></p><button class="primary">重试连接</button></main>';
    requireElement(root, 'p').textContent =
      error instanceof Error ? error.message : '请检查网络后重试。';
    requireElement(root, 'button').onclick = boot;
    if (error instanceof Error && error.message.includes('旧版流程')) {
      const restart = document.createElement('button');
      restart.className = 'secondary';
      restart.textContent = '保留旧记录，开始新版体验';
      restart.onclick = () => {
        void createRemoteAdapter().logout().then(boot);
      };
      requireElement(root, 'main').append(restart);
    }
  });
}
boot();
