import { describe, expect, it } from 'vitest';
import { createOneTrialPreview } from '../../src/adapters/local-demo/one-trial-preview.js';
import { ImmersiveRun } from '../../src/experiment/immersive-run.js';
import { RunOrchestrator } from '../../src/experiment/run-orchestrator.js';
import { ENTRY_MATERIAL } from '../../src/domain/entry-materials.js';
import {
  TEST_PREVIEW_PRESETS,
  buildPreviewSteps,
  fastForwardToStep,
} from '../../src/domain/test-preview-jump.js';

describe('test-preview-jump', () => {
  for (const preset of TEST_PREVIEW_PRESETS) {
    it(`fast-forwards cleanly across all key milestones for ${preset.id}`, async () => {
      const plan = preset.createPlan();
      const steps = buildPreviewSteps(plan, 0);
      expect(steps[0]?.id).toBe('entry');
      expect(steps.at(-1)?.id).toBe('completed');
      expect(steps.some((s) => s.id === 'trial:formal:0')).toBe(true);
      expect(steps.some((s) => s.id === 'trial:formal:4')).toBe(true);
      expect(steps.some((s) => s.id === 'q:mid-flc')).toBe(true);

      for (const target of [
        'q:pre-comprehension',
        'trial:formal:0',
        'trial:formal:4',
        'q:mid-flc',
        'completed',
      ]) {
        const adapter = createOneTrialPreview({
          adviceForSelf: false,
          requireConsentVersion: ENTRY_MATERIAL.consentVersion,
          plan,
          privateSeed: 'test-preview-unit:0,0,0',
          seedSession: { questionnaire_validation_version: '1.0.0' },
        });
        const firstTrials = plan.modules.find((m) => m.kind === 'trials');
        if (firstTrials?.kind !== 'trials') throw new Error('missing trials');
        const run = new ImmersiveRun(adapter, `${firstTrials.block.block_id}-trial-0`, {
          isLastInSession: () => false,
        });
        await run.initialize({
          version: ENTRY_MATERIAL.consentVersion,
          acceptedAt: new Date().toISOString(),
        });

        await fastForwardToStep(run, plan, target);
        const orchestrator = new RunOrchestrator(run, plan);

        if (target === 'completed') {
          expect(orchestrator.nextModule()).toBeUndefined();
          await run.finish();
          expect(run.completed).toBe(true);
        } else if (target === 'q:pre-comprehension') {
          const next = orchestrator.nextModule();
          expect(next?.kind).toBe('questionnaire');
          expect(run.hasQuestionnaireBlock('pre-mps')).toBe(true);
          expect(run.hasQuestionnaireBlock('pre-comprehension')).toBe(false);
        } else if (target === 'q:mid-flc') {
          const next = orchestrator.nextModule();
          expect(next?.kind).toBe('questionnaire');
          expect(run.hasQuestionnaireBlock('mid-flc')).toBe(false);
          expect(run.hasQuestionnaireBlock('mid-performance-beliefs')).toBe(true);
        } else if (target.startsWith('trial:formal:')) {
          const next = orchestrator.nextModule();
          expect(next?.kind).toBe('trials');
          if (next?.kind === 'trials') {
            const expectedIdx = Number(target.split(':')[2]);
            expect(orchestrator.currentTrialId(next.block)).toBe(`formal-trial-${expectedIdx}`);
          }
        }
      }
    });
  }
});
