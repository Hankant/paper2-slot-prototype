import type { DeviceClass } from '@contracts';
import { randomId } from '../../uuid.js';

export type PresenceStage =
  | 'entry'
  | 'practice'
  | 'questionnaire'
  | 'formal'
  | 'completed'
  | 'error'
  | 'connected';

export interface PresenceReporter {
  readonly deviceId: string;
  readonly tabId: string;
  setStage(stage: PresenceStage, stageLabel: string): void;
  ping(): void;
  stop(): void;
}

const DEVICE_ID_STORAGE_KEY = 'paper2.collect.device_id.v1';
const HEARTBEAT_INTERVAL_MS = 10_000;

function readOrCreateDeviceId(): string {
  try {
    const existing = globalThis.localStorage?.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length <= 128) return existing;
    const created = `dev-${randomId()}`;
    globalThis.localStorage?.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    try {
      const existing = globalThis.sessionStorage?.getItem(DEVICE_ID_STORAGE_KEY);
      if (existing && existing.length <= 128) return existing;
      const created = `dev-${randomId()}`;
      globalThis.sessionStorage?.setItem(DEVICE_ID_STORAGE_KEY, created);
      return created;
    } catch {
      return `dev-${randomId()}`;
    }
  }
}

export function createPresenceReporter(
  deviceClass: DeviceClass,
  initialStage: PresenceStage = 'entry',
  initialLabel = '入场 / 知情同意',
): PresenceReporter {
  const deviceId = readOrCreateDeviceId();
  const tabId = `tab-${randomId()}`;
  let stage: PresenceStage = initialStage;
  let stageLabel = initialLabel;
  let stopped = false;

  function payload(leaving = false): string {
    return JSON.stringify({
      device_id: deviceId,
      tab_id: tabId,
      device_class: deviceClass,
      stage,
      stage_label: stageLabel,
      ...(leaving ? { leaving: true } : {}),
    });
  }

  function send(leaving = false): void {
    if (stopped && !leaving) return;
    const body = payload(leaving);
    if (leaving && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        navigator.sendBeacon('/api/presence', new Blob([body], { type: 'application/json' }));
        return;
      } catch {
        // fall through to fetch with keepalive
      }
    }
    if (typeof fetch !== 'function') return;
    void fetch('/api/presence', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: leaving,
    }).catch(() => {
      // Presence reporting is best-effort and must never interrupt the participant flow.
    });
  }

  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      send(false);
    }
  };
  const onPageHide = () => {
    send(true);
  };

  send(false);
  const timer = setInterval(() => {
    send(false);
  }, HEARTBEAT_INTERVAL_MS);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide);
  }

  return {
    deviceId,
    tabId,
    setStage(nextStage, nextLabel) {
      const changed = stage !== nextStage || stageLabel !== nextLabel;
      stage = nextStage;
      stageLabel = nextLabel;
      if (changed) send(false);
    },
    ping() {
      send(false);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', onPageHide);
      }
    },
  };
}
