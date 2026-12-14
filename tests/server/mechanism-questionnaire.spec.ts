// @vitest-environment node
import { expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCollectionServer } from '../../server/app.js';
import { createRemoteAdapter } from '../../src/adapters/http/remote-adapter.js';
import {
  createExperimentPlan,
  createHistoricalSplitPlan,
  createAiFirstPlan,
  createInlineAiPlan,
  createSelfFirstPlan,
  createMechanismExperimentPlan,
} from '../../src/domain/experiment-plan.js';
import { getQuestionnaireInstrument } from '../../src/domain/questionnaire-instrument-demo.js';
import type { QuestionnaireBlockPayload } from '../../src/domain/questionnaire.js';
import { ImmersiveRun } from '../../src/experiment/immersive-run.js';
import { RunOrchestrator } from '../../src/experiment/run-orchestrator.js';
import { COLLECTION_MATERIAL } from '../../src/domain/collection-materials.js';
import { CONTRACT_VERSION, CLIENT_VERSION, type EntryCredential } from '@contracts';
import { syntheticResponses } from '../helpers/synthetic-questionnaire.js';

it.each(['inline-ai', 'ai-first', 'self-first', 'three-ai-versions', 'mechanism', 'legacy', 'legacy-0.1.0'] as const)(
  'persists %s questionnaires through SQLite restart with frozen material and correct timing',
  async (version) => {
    const folder = mkdtempSync(path.join(tmpdir(), 'paper2-questionnaire-'));
    const inline = version === 'inline-ai';
    const before = inline || version === 'ai-first';
    const configured =
      inline ? createInlineAiPlan() : version === 'ai-first' ? createAiFirstPlan() : version === 'self-first' ? createSelfFirstPlan() : version === 'three-ai-versions'
        ? createMechanismExperimentPlan(1, 12)
        : version === 'mechanism'
          ? createHistoricalSplitPlan(1, 2)
          : createExperimentPlan(1, 2);
    if (version === 'legacy-0.1.0')
      for (const m of configured.modules)
        if (m.kind === 'questionnaire') m.instrument_version = 'demo-questionnaire-0.1.0';
    const options = {
      databasePath: path.join(folder, 'test.sqlite'),
      entryCode: 'SYNTHETIC-QUESTIONNAIRE',
      adminToken: 'synthetic-only-admin-token',
      experimentPlan: configured,
    };
    let server = createCollectionServer(options);
    let base = '',
      cookie = '';
    const listen = async () => {
      await new Promise<void>((r) => server.server.listen(0, '127.0.0.1', r));
      base = 'http://127.0.0.1:' + (server.server.address() as { port: number }).port;
    };
    await listen();
    const fetchImpl: typeof fetch = async (input, init) => {
      const response = await fetch(base + String(input), {
        ...init,
        headers: { ...init?.headers, connection: 'close', ...(cookie ? { cookie } : {}) },
      });
      if (response.headers.get('set-cookie'))
        cookie = response.headers.get('set-cookie')!.split(';')[0]!;
      return response;
    };
    const credential: EntryCredential = {
      entry_code: options.entryCode,
      observed_participation_mode: 'remote',
      observed_device_class: 'mobile',
      client_versions: {
        contract_version: CONTRACT_VERSION,
        client_version: CLIENT_VERSION,
        material_version: '0.3.0',
        protocol_version: 'unreleased',
      },
    };
    const entry = {
      consent_version: COLLECTION_MATERIAL.consentVersion,
      instructions_version: COLLECTION_MATERIAL.instructionsVersion,
      accepted_at: new Date().toISOString(),
      started_at: new Date().toISOString(),
    };
    let adapter = createRemoteAdapter({ fetchImpl, storage: null, entry });
    let run = new ImmersiveRun(adapter, 'practice-trial-0', { credential });
    try {
      await run.initialize({ version: entry.consent_version, acceptedAt: entry.accepted_at });
      const plan = run.session.experiment_plan!;
      let flow = new RunOrchestrator(run, plan);
      let restarted = false;
      for (const module of plan.modules) {
        if (module.kind === 'questionnaire') {
          const instrument = getQuestionnaireInstrument(module.instrument_version);
          for (const id of module.block_ids) {
            const block = instrument.blocks.find((b) => b.id === id)!;
            const payload: QuestionnaireBlockPayload = {
              block_id: id,
              position: block.position,
              instrument_version: instrument.version,
              wording_profile: instrument.wordingProfile,
              item_order: block.questions.map((q) => q.id),
              responses: syntheticResponses(block, '没有'),
            };
            await run.submitQuestionnaireBlock(payload);
            if (
              !restarted &&
              id === (version === 'three-ai-versions' || before || version === 'self-first'
                ? 'pre-comprehension'
                : version === 'mechanism'
                  ? 'mid-performance-beliefs'
                  : 'pre-prior-beliefs')
            ) {
              const before = await adapter.snapshot();
              await server.close();
              server = createCollectionServer({
                ...options,
                experimentPlan: createHistoricalSplitPlan(1, 6),
              });
              await listen();
              adapter = createRemoteAdapter({ fetchImpl, storage: null });
              const snapshot = await adapter.snapshot();
              expect(snapshot.events).toEqual(before.events);
              expect(snapshot.session.experiment_plan).toEqual(plan);
              run = new ImmersiveRun(adapter, 'practice-trial-0', { credential, snapshot });
              await run.initialize();
              await run.hydrateFeedbacks();
              flow = new RunOrchestrator(run, plan);
              expect(run.hasQuestionnaireBlock(id)).toBe(true);
              restarted = true;
            }
          }
        } else {
          await flow.enter(module.block);
          for (let i = 0; i < module.block.total_trials; i++) {
            if (module.block.continuous_practice) {
              const feedback = await run.prepareContinuousPractice('A');
              await run.presentFeedback(feedback);
              await flow.advance(module.block);
              continue;
            }
            if (!before) await run.predict('A', 60);
            const useAi = before || version === 'self-first' || version === 'mechanism' || version === 'three-ai-versions';
            await run.chooseSource(useAi ? 'ai' : 'human');
            if (useAi) {
              await run.markAdvicePresented();
              run.chatCompleted = true;
              run.finishChat();
            }
            if (before) {
              expect(run.trial.advice_timing).toBe('before_choice');
              if(i===0){
                const snapshot=await adapter.snapshot();
                run=new ImmersiveRun(adapter,run.trialId,{credential,snapshot});
                await run.initialize();
                flow=new RunOrchestrator(run,plan);
              }
              expect(run.stage).toBe('prediction');
              if (inline) {
                await run.lockAtPull(['B','C','A']);
                await expect(run.predict('B', 60)).rejects.toThrow();
                await expect(run.startDraw()).rejects.toThrow();
                await run.predict('A', 60);
                await expect(run.confirmFinal('B')).rejects.toThrow();
              } else await run.predict('B', 60);
            }
            await run.confirmFinal(version === 'self-first' ? 'B' : 'A');
            const feedback = await run.startDraw();
            await run.presentFeedback(feedback);
            await flow.advance(module.block);
          }
        }
      }
      await run.finish();
      const data = await adapter.export();
      expect((await adapter.snapshot()).completed).toBe(true);
      const questionnaires = data.events.filter(
        (e) => e.event_type === 'questionnaire_block_submitted',
      );
      if (before || version === 'self-first') {
        const bundle = await (await fetchImpl('/api/export')).json();
        const formal = bundle.trial_results.filter((t: {block_kind:string})=>t.block_kind === 'formal');
        expect(formal).toHaveLength(8);
        for(const trial of formal) expect(trial).toMatchObject(version === 'self-first' ? {
          advice_timing: 'after_choice', independent: 'A', post_advice_initial: null, final: 'B',
          feedback: {
            independent_correct: trial.feedback.actual_winner_machine_id === 'A',
            final_correct: trial.feedback.actual_winner_machine_id === 'B',
            points_awarded: trial.feedback.actual_winner_machine_id === 'B' ? 10 : 0,
          },
        } : {
          advice_timing:'before_choice', independent:null,post_advice_initial:'B',final:'A',
          feedback:{independent_correct:null,advice_evaluation:{switched_to_advice:null,independent_matches_advice:null}}
        });
        if (inline) for(const trial of formal) expect(trial).toMatchObject({
          choice_path:['B','C','A'],locked_at_pull:'A',confidence_machine_id:'A',
          confidence_timing:'after_pull_before_result',confidence:60
        });
        const csv = await fetch(base + '/api/admin/export?format=csv', {
          headers: { Authorization: 'Bearer ' + options.adminToken },
        });
        const contents = await csv.text();
        expect(contents).toContain(before ? 'before_choice' : 'after_choice');
        if (inline) expect(contents).toContain('B>C>A');
      } else if (version === 'three-ai-versions') {
        const response = await fetchImpl('/api/export');
        const bundle = await response.json();
        const formal = bundle.trial_results.filter((t: { block_kind: string }) => t.block_kind === 'formal');
        expect(formal).toHaveLength(12);
        for (const [index, [label, rate]] of [
          ['DeepSeek V4.0', 0.39],
          ['DeepSeek V4.1 Flash', 0.52],
          ['DeepSeek V4.1 Pro', 0.61],
        ].entries()) {
          const segment = formal.slice(index * 4, (index + 1) * 4);
          expect(segment).toMatchObject(
            [1, 2, 3, 4].map((round) => ({
              ai_version: label,
              ai_version_round: round,
              condition_assignment: { ai_hit_rate: rate, human_average_hit_rate: 0.46 },
            })),
          );
          expect(segment.filter((t: typeof segment[number]) => t.feedback.advice_actual_hit)).toHaveLength(2);
          for (const trial of segment) {
            const expectedHit = trial.feedback.actual_winner_machine_id === 'A';
            expect(trial.feedback.final_correct).toBe(expectedHit);
            expect(trial.feedback.points_awarded).toBe(expectedHit ? 10 : 0);
          }
        }
        expect(questionnaires.flatMap((e) => e.payload.responses)).toHaveLength(40);
        const csv = await fetch(base + '/api/admin/export?format=csv', {
          headers: { Authorization: 'Bearer ' + options.adminToken },
        });
        expect(await csv.text()).toContain('DeepSeek V4.1 Flash');
      } else if (version === 'mechanism') {
        const formalFeedbacks = data.feedbacks.filter((f) => f.trial_id.startsWith('formal'));
        expect(formalFeedbacks.filter((f) => f.advice_evaluation?.advice_correct)).toHaveLength(1);
        expect(questionnaires.flatMap((e) => e.payload.responses)).toHaveLength(41); // 35 new + 6 existing baseline/comprehension
        expect(questionnaires.filter((e) => e.payload.position === 'mid')).toHaveLength(3);
        expect(
          questionnaires
            .filter((e) => e.payload.position === 'mid')
            .every((e) => e.phase === 'main'),
        ).toBe(true);
        const flc = questionnaires.find((e) => e.payload.block_id === 'mid-flc')!;
        expect(flc.payload.responses.every((r) => r.value === 'not_applicable' && !r.skipped)).toBe(
          true,
        );
        const first = data.events.findIndex(
          (e) => e.event_type === 'block_completed' && e.payload.block_id === 'formal',
        );
        const followup = data.events.findIndex(
          (e) =>
            e.event_type === 'prediction_submitted' && e.trial_id === 'formal-followup-trial-0',
        );
        for (const q of questionnaires.filter((e) => e.payload.position === 'mid')) {
          const i = data.events.indexOf(q);
          expect(i).toBeGreaterThan(first);
          expect(i).toBeLessThan(followup);
        }
      } else expect(questionnaires).toHaveLength(6);
      expect(restarted).toBe(true);
    } finally {
      await server.close();
      rmSync(folder, { recursive: true, force: true });
    }
  },
  20000,
);
