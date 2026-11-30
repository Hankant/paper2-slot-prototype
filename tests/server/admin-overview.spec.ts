// @vitest-environment node
import { expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createCollectionServer } from '../../server/app.js';
import { createExperimentPlan } from '../../src/domain/experiment-plan.js';
import { CLIENT_VERSION, CONTRACT_VERSION } from '../../src/contracts/protocol-versions.js';
import { COLLECTION_MATERIAL } from '../../src/domain/collection-materials.js';

function extractCookie(response: Response): string {
  const raw = response.headers.get('set-cookie') ?? '';
  return raw.split(';')[0] ?? '';
}

it('tracks connected devices, deduplicates tabs, handles offline transitions, and aggregates collected data', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'paper2-overview-'));
  const server = createCollectionServer({
    databasePath: path.join(directory, 'test.sqlite'),
    entryCode: 'TEST-OVERVIEW',
    adminToken: 'synthetic-overview-admin-token',
    experimentPlan: createExperimentPlan(1, 1),
    presenceTimeoutMs: 400,
  });
  await new Promise<void>((resolve) => server.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + (server.server.address() as { port: number }).port;
  const adminHeaders = {
    Authorization: 'Bearer synthetic-overview-admin-token',
    connection: 'close',
  };

  try {
    // 1. Unauthorized overview access is rejected.
    expect((await fetch(`${base}/api/admin/overview`)).status).toBe(401);

    // 2. Device A opens two tabs on the entry screen (should count as 1 online device, 2 active tabs).
    for (const tabId of ['tab-1', 'tab-2']) {
      const res = await fetch(`${base}/api/presence`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) MicroMessenger/8.0',
        },
        body: JSON.stringify({
          device_id: 'dev-mobile-1',
          tab_id: tabId,
          device_class: 'mobile',
          stage: 'entry',
          stage_label: '入场 / 知情同意',
        }),
      });
      expect(res.status).toBe(200);
    }

    // 3. Device B creates a session on desktop without prior presence, then sends presence with real device_id.
    const nowIso = new Date().toISOString();
    const sessionRes = await fetch(`${base}/api/session`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0.0.0',
      },
      body: JSON.stringify({
        credential: {
          entry_code: 'TEST-OVERVIEW',
          observed_participation_mode: 'on_site',
          observed_device_class: 'desktop',
          client_versions: {
            contract_version: CONTRACT_VERSION,
            client_version: CLIENT_VERSION,
            material_version: '0.3.0',
            protocol_version: 'unreleased',
          },
        },
        entry: {
          consent_version: COLLECTION_MATERIAL.consentVersion,
          instructions_version: COLLECTION_MATERIAL.instructionsVersion,
          accepted_at: nowIso,
          started_at: nowIso,
        },
      }),
    });
    expect(sessionRes.status).toBe(200);
    const cookieB = extractCookie(sessionRes);
    const snapB = (await sessionRes.json()) as { session: { session_id: string } };

    // Before presence migration, synthetic device + mobile device = 2 online devices.
    const midOverview = await (
      await fetch(`${base}/api/admin/overview`, { headers: adminHeaders })
    ).json();
    expect(midOverview.devices.online_count).toBe(2);
    expect(midOverview.devices.in_entry_count).toBe(1);
    expect(midOverview.devices.in_experiment_count).toBe(1);

    // Device B sends presence with its real device_id; synthetic entry should merge (still 2 devices, not 3).
    const presenceB = await fetch(`${base}/api/presence`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: cookieB,
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0.0.0',
      },
      body: JSON.stringify({
        device_id: 'dev-desktop-1',
        tab_id: 'tab-b1',
        device_class: 'desktop',
        stage: 'formal',
        stage_label: '正式任务 第 1/1 轮',
      }),
    });
    expect(presenceB.status).toBe(200);

    const overview1 = await (
      await fetch(`${base}/api/admin/overview`, { headers: adminHeaders })
    ).json();
    expect(overview1.devices.online_count).toBe(2);
    expect(overview1.devices.total_seen_count).toBe(2);
    expect(overview1.devices.by_device_class.mobile).toBe(1);
    expect(overview1.devices.by_device_class.desktop).toBe(1);
    const mobileRec = overview1.devices.list.find(
      (d: { device_id: string }) => d.device_id === 'dev-mobile-1',
    );
    expect(mobileRec.active_tabs).toBe(2);
    expect(mobileRec.user_agent_summary).toBe('iOS · 微信');
    const desktopRec = overview1.devices.list.find(
      (d: { device_id: string }) => d.device_id === 'dev-desktop-1',
    );
    expect(desktopRec.session_id).toBe(snapB.session.session_id);
    expect(desktopRec.stage_label).toBe('正式任务 第 1/1 轮');

    // Data summary checks.
    expect(overview1.data_summary.total_sessions).toBe(1);
    expect(overview1.data_summary.completed_sessions).toBe(0);
    expect(overview1.data_summary.in_progress_sessions).toBe(1);
    expect(overview1.data_summary.active_in_progress_sessions).toBe(1);
    expect(overview1.data_summary.by_participation_mode.on_site).toBe(1);
    expect(overview1.data_summary.by_device_class.desktop).toBe(1);

    // 4. Device A closes tab-1 (still 1 tab left -> online), then closes tab-2 (-> offline).
    await fetch(`${base}/api/presence`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({
        device_id: 'dev-mobile-1',
        tab_id: 'tab-1',
        leaving: true,
      }),
    });
    const afterOneTabClosed = await (
      await fetch(`${base}/api/admin/overview`, { headers: adminHeaders })
    ).json();
    expect(afterOneTabClosed.devices.online_count).toBe(2);

    await fetch(`${base}/api/presence`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({
        device_id: 'dev-mobile-1',
        tab_id: 'tab-2',
        leaving: true,
      }),
    });
    const afterAllTabsClosed = await (
      await fetch(`${base}/api/admin/overview`, { headers: adminHeaders })
    ).json();
    expect(afterAllTabsClosed.devices.online_count).toBe(1);
    expect(afterAllTabsClosed.devices.total_seen_count).toBe(2);

    // 5. Wait past presenceTimeoutMs: remaining device becomes offline.
    await new Promise((resolve) => setTimeout(resolve, 460));
    const afterTimeout = await (
      await fetch(`${base}/api/admin/overview`, { headers: adminHeaders })
    ).json();
    expect(afterTimeout.devices.online_count).toBe(0);
    expect(afterTimeout.devices.total_seen_count).toBe(2);
    expect(afterTimeout.data_summary.active_in_progress_sessions).toBe(0);

    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
    const db = new DatabaseSync(path.join(directory, 'test.sqlite'));
    const closedAt = new Date().toISOString();
    try {
      expect(db.prepare('UPDATE sessions SET closed_at=? WHERE session_id=?').run(
        closedAt,
        snapB.session.session_id,
      ).changes).toBe(1);
    } finally {
      db.close();
    }
    const revoked = await fetch(`${base}/api/session`, { headers: { cookie: cookieB } });
    expect(revoked.status).toBe(401);
    const closed = await (
      await fetch(`${base}/api/admin/overview`, { headers: adminHeaders })
    ).json();
    expect(closed.data_summary.in_progress_sessions).toBe(0);
    expect(closed.sessions).toMatchObject([
      { session_id: snapB.session.session_id, closed_at: closedAt, current_stage: '已关闭' },
    ]);
    const exportResult = await (
      await fetch(`${base}/api/admin/export`, { headers: adminHeaders })
    ).json();
    expect(exportResult.sessions[0]).toMatchObject({
      session: { session_id: snapB.session.session_id },
      closed_at: closedAt,
      completed: false,
    });
  } finally {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
