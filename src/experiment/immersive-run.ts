import {
  CONTRACT_VERSION,
  CLIENT_VERSION,
  isAiFirstOrder,
  INLINE_AI_PLAN,
  trialIds,
  parseEventEnvelope,
  publicTrialSchema,
  saveReceiptSchema,
  trialFeedbackSchema,
  type EntryCredential,
  type ExperimentAdapter,
  type Session,
  type PublicTrial,
  type RevealedAdviceBlock,
  type SaveReceipt,
  type TrialFeedback,
  type ChatRequest,
  type EventEnvelope,
  type EventPayloadMap,
} from '@contracts';
import { randomId } from '../uuid.js';

export type RunStage =
  'prediction' | 'source' | 'chat' | 'final' | 'ready' | 'spinning' | 'feedback';

export interface AuditRecord {
  readonly id: string;
  readonly type: string;
  readonly at_ms: number;
  readonly data: unknown;
}

/** Server-confirmed state used to resume an interrupted session. */
export interface RestoredSnapshot {
  readonly session: Session;
  readonly events: ReadonlyArray<EventEnvelope>;
  readonly completed?: boolean;
}

export interface RunHooks {
  /** Entry credential for remote sessions; preview default when omitted. */
  readonly credential?: EntryCredential;
  /** Confirmed server events from a previous page load of the same session. */
  readonly snapshot?: RestoredSnapshot;
  /** Flush pending audit (queued durably by the caller) before /api/finish. */
  readonly flushAudit?: (records: ReadonlyArray<AuditRecord>) => Promise<void>;
  /** Observe every durable save receipt (remote save status UI). */
  readonly onReceipt?: (receipt: SaveReceipt) => void;
  /** Persist locally as soon as the record is created, before network work. */
  readonly onAudit?: (record: AuditRecord) => void;
  /** Collect and persist post-task measures before requesting completion. */
  readonly beforeCompletion?: () => Promise<void>;
  /**
   * minimax (2026-09-23): when false, `presentFeedback` will only persist
   * the per-trial feedback event. The orchestrator (not the run) is then
   * responsible for emitting `session_completion_requested` and calling
   * `finishSession` once the last block has finished.
   * Defaults to true to preserve the single-trial contract.
   */
  readonly isLastInSession?: () => boolean;
}

const PREVIEW_CREDENTIAL: EntryCredential = {
  entry_code: 'PREVIEW-ONLY',
  observed_device_class: 'unknown',
  observed_participation_mode: 'unknown',
  client_versions: {
    contract_version: CONTRACT_VERSION,
    client_version: CLIENT_VERSION,
    material_version: '0.3.0',
    protocol_version: 'unreleased',
  },
};

export class ImmersiveRun {
  stage: RunStage = 'prediction';
  session!: Session;
  trial!: PublicTrial;
  independent = '';
  final = '';
  confidence: number | null = null;
  source: 'human' | 'ai' | null = null;
  advice: RevealedAdviceBlock | null = null;
  feedback: TrialFeedback | null = null;
  practicePoints = 0;
  readonly feedbacks = new Map<string, TrialFeedback>();
  sequence = 0;
  chatCompleted = false;
  restored = false;
  completed = false;
  readonly audit: AuditRecord[] = [];
  private readonly records = new Map<string, { event: EventEnvelope; confirmed: boolean }>();
  private clock = performance.now();
  /**
   * minimax (2026-09-23): `trialId` is mutable so the RunOrchestrator can
   * swap trials in-place between blocks. The legacy single-trial flow
   * still passes a fixed trialId at construction.
   */
  trialId: string;
  /**
   * minimax (2026-09-23): `hooks` is exposed so the RunOrchestrator can
   * layer `isLastInSession` onto a Run that was constructed by the
   * bootstrap with other hooks already attached (e.g. `beforeCompletion`).
   * Reads as before; the orchestrator mutates it via direct assignment.
   */
  hooks: RunHooks;
  constructor(
    readonly adapter: ExperimentAdapter,
    trialId: string,
    hooks: RunHooks = {},
  ) {
    this.trialId = trialId;
    this.hooks = hooks;
  }

  async initialize(consent?: { version: string; acceptedAt: string }): Promise<void> {
    this.session = await this.adapter.sessionService.openSession(
      this.hooks.credential ?? PREVIEW_CREDENTIAL,
    );
    if (this.hooks.snapshot) this.restoreSnapshot(this.hooks.snapshot);
    if (consent)
      await this.save('consent_recorded', { version: consent.version }, consent.acceptedAt);
    this.trial = publicTrialSchema.parse(
      await this.adapter.trialService.loadTrial(this.session, this.trialId),
    ) as PublicTrial;
    if (this.trial.advice_timing === 'before_choice' && !this.source) this.stage = 'source';
    this.clock = performance.now();
    // After a reload the advice may already be revealed server-side; refetch
    // the revealed block so the final-stage copy stays accurate.
    if (this.restored && this.source === 'ai' && !this.advice) {
      this.advice = await this.adapter.trialService.loadAdvice(this.session, this.trialId);
    }
    this.note('opened', { ui_version: 'atelier-2', self_advice: false, restored: this.restored });
  }

  /**
   * minimax (2026-09-23): swap this Run to a different trialId without
   * re-opening the session. Resets every per-trial variable so the state
   * machine starts at `prediction` again, then loads the new trial from
   * the adapter. Used by RunOrchestrator between trials.
   */
  async swapTrial(newTrialId: string): Promise<void> {
    if (!this.session) throw new Error('请先初始化会话');
    const nextTrial = publicTrialSchema.parse(
      await this.adapter.trialService.loadTrial(this.session, newTrialId),
    ) as PublicTrial;
    this.trialId = newTrialId;
    this.stage = 'prediction';
    this.independent = '';
    this.final = '';
    this.confidence = null;
    this.source = null;
    this.advice = null;
    this.feedback = null;
    this.chatCompleted = false;
    this.restored = false;
    // Preserve session and earlier trial records; only visible trial state resets.
    this.trial = nextTrial;
    this.restoreSnapshot({
      session: this.session,
      events: this.savedEvents(),
      completed: this.completed,
    });
    if (this.source === 'ai')
      this.advice = await this.adapter.trialService.loadAdvice(this.session, this.trialId);
    if ((this.stage as RunStage) === 'feedback') await this.resumeFeedback();
    this.clock = performance.now();
    this.note('opened', {
      ui_version: 'atelier-2',
      self_advice: false,
      restored: false,
      trial_id: this.trialId,
      block_id: this.trial.block_id,
      block_kind: this.trial.block_kind,
    });
  }

  /** Restore server-confirmed events: locked answers, sequence and stage. */
  private restoreSnapshot(snapshot: RestoredSnapshot): void {
    if (snapshot.session.session_id !== this.session.session_id) return;
    const confirmed = snapshot.events
      .map((e) => parseEventEnvelope(e))
      .filter((e) => e.session_id === this.session.session_id)
      .sort((a, b) => a.sequence_no - b.sequence_no);
    for (const event of confirmed) {
      this.records.set(this.eventKey(event.event_type, event.payload, event.trial_id), {
        event,
        confirmed: true,
      });
      this.sequence = Math.max(this.sequence, event.sequence_no + 1);
    }
    if (confirmed.length === 0) return;
    this.restored = true;
    this.completed = snapshot.completed === true;

    const prediction = this.records.get(this.eventKey('prediction_submitted'))?.event;
    if (prediction?.event_type === 'prediction_submitted')
      this.independent = prediction.payload.machine_id;
    const confidence = this.records.get(this.eventKey('confidence_submitted'))?.event;
    if (confidence?.event_type === 'confidence_submitted')
      this.confidence = confidence.payload.confidence_percent;
    const practice = this.records.get('practice_completed')?.event;
    if (practice?.event_type === 'practice_completed')
      this.practicePoints = practice.payload.total_points;
    const source = this.records.get(this.eventKey('source_selected'))?.event;
    if (
      source?.event_type === 'source_selected' &&
      (source.payload.source === 'human' || source.payload.source === 'ai')
    )
      this.source = source.payload.source;
    const final = this.records.get(this.eventKey('final_prediction_submitted'))?.event;
    if (final?.event_type === 'final_prediction_submitted') this.final = final.payload.machine_id;

    const hasConfidence = this.records.has(this.eventKey('confidence_submitted'));
    const adviceRevealed = this.records.has(this.eventKey('advice_revealed'));
    const feedbackPresented = this.records.has(this.eventKey('feedback_presented'));

    const first = isAiFirstOrder(this.session.experiment_plan?.version) &&
      this.session.experiment_plan?.modules.some((m) => m.kind === 'trials' &&
        m.block.block_kind === 'formal' && trialIds(m.block).includes(this.trialId));
    if (first && !this.source) {
      this.stage = 'source';
    } else if (first && !adviceRevealed) {
      this.stage = 'chat';
      this.chatCompleted = false;
    } else if (!prediction || !hasConfidence) {
      // Partial prediction retries the SAME original choice (save() is
      // idempotent per event_id); stage stays open for the missing half.
      this.stage = 'prediction';
    } else if (!this.source) {
      this.stage = 'source';
    } else if (this.source === 'ai' && !adviceRevealed) {
      this.stage = 'chat';
      this.chatCompleted = false;
    } else if (!final) {
      this.chatCompleted = this.source === 'ai';
      this.stage = 'final';
    } else if (!feedbackPresented) {
      this.stage = 'ready';
    } else {
      this.chatCompleted = this.source === 'ai';
      this.stage = 'feedback';
    }
  }

  /** Re-adopt previously delivered audit records (e.g. after a reload). */
  restoreAudit(records: ReadonlyArray<unknown>): number {
    const known = new Set(this.audit.map((r) => r.id));
    let added = 0;
    for (const raw of records) {
      if (typeof raw !== 'object' || raw === null) continue;
      const candidate = raw as Partial<AuditRecord>;
      if (
        typeof candidate.id !== 'string' ||
        typeof candidate.type !== 'string' ||
        typeof candidate.at_ms !== 'number' ||
        known.has(candidate.id)
      )
        continue;
      known.add(candidate.id);
      this.audit.push({
        id: candidate.id,
        type: candidate.type,
        at_ms: candidate.at_ms,
        data: candidate.data ?? null,
      });
      added += 1;
    }
    return added;
  }

  note(type: string, data: unknown = null): void {
    const record = {
      // New presentation gets a new ID; retries reuse the queued record.
      id: randomId(),
      type,
      at_ms: Math.round(performance.now()),
      data: this.session?.experiment_plan
        ? {
            ...(data !== null && typeof data === 'object' && !Array.isArray(data)
              ? data
              : { value: data }),
            trial_id: this.trialId,
            block_id: this.trial?.block_id ?? null,
          }
        : data,
    };
    this.hooks.onAudit?.(record);
    this.audit.push(record);
  }
  private move(stage: RunStage): void {
    this.stage = stage;
    this.clock = performance.now();
  }
  private eventKey(type: string, payload?: unknown, trialId = this.trialId): string {
    if (
      type === 'questionnaire_block_submitted' ||
      type === 'block_intro_presented' ||
      type === 'block_completed'
    ) {
      const blockId = (payload as { block_id?: unknown } | null)?.block_id;
      if (typeof blockId !== 'string' || blockId.length === 0)
        throw new Error('问卷区块缺少 block_id');
      return `${type}:${blockId}`;
    }
    // minimax (2026-09-23): trial-level event keys include the current
    // trial_id so the per-trial idempotency map does not collide when the
    // orchestrator swaps to a new trial between blocks.
    if (
      type === 'prediction_submitted' ||
      type === 'confidence_submitted' ||
      type === 'source_selected' ||
      type === 'advice_revealed' ||
      type === 'final_prediction_submitted' ||
      type === 'feedback_presented'
    ) {
      return `${trialId}:${type}`;
    }
    return type;
  }
  savedEvents(): EventEnvelope[] {
    return [...this.records.values()]
      .filter((r) => r.confirmed)
      .map((r) => r.event)
      .sort((a, b) => a.sequence_no - b.sequence_no);
  }
  async submitBlockEvent(
    type: 'block_intro_presented' | 'block_completed',
    payload: unknown,
  ): Promise<void> {
    await this.save(type, payload);
  }
  hasFeedback(): boolean {
    return this.records.get(this.eventKey('feedback_presented'))?.confirmed === true;
  }
  async hydrateFeedbacks(): Promise<void> {
    for (const e of this.savedEvents())
      if (e.event_type === 'feedback_presented' && e.trial_id && !this.feedbacks.has(e.trial_id)) {
        this.feedbacks.set(
          e.trial_id,
          await this.adapter.trialService.getFeedback(this.session, e.trial_id),
        );
      }
  }
  points(excluded: boolean): number {
    const plan = this.session.experiment_plan;
    if (!plan) return this.practicePoints + (this.feedback?.points_awarded ?? 0);
    const ids = new Set(
      plan.modules.flatMap((m) =>
        m.kind === 'trials' && m.block.scores_excluded_from_formal === excluded
          ? Array.from({ length: m.block.total_trials }, (_, i) => m.block.block_id + '-trial-' + i)
          : [],
      ),
    );
    return [...this.feedbacks.values()]
      .filter((f) => ids.has(f.trial_id))
      .reduce((n, f) => n + f.points_awarded, 0);
  }
  hasQuestionnaireBlock(blockId: string): boolean {
    return this.records.get(`questionnaire_block_submitted:${blockId}`)?.confirmed === true;
  }
  hasPractice(): boolean {
    return this.records.get('practice_completed')?.confirmed === true;
  }
  async submitPractice(payload: EventPayloadMap['practice_completed']): Promise<void> {
    await this.save('practice_completed', payload);
    this.practicePoints = payload.total_points;
  }
  private selection(id: string): {
    machine_id: string;
    display_position: 'left' | 'center' | 'right';
  } {
    const machine = this.trial.machines.find((m) => m.machine_id === id);
    if (!machine) throw new Error('请选择一台机器');
    return { machine_id: id, display_position: machine.display_position };
  }
  private async save(type: string, payload: unknown, timestamp?: string): Promise<void> {
    const key = this.eventKey(type, payload);
    let record = this.records.get(key);
    if (record?.confirmed) return;
    if (!record) {
      record = {
        confirmed: false,
        event: parseEventEnvelope({
          schema_version: '0.3.0',
          contract_version: CONTRACT_VERSION,
          client_version: CLIENT_VERSION,
          material_version: this.session.material_version,
          protocol_version: this.session.protocol_version,
          session_id: this.session.session_id,
          participant_id: this.session.participant_id,
          event_id: randomId(),
          sequence_no: this.sequence,
          phase:
            type === 'consent_recorded'
              ? 'consent'
              : type === 'practice_completed'
                ? 'practice'
                : type === 'questionnaire_block_submitted'
                  ? (payload as EventPayloadMap['questionnaire_block_submitted']).position === 'pre'
                    ? 'profile'
                    : (payload as EventPayloadMap['questionnaire_block_submitted']).position ===
                        'mid'
                      ? 'main'
                      : 'finalizing'
                  : // minimax (2026-09-23): route the trial-level `phase` field
                    // by `block_kind`. test → practice; formal → main. Falls
                    // back to 'main' when the trial has no block_kind (e.g.
                    // legacy preview-trial).
                    type === 'session_completion_requested' && this.session.experiment_plan
                    ? 'finalizing'
                    : type === 'block_intro_presented'
                      ? 'practice'
                      : type === 'block_completed'
                        ? 'finalizing'
                        : this.trial?.block_kind === 'test'
                          ? 'practice'
                          : 'main',
          event_type: type,
          client_timestamp: timestamp ?? new Date().toISOString(),
          elapsed_ms: Math.round(performance.now() - this.clock),
          ...([
            'session_completion_requested',
            'consent_recorded',
            'practice_completed',
            'questionnaire_block_submitted',
            'block_intro_presented',
            'block_completed',
          ].includes(type)
            ? {}
            : { trial_id: this.trialId }),
          payload,
        }),
      };
      this.records.set(key, record);
    }
    const receipt = saveReceiptSchema.parse(
      await this.adapter.resultStore.saveEvents(this.session, [record.event]),
    );
    if (!receipt.acknowledged_event_ids.includes(record.event.event_id))
      throw new Error(receipt.rejected_events[0]?.reason_message ?? '记录尚未确认，请重试');
    record.confirmed = true;
    this.sequence += 1;
    this.hooks.onReceipt?.(receipt);
  }
  async submitQuestionnaireBlock(
    payload: EventPayloadMap['questionnaire_block_submitted'],
  ): Promise<void> {
    await this.save('questionnaire_block_submitted', payload);
  }
  /** Save the irrevocable choice before requesting confidence. No outcome is available yet. */
  async lockAtPull(path: readonly string[]): Promise<void> {
    const id = path.at(-1);
    if (this.session.experiment_plan?.version !== INLINE_AI_PLAN || this.stage !== 'prediction' ||
        !id || (this.independent && this.independent !== id)) throw new Error('无法更改拉杆时已锁定的机器。');
    const selection = this.selection(id);
    this.independent = id;
    await this.save('prediction_submitted', { ...selection, choice_path: [...path] });
  }
  async predict(id: string, confidence: number | null): Promise<void> {
    if (this.stage !== 'prediction') throw new Error(
      this.trial?.advice_timing === 'before_choice' ? '请先看完 AI 建议，每轮只提交一次初选。' : '独立预测已经锁定',
    );
    if (this.session.experiment_plan?.version === INLINE_AI_PLAN && this.independent !== id)
      throw new Error('请先拉杆锁定所选机器。');
    const value = this.confidence ?? confidence;
    if (value === null || !Number.isFinite(value)) throw new Error('请先评估本轮预测的把握');
    this.independent ||= id;
    this.confidence = value;
    await this.save('prediction_submitted', this.selection(this.independent));
    await this.save('confidence_submitted', { confidence_percent: value });
    this.move(this.trial.advice_timing === 'before_choice' ? 'final' : 'source');
  }
  /** A lever pull is the choice itself. Do not invent confidence or source-choice responses. */
  async prepareContinuousPractice(id: string): Promise<TrialFeedback> {
    const block = this.session.experiment_plan?.modules.find(
      (m) => m.kind === 'trials' && m.block.block_id === this.trial.block_id,
    );
    if (
      block?.kind !== 'trials' ||
      block.block.block_kind !== 'test' ||
      !block.block.continuous_practice
    )
      throw new Error('当前不是连续试玩环节');
    this.independent ||= id;
    if (id !== this.independent)
      throw new Error(`上次操作尚未确认，请重试机器 ${this.independent}`);
    await this.save('prediction_submitted', this.selection(this.independent));
    this.final ||= this.independent;
    await this.save('final_prediction_submitted', {
      ...this.selection(this.final),
      changed_after_advice: false,
    });
    this.move('ready');
    return this.startDraw();
  }
  async chooseSource(source: 'human' | 'ai'): Promise<void> {
    if (this.stage !== 'source') throw new Error('请先确认独立预测');
    this.source ??= source;
    await this.save('source_selected', { source: this.source });
    if (this.source === 'ai') {
      this.advice = await this.adapter.trialService.loadAdvice(this.session, this.trialId);
      this.move('chat');
    } else this.move('final');
  }
  // The AI-first orb reviews this trial's existing advice without reopening the decision.
  get canReviewAdvice(): boolean {
    return this.session.experiment_plan?.version === INLINE_AI_PLAN &&
      (this.stage === 'chat' || this.stage === 'prediction') &&
      this.source === 'ai' && !!this.advice && !this.independent && !this.final;
  }
  async authorizeChat(request: ChatRequest): Promise<RevealedAdviceBlock> {
    if (
      this.source !== 'ai' ||
      (this.stage !== 'chat' && !this.canReviewAdvice) ||
      !this.advice ||
      request.session_id !== this.session.session_id ||
      request.trial_id !== this.trialId ||
      request.advice_id !== this.advice.advice_id ||
      request.source_choice !== 'ai'
    )
      throw new Error('本阶段不可请求 AI 建议');
    if (
      request.client_versions.contract_version !== CONTRACT_VERSION ||
      request.client_versions.client_version !== CLIENT_VERSION ||
      request.client_versions.material_version !== this.session.material_version ||
      request.client_versions.protocol_version !== this.session.protocol_version
    )
      throw new Error('聊天版本不一致');
    if (this.canReviewAdvice) return this.advice;
    return this.adapter.trialService.loadAdvice(this.session, this.trialId);
  }
  async markAdvicePresented(): Promise<void> {
    if (this.stage !== 'chat' || !this.advice) throw new Error('建议不可见');
    await this.save('advice_revealed', {
      advice_id: this.advice.advice_id,
      revealed_at_phase: this.trial.phase,
    });
  }
  finishChat(): void {
    if (this.stage !== 'chat' || !this.chatCompleted) throw new Error('请先读完本轮建议');
    this.move(this.trial.advice_timing === 'before_choice' ? 'prediction' : 'final');
  }
  async confirmFinal(id: string): Promise<void> {
    if (this.stage !== 'final') throw new Error('请先完成前面的步骤');
    if (this.session.experiment_plan?.version === INLINE_AI_PLAN && this.independent !== id)
      throw new Error('拉杆后不能更换机器。');
    this.final ||= id;
    await this.save('final_prediction_submitted', {
      ...this.selection(this.final),
      changed_after_advice: this.trial.advice_timing === 'before_choice' ? null : this.final !== this.independent,
    });
    this.move('ready');
  }
  async startDraw(): Promise<TrialFeedback> {
    if (this.stage !== 'ready') throw new Error('请先确认最终预测');
    const result = trialFeedbackSchema.parse(
      await this.adapter.trialService.getFeedback(this.session, this.trialId),
    ) as TrialFeedback;
    this.move('spinning');
    this.note('spin_started');
    return result;
  }
  /** Refetch feedback for an already-persisted final prediction (reload resume). */
  async resumeFeedback(): Promise<TrialFeedback> {
    if (this.stage !== 'ready' && this.stage !== 'feedback' && this.stage !== 'spinning')
      throw new Error('尚未确认最终预测');
    this.feedback ??= trialFeedbackSchema.parse(
      await this.adapter.trialService.getFeedback(this.session, this.trialId),
    ) as TrialFeedback;
    this.feedbacks.set(this.trialId, this.feedback);
    return this.feedback;
  }
  async presentFeedback(result: TrialFeedback): Promise<void> {
    if (this.stage !== 'spinning' && this.stage !== 'feedback') throw new Error('尚未开奖');
    if (result.trial_id !== this.trialId) throw new Error('反馈试次不匹配');
    this.feedback ??= result;
    this.feedbacks.set(this.trialId, this.feedback);
    this.move('feedback');
    await this.save('feedback_presented', { presented_at_ms: Math.round(performance.now()) });
    // minimax (2026-09-23): multi-block gating. When the orchestrator flags
    // this trial as NOT the last one in the session, we stop short of
    // emitting the global completion event and calling finishSession. The
    // orchestrator owns those after the final block completes. Default
    // behaviour (no flag supplied) preserves the single-trial contract.
    const isLast = this.hooks.isLastInSession?.() !== false;
    if (!isLast) return;
    await this.finish();
  }
  async finish(): Promise<void> {
    if (this.completed) return;
    await this.hooks.beforeCompletion?.();
    await this.save('session_completion_requested', { ack_required_event_count: this.sequence });
    // Mandatory records are durable; pending audit must be flushed BEFORE finish.
    if (this.hooks.flushAudit) await this.hooks.flushAudit([...this.audit]);
    const receipt = saveReceiptSchema.parse(
      await this.adapter.sessionService.finishSession(this.session),
    );
    // Receipt gating: a non-completed session never reaches the UI as complete.
    if (receipt.session_status !== 'completed') throw new Error('本轮尚未确认完成');
    this.completed = true;
    this.hooks.onReceipt?.(receipt);
  }
}
