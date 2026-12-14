import { requireElement } from './ui/atelier/dom.js';
import './ui/admin.css';
import { adminConfigSchema, conditionSchema, type AdminConfig } from './domain/admin-config.js';
import { createInlineAiPlan, createSelfFirstPlan, createExperimentPlan, createMechanismExperimentPlan } from './domain/experiment-plan.js';
import { hasScheduledAiVersions, isPairedPlan, AI_FIRST_PLAN, INLINE_AI_PLAN, SELF_FIRST_PLAN } from './contracts/experiment-plan.js';
import { AI_VERSIONS } from './domain/ai-versions.js';
import { randomId } from './uuid.js';

type Catalog = {
  id: string;
  title: string;
  position: 'pre' | 'mid' | 'post';
  instrument_version: string;
};
type ConfigResponse = { revision: number; config: AdminConfig; questionnaire_blocks: Catalog[] };
type Summary = {
  session_id: string;
  sample_type?: 'formal' | 'test' | 'unmarked';
  recruitment_batch?: string;
  condition_id: string;
  configuration_revision: number;
  completed: boolean;
  closed_at?: string | null;
  online?: boolean;
  current_stage?: string;
  ip?: string | null;
  device_class?: string;
  participation_mode?: string;
  completed_trials: number;
  total_trials: number;
  formal_completed_trials?: number;
  formal_total_trials?: number;
  completed_modules: number;
  total_modules: number;
  questionnaire_blocks?: number;
  event_count?: number;
  formal_points: number;
  reward_cny: number | null;
  reward_code: string | null;
  issues: string[];
  created_at: string;
  updated_at: string;
  last_seen_at?: string;
};
type ConnectedDevice = {
  device_id: string;
  online: boolean;
  ip: string;
  device_class: string;
  user_agent_summary: string;
  participation_mode: string | null;
  session_id: string | null;
  condition_id: string | null;
  stage: string;
  stage_label: string;
  progress_text: string;
  completed: boolean;
  active_tabs: number;
  first_seen_at: string;
  last_seen_at: string;
  idle_seconds: number;
};
type OverviewResponse = {
  server: {
    started_at: string;
    now: string;
    uptime_seconds: number;
    contract_version: string;
    active_config_revision: number;
    active_config_name: string;
    online_window_seconds: number;
  };
  devices: {
    online_count: number;
    total_seen_count: number;
    in_entry_count: number;
    in_experiment_count: number;
    completed_online_count: number;
    by_device_class: { desktop: number; mobile: number; tablet: number; unknown: number };
    list: ConnectedDevice[];
  };
  data_summary: {
    total_sessions: number;
    completed_sessions: number;
    valid_completed_sessions: number;
    in_progress_sessions: number;
    active_in_progress_sessions: number;
    stalled_sessions: number;
    issue_sessions: number;
    total_completed_trials: number;
    total_formal_trials: number;
    total_questionnaire_submissions: number;
    total_events: number;
    latest_submission_at: string | null;
    by_condition: {
      condition_id: string;
      total: number;
      completed: number;
      valid_completed: number;
      in_progress: number;
    }[];
    by_participation_mode: { on_site: number; remote: number; other: number };
    by_device_class: { desktop: number; mobile: number; tablet: number; unknown: number };
  };
  sessions: Summary[];
};

const AUTO_REFRESH_MS = 5_000;
const sampleTypeLabels = {
  formal: '正式',
  test: '测试',
  unmarked: '未标记',
};
const root = requireElement<HTMLDivElement>(document, '#admin');
let token = '';
let current: ConfigResponse;
let overview: OverviewResponse | null = null;
let sessions: Summary[] = [];
let deviceFilter: 'online' | 'all' = 'online';
let autoRefreshEnabled = true;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let refreshing = false;

const esc = (value: unknown) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

function deviceClassLabel(value: string | null | undefined): string {
  switch (value) {
    case 'mobile':
      return '手机';
    case 'tablet':
      return '平板';
    case 'desktop':
      return '电脑';
    default:
      return '未知设备';
  }
}

function participationModeLabel(value: string | null | undefined): string {
  switch (value) {
    case 'on_site':
      return '现场';
    case 'remote':
      return '远程';
    default:
      return '未选';
  }
}

function stageBadgeClass(stage: string): string {
  switch (stage) {
    case 'entry':
      return 'stage-entry';
    case 'practice':
      return 'practice';
    case 'questionnaire':
      return 'stage-questionnaire';
    case 'formal':
      return 'stage-formal';
    case 'completed':
      return 'stage-completed';
    case 'error':
      return 'stage-error';
    default:
      return '';
  }
}

function formatClock(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('zh-CN', { hour12: false });
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h} 小时 ${m} 分`;
  if (m > 0) return `${m} 分 ${rem} 秒`;
  return `${rem} 秒`;
}

function formatRelative(seconds: number): string {
  if (seconds < 5) return '刚刚';
  if (seconds < 60) return `${seconds} 秒前`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  return `${h} 小时前`;
}

function stopPolling(): void {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPolling(): void {
  stopPolling();
  if (!token || !autoRefreshEnabled) return;
  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      void refresh(true);
    }
  }, AUTO_REFRESH_MS);
}

document.addEventListener('visibilitychange', () => {
  if (token && autoRefreshEnabled && document.visibilityState === 'visible') {
    void refresh(true);
  }
});

async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(`${response.status}：${message}`);
  }
  return (await response.json()) as T;
}

function notice(message: string, error = false) {
  const el = document.querySelector<HTMLElement>('#admin #notice');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('error', error);
}

function login() {
  stopPolling();
  token = '';
  overview = null;
  sessions = [];
  root.innerHTML =
    '<main><section class="login"><div class="eyebrow">PAPER 2 / RESEARCH CONSOLE</div><h1>实验者控制后台</h1><p>实时查看接入服务器的设备数量与状态、监控已收集实验数据份数，并管理实验流程与导出。</p><form id="login"><label>管理员密钥<input name="token" type="password" autocomplete="off" required></label><div class="toolbar"><button class="primary">进入控制台</button></div></form><p class="hint">密钥仅保留在当前页面内存中，刷新后需要重新输入。请在采集服务器的地址下使用本后台。</p><div id="notice" class="notice" role="status"></div></section></main>';
  requireElement(root, 'form').addEventListener('submit', async (e) => {
    e.preventDefault();
    token = (new FormData(e.target as HTMLFormElement).get('token') as string).trim();
    try {
      current = await request<ConfigResponse>('/api/admin/config');
      render();
      await refresh(false);
      startPolling();
    } catch (error) {
      token = '';
      notice(String(error), true);
    }
  });
}

function normalize() {
  let index = 0;
  for (const module of current.config.plan.modules)
    if (module.kind === 'trials') module.block.block_index = index++;
}

function render() {
  root.innerHTML = `<main>
    <header>
      <div>
        <div class="eyebrow">PAPER 2 / EXPERIMENTER CONTROL CONSOLE</div>
        <h1>实验者控制后台</h1>
        <div class="header-meta" id="server-meta">
          <span class="status-pill"><span class="dot pulse"></span>服务运行中</span>
          <span>正在同步服务器状态…</span>
        </div>
      </div>
      <div class="header-controls">
        <a class="button-link" href="/test.html" target="_blank" rel="noopener">TEST 自由预览 ↗</a>
        <label class="auto-refresh-toggle"><input id="auto-refresh" type="checkbox" ${autoRefreshEnabled ? 'checked' : ''}> 自动刷新 (5s)</label>
        <button id="refresh-top" class="primary">立即刷新</button>
        <button id="logout">退出</button>
      </div>
    </header>
    <div id="notice" class="notice" role="status"></div>

    <section id="overview-section">
      <div class="section-head">
        <h2>01 实时总览：接入设备与数据收集</h2>
        <span class="hint" id="sync-stamp">等待同步…</span>
      </div>
      <div id="kpi-grid" class="kpi-grid"></div>
      <div id="breakdown-grid" class="breakdown-grid"></div>
    </section>

    <section id="devices-section">
      <div class="section-head">
        <h2>02 接入设备实时列表 <span class="badge" id="device-count-badge">在线 0 台</span></h2>
        <div class="pill-switch" role="tablist" aria-label="设备筛选">
          <button id="filter-devices-online" class="${deviceFilter === 'online' ? 'active' : ''}" type="button">仅看在线</button>
          <button id="filter-devices-all" class="${deviceFilter === 'all' ? 'active' : ''}" type="button">全部接入</button>
        </div>
      </div>
      <p class="hint" id="device-hint">统计所有打开实验页（含入场/知情同意）及与服务器交互的独立设备；同一设备多标签自动去重，超时无心跳或关闭页面即显示离线。</p>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>在线状态</th>
              <th>设备与终端</th>
              <th>来源地址 / 方式</th>
              <th>当前阶段</th>
              <th>关联会话与进度</th>
              <th>首次接入 / 最近心跳</th>
            </tr>
          </thead>
          <tbody id="devices-body"><tr><td colspan="6" class="empty-cell">正在加载接入设备…</td></tr></tbody>
        </table>
      </div>
    </section>

    <section id="records-section">
      <h2>03 采集数据明细与导出</h2>
      <div id="metrics" class="metrics"></div>
      <div class="toolbar">
        <label>搜索会话、条件、批次或 IP<input id="search" placeholder="会话 ID / 条件 ID / 批次 / IP"></label>
        <label>状态<select id="status">
          <option value="all">全部会话</option>
          <option value="done">已完成</option>
          <option value="online-active">在线进行中</option>
          <option value="active">全部进行中</option>
          <option value="closed">已关闭</option>
          <option value="issues">待核查</option>
        </select></label>
        <label>样本类型<select id="sample-type">
          <option value="all">全部样本</option>
          <option value="formal">正式</option>
          <option value="test">测试</option>
          <option value="unmarked">未标记</option>
        </select></label>
        <button id="refresh">刷新进度</button>
        <button id="json">导出筛选 JSON</button>
        <button id="csv">导出筛选 CSV</button>
      </div>
      <p class="hint">待核查只作提示，不自动剔除。兑换码用于人工核对，系统不会自动付款。问卷草稿仅保存在参与者浏览器，提交后才计入这里。</p>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>会话 / 版本</th>
              <th>设备 / 方式</th>
              <th>条件</th>
              <th>进度与阶段</th>
              <th>正式积分 / 奖励</th>
              <th>兑换码</th>
              <th>最近活跃</th>
              <th>待核查</th>
            </tr>
          </thead>
          <tbody id="sessions"></tbody>
        </table>
      </div>
    </section>

    <section>
      <h2>04 实验流程配置 <span class="badge" id="revision">版本 ${current.revision}</span></h2>
      <p class="hint">配置发布后仅应用于新进入的会话；已经进入实验的参与者自动保留原配置。</p>
      <label>配置名称<input id="config-name" value="${esc(current.config.name)}" maxlength="100"></label>
      <div id="flow"></div>
      <div class="toolbar">
        <select id="add-kind" aria-label="添加模块">
          <option value="test">试玩任务</option>
          <option value="formal">正式任务</option>
          ${current.questionnaire_blocks.map((b) => `<option value="q:${esc(b.instrument_version)}:${esc(b.id)}">问卷：${esc(b.title)} · ${esc(b.instrument_version)}</option>`).join('')}
        </select>
        <button id="add-module">添加模块</button>
        <button id="load-two-versions">载入随机两版本 8 轮流程（旧版）</button>
        <button id="load-self-first">载入个人先选 · 两版本 8 轮</button>
        <button id="load-ai-first">载入 AI 先建议 · 两版本 8 轮</button>
      </div>
    </section>

    <section>
      <h2>05 条件与奖励配置</h2>
      <p class="hint">多个条件时，新会话以相同概率随机分配，条件与配置版本一并存档。<span id="ai-schedule-hint"></span> 金额留空表示尚未设置兑换比例。</p>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>条件 ID</th>
              <th>AI 档位名称</th>
              <th>人类参考命中率 %</th>
              <th>AI 命中率 %</th>
              <th>答对积分</th>
              <th>元 / 分</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="conditions"></tbody>
        </table>
      </div>
      <div class="toolbar">
        <button id="add-condition">添加条件</button>
        <button id="save" class="primary">发布配置（仅新会话）</button>
        <button id="reload">重新读取已发布配置</button>
      </div>
    </section>
  </main>`;

  requireElement(root, '#logout').addEventListener('click', login);
  requireElement(root, '#refresh-top').addEventListener('click', () => void refresh(false));
  requireElement<HTMLInputElement>(root, '#auto-refresh').addEventListener('change', (e) => {
    autoRefreshEnabled = (e.target as HTMLInputElement).checked;
    if (autoRefreshEnabled) {
      startPolling();
      void refresh(true);
    } else {
      stopPolling();
    }
  });
  requireElement(root, '#filter-devices-online').addEventListener('click', () => {
    deviceFilter = 'online';
    renderDevices();
  });
  requireElement(root, '#filter-devices-all').addEventListener('click', () => {
    deviceFilter = 'all';
    renderDevices();
  });
  requireElement<HTMLInputElement>(root, '#config-name').addEventListener(
    'input',
    (e) => (current.config.name = (e.target as HTMLInputElement).value),
  );
  renderFlow();
  renderConditions();
  requireElement(root, '#load-self-first').addEventListener('click', () => {
    current.config.plan = createSelfFirstPlan();
    renderFlow();
    renderConditions();
    notice('已载入个人先选的 8 轮流程。发布后仅用于新会话。');
  });
  requireElement(root, '#load-ai-first').addEventListener('click', () => {
    current.config.plan = createInlineAiPlan();
    renderFlow();
    renderConditions();
    notice('已载入 AI 先建议的 8 轮流程。发布后仅用于新会话。');
  });
  requireElement(root, '#load-two-versions').addEventListener('click', () => {
    current.config.plan = createMechanismExperimentPlan();
    renderFlow();
    renderConditions();
    notice('已载入随机两版本 8 轮流程。请核对条件与奖励后发布。');
  });
  requireElement(root, '#add-module').addEventListener('click', () => {
    const kind = requireElement<HTMLSelectElement>(root, '#add-kind').value;
    if (kind.startsWith('q:')) {
      const q = current.questionnaire_blocks.find(
        (b) => `${b.instrument_version}:${b.id}` === kind.slice(2),
      );
      if (!q) return;
      current.config.plan.modules.push({
        kind: 'questionnaire',
        module_id: `q-${randomId()}`,
        block_ids: [q.id],
        position: q.position,
        instrument_version: q.instrument_version,
      });
    } else {
      const sample = createExperimentPlan().modules.find(
        (m) => m.kind === 'trials' && m.block.block_kind === kind,
      );
      if (!sample) return;
      if (sample.kind === 'trials') {
        sample.block.block_id = `${kind}-${randomId()}`;
        current.config.plan.modules.push(sample);
      }
    }
    normalize();
    renderFlow();
  });
  requireElement(root, '#add-condition').addEventListener('click', () => {
    current.config.conditions.push({
      ...conditionSchema.parse(current.config.conditions[0]),
      condition_id: `condition-${current.config.conditions.length + 1}`,
    });
    renderConditions();
  });
  requireElement(root, '#save').addEventListener('click', async (e) => {
    const button = e.target as HTMLButtonElement;
    button.disabled = true;
    try {
      normalize();
      const parsed = adminConfigSchema.safeParse(current.config);
      if (!parsed.success)
        throw new Error(
          parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('；'),
        );
      current = await request<ConfigResponse>('/api/admin/config', {
        expected_revision: current.revision,
        config: parsed.data,
      });
      requireElement(root, '#revision').textContent = `版本 ${current.revision}`;
      notice('已发布。新进入的会话使用此配置，已有会话不变。');
      void refresh(true);
    } catch (error) {
      notice(String(error), true);
    } finally {
      button.disabled = false;
    }
  });
  requireElement(root, '#reload').addEventListener('click', async () => {
    try {
      current = await request<ConfigResponse>('/api/admin/config');
      render();
      renderOverview();
      renderDevices();
      renderSessions();
      notice('已读取发布版本。');
    } catch (error) {
      notice(String(error), true);
    }
  });
  requireElement(root, '#refresh').addEventListener('click', () => void refresh(false));
  for (const id of ['search', 'status', 'sample-type'])
    requireElement(root, `#${id}`).addEventListener('input', renderSessions);
  for (const format of ['json', 'csv'])
    requireElement(root, `#${format}`).addEventListener('click', () => void download(format));
}

function renderOverview() {
  if (!overview) return;
  const { server, devices, data_summary: data } = overview;
  requireElement(root, '#server-meta').innerHTML = `
    <span class="status-pill"><span class="dot pulse"></span>服务运行中</span>
    <span>已运行 ${esc(formatDuration(server.uptime_seconds))}</span>
    <span>·</span>
    <span>生效配置 v${server.active_config_revision}（${esc(server.active_config_name)}）</span>
    <span>·</span>
    <span>协议 ${esc(server.contract_version)}</span>
  `;
  requireElement(root, '#sync-stamp').textContent = `最后同步：${formatClock(server.now)}`;

  const completionRate =
    data.total_sessions > 0
      ? Math.round((data.completed_sessions / data.total_sessions) * 100)
      : 0;
  const deviceBreakdown = [
    `电脑 ${devices.by_device_class.desktop}`,
    `手机 ${devices.by_device_class.mobile}`,
    ...(devices.by_device_class.tablet > 0 ? [`平板 ${devices.by_device_class.tablet}`] : []),
    ...(devices.by_device_class.unknown > 0 ? [`其他 ${devices.by_device_class.unknown}`] : []),
  ].join(' · ');

  requireElement(root, '#kpi-grid').innerHTML = `
    <div class="kpi-card emphasis-online" id="kpi-online-devices">
      <div class="kpi-label"><span>当前接入设备（在线）</span><span class="dot ${devices.online_count > 0 ? 'pulse' : 'offline'}"></span></div>
      <div class="kpi-value">${devices.online_count}<span class="kpi-unit">台</span></div>
      <div class="kpi-sub">${esc(deviceBreakdown)}</div>
      <div class="kpi-foot">本次启动累计接入 ${devices.total_seen_count} 台（含已离线）</div>
    </div>
    <div class="kpi-card emphasis-data" id="kpi-completed-data">
      <div class="kpi-label"><span>已收集完整实验数据</span></div>
      <div class="kpi-value">${data.completed_sessions}<span class="kpi-unit">份</span></div>
      <div class="kpi-sub">轮次完整 ${data.valid_completed_sessions} 份 · 完成率 ${completionRate}%</div>
      <div class="kpi-foot">累计建档会话共 ${data.total_sessions} 份</div>
    </div>
    <div class="kpi-card" id="kpi-active-sessions">
      <div class="kpi-label"><span>实验进行中</span></div>
      <div class="kpi-value">${data.in_progress_sessions}<span class="kpi-unit">份</span></div>
      <div class="kpi-sub">在线作答 ${data.active_in_progress_sessions} 份 · 入场页等待 ${devices.in_entry_count} 台</div>
      <div class="kpi-foot ${data.stalled_sessions > 0 ? 'warn' : ''}">${data.stalled_sessions > 0 ? `有 ${data.stalled_sessions} 份超过 15 分钟未更新` : '当前无超时停滞会话'}</div>
    </div>
    <div class="kpi-card" id="kpi-records">
      <div class="kpi-label"><span>累计收集试次与问卷</span></div>
      <div class="kpi-value">${data.total_completed_trials}<span class="kpi-unit">轮</span></div>
      <div class="kpi-sub">正式试次 ${data.total_formal_trials} 轮 · 问卷提交 ${data.total_questionnaire_submissions} 块</div>
      <div class="kpi-foot">总事件 ${data.total_events} 条 · 最近更新 ${esc(formatClock(data.latest_submission_at))}</div>
    </div>
  `;

  const maxCond = Math.max(1, ...data.by_condition.map((c) => c.total));
  const conditionHtml =
    data.by_condition.length > 0
      ? data.by_condition
          .map((c) => {
            const donePct = Math.round((c.completed / maxCond) * 100);
            const progPct = Math.round((c.in_progress / maxCond) * 100);
            return `<div class="cond-row">
              <div class="cond-row-head">
                <span class="cond-name">${esc(c.condition_id)}</span>
                <span class="cond-nums">已完成 <b>${c.completed}</b> 份 / 进行中 ${c.in_progress} 份 / 共 ${c.total} 份</span>
              </div>
              <div class="bar-track" title="深绿：已完成；浅绿：进行中">
                <div class="bar-done" style="width:${donePct}%"></div>
                <div class="bar-progress" style="width:${progPct}%"></div>
              </div>
            </div>`;
          })
          .join('')
      : '<p class="hint">暂无条件数据</p>';

  requireElement(root, '#breakdown-grid').innerHTML = `
    <div class="breakdown-card">
      <h3>按实验条件样本量分布</h3>
      <div class="cond-list">${conditionHtml}</div>
    </div>
    <div class="breakdown-card">
      <h3>已收集数据的参与方式与终端分布</h3>
      <div class="chip-group">
        <span class="chip">现场参与 <b>${data.by_participation_mode.on_site}</b></span>
        <span class="chip">远程参与 <b>${data.by_participation_mode.remote}</b></span>
        ${data.by_participation_mode.other > 0 ? `<span class="chip">其他 <b>${data.by_participation_mode.other}</b></span>` : ''}
      </div>
      <div class="chip-group">
        <span class="chip">电脑 <b>${data.by_device_class.desktop}</b></span>
        <span class="chip">手机 <b>${data.by_device_class.mobile}</b></span>
        <span class="chip">平板 <b>${data.by_device_class.tablet}</b></span>
        ${data.by_device_class.unknown > 0 ? `<span class="chip">未知 <b>${data.by_device_class.unknown}</b></span>` : ''}
      </div>
      <p class="hint">待核查提示会话：<strong>${data.issue_sessions}</strong> 份（仅标记，不自动剔除）。</p>
    </div>
  `;
}

function renderDevices() {
  if (!overview) return;
  const { devices, server } = overview;
  requireElement(root, '#device-count-badge').textContent =
    `在线 ${devices.online_count} 台 / 累计 ${devices.total_seen_count} 台`;
  requireElement(root, '#device-hint').textContent =
    `统计所有打开实验页（含入场/知情同意）及与服务器交互的独立设备；同一设备多标签自动去重，${server.online_window_seconds} 秒无心跳或关闭页面即标为离线。`;

  const btnOnline = requireElement(root, '#filter-devices-online');
  const btnAll = requireElement(root, '#filter-devices-all');
  btnOnline.textContent = `仅看在线 (${devices.online_count})`;
  btnAll.textContent = `全部接入 (${devices.total_seen_count})`;
  btnOnline.classList.toggle('active', deviceFilter === 'online');
  btnAll.classList.toggle('active', deviceFilter === 'all');

  const list =
    deviceFilter === 'online' ? devices.list.filter((d) => d.online) : devices.list;
  const tbody = requireElement(root, '#devices-body');
  tbody.innerHTML =
    list
      .map((d) => {
        const shortDev = d.device_id.length > 18 ? d.device_id.slice(0, 18) + '…' : d.device_id;
        const shortSess = d.session_id ? d.session_id.slice(0, 8) + '…' : '';
        return `<tr>
          <td>
            <span class="status-pill ${d.online ? '' : 'offline'}">
              <span class="dot ${d.online ? 'pulse' : 'offline'}"></span>
              ${d.online ? '在线' : '离线'}
            </span>
            <span class="cell-sub">${esc(formatRelative(d.idle_seconds))}</span>
          </td>
          <td>
            <span class="badge device-tag">${esc(deviceClassLabel(d.device_class))}</span>
            <span>${esc(d.user_agent_summary)}</span>
            <span class="cell-sub">${esc(shortDev)}${d.active_tabs > 1 ? ` · ${d.active_tabs} 个标签` : ''}</span>
          </td>
          <td>
            <code>${esc(d.ip)}</code>
            <span class="cell-sub">${esc(participationModeLabel(d.participation_mode))}</span>
          </td>
          <td>
            <span class="badge ${stageBadgeClass(d.stage)}">${esc(d.stage_label)}</span>
          </td>
          <td>
            ${
              d.session_id
                ? `<button type="button" class="link-btn" data-jump-session="${esc(d.session_id)}" title="在下方采集明细中定位该会话">${esc(shortSess)}</button>${d.condition_id ? ` <span class="badge">${esc(d.condition_id)}</span>` : ''}`
                : '<span class="hint">尚未进入会话</span>'
            }
            <span class="cell-sub">${esc(d.progress_text)}</span>
          </td>
          <td>
            <span>${esc(formatClock(d.first_seen_at))}</span>
            <span class="cell-sub">心跳 ${esc(formatClock(d.last_seen_at))}</span>
          </td>
        </tr>`;
      })
      .join('') ||
    `<tr><td colspan="6" class="empty-cell">${deviceFilter === 'online' ? '当前没有在线接入的实验设备' : '本次服务器启动以来尚无设备接入'}</td></tr>`;

  tbody.querySelectorAll<HTMLButtonElement>('[data-jump-session]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.dataset.jumpSession ?? '';
      const search = requireElement<HTMLInputElement>(root, '#search');
      const statusSelect = requireElement<HTMLSelectElement>(root, '#status');
      search.value = sid;
      statusSelect.value = 'all';
      renderSessions();
      requireElement(root, '#records-section').scrollIntoView({ behavior: 'smooth' });
    });
  });
}

function renderFlow() {
  const holder = requireElement(root, '#flow');
  holder.innerHTML = current.config.plan.modules
    .map(
      (m, i) =>
        `<div class="flow-row"><span class="badge ${m.kind === 'trials' && m.block.block_kind === 'test' ? 'practice' : ''}">${i + 1}</span><div class="description"><strong>${m.kind === 'trials' ? esc(m.block.display_label) : '问卷：' + m.block_ids.map((id) => esc(current.questionnaire_blocks.find((q) => q.id === id && q.instrument_version === m.instrument_version)?.title ?? id)).join('、')}</strong><small>${m.kind === 'trials' ? (m.block.block_kind === 'test' ? '持续显示试玩标识 · 不显示积分 · 不计奖励' : '正式成绩计入奖励') : esc(m.position) + ' · ' + esc(m.instrument_version)}</small></div>${m.kind === 'trials' ? `<label>轮数<input data-round="${i}" type="number" min="1" max="500" value="${m.block.total_trials}"></label>` : ''}<div class="actions"><button data-move="${i}" data-delta="-1" aria-label="上移模块 ${i + 1}" ${i === 0 ? 'disabled' : ''}>↑</button><button data-move="${i}" data-delta="1" aria-label="下移模块 ${i + 1}" ${i === current.config.plan.modules.length - 1 ? 'disabled' : ''}>↓</button><button data-remove="${i}" aria-label="删除模块 ${i + 1}">移除</button></div></div>`,
    )
    .join('');
  holder.querySelectorAll<HTMLInputElement>('[data-round]').forEach((input) =>
    input.addEventListener('input', () => {
      const m = current.config.plan.modules[Number(input.dataset.round)];
      if (!m) return;
      if (m.kind === 'trials') {
        m.block.total_trials = Number(input.value);
        m.block.intro_notice =
          m.block.block_kind === 'test'
            ? `共 ${input.value} 轮。试玩仅用于熟悉操作，不显示积分，不计入正式成绩或奖励。`
            : `共 ${input.value} 轮。每轮最终预测正确即可获得积分，正式积分用于奖励计算。`;
      }
    }),
  );
  holder.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((button) =>
    button.addEventListener('click', () => {
      const i = Number(button.dataset.move),
        j = i + Number(button.dataset.delta);
      const modules = current.config.plan.modules;
      const a = modules[i],
        b = modules[j];
      if (!a || !b) return;
      [modules[i], modules[j]] = [b, a];
      normalize();
      renderFlow();
    }),
  );
  holder.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach((button) =>
    button.addEventListener('click', () => {
      current.config.plan.modules.splice(Number(button.dataset.remove), 1);
      normalize();
      renderFlow();
    }),
  );
}

function renderConditions() {
  const fields = [
    'condition_id',
    'ai_accuracy_tier',
    'human_average_hit_rate',
    'ai_hit_rate',
    'points_per_correct',
    'reward_per_point_cny',
  ] as const;
  const holder = requireElement(root, '#conditions');
  const scheduledAiVersions = hasScheduledAiVersions(current.config.plan.version);
  const paired = isPairedPlan(current.config.plan.version);
  const instruction = current.config.plan.version === INLINE_AI_PLAN
    ? '先看建议，再选机器。拉杆锁定，转动时报告把握。'
    : current.config.plan.version === AI_FIRST_PLAN
    ? '先看建议，再选机器。'
    : current.config.plan.version === SELF_FIRST_PLAN ? '先独立选择，再看建议。' : '';
  requireElement(root, '#ai-schedule-hint').textContent = scheduledAiVersions
    ? instruction + AI_VERSIONS.map(({ label, percent }) => label + ' ' + percent + '%').join(' · ') +
      (paired ? '。每位参与者随机抽两个版本，每个版本 4 轮。' : '。每个版本 4 轮。')
    : '短区块的 AI 实际命中比例会按轮数取整。';
  holder.innerHTML = current.config.conditions
    .map(
      (condition, i) =>
        `<tr>${fields.map((field) => `<td><input aria-label="${field} ${i + 1}" data-index="${i}" data-field="${field}" ${scheduledAiVersions && (field === 'ai_accuracy_tier' || field === 'ai_hit_rate') ? 'disabled' : ''} ${field === 'condition_id' || field === 'ai_accuracy_tier' ? 'type="text" maxlength="80"' : 'type="number" min="0" step="any"'} value="${esc(field.endsWith('hit_rate') ? Number((Number(condition[field]) * 100).toFixed(8)) : condition[field])}"></td>`).join('')}<td><button data-delete="${i}" ${current.config.conditions.length === 1 ? 'disabled' : ''}>移除</button></td></tr>`,
    )
    .join('');
  holder.querySelectorAll<HTMLInputElement>('input').forEach((input) =>
    input.addEventListener('input', () => {
      const condition = current.config.conditions[Number(input.dataset.index)],
        field = input.dataset.field as (typeof fields)[number];
      if (!condition) return;
      if (field === 'condition_id' || field === 'ai_accuracy_tier') condition[field] = input.value;
      else if (field === 'reward_per_point_cny')
        condition[field] = input.value === '' ? null : Number(input.value);
      else condition[field] = Number(input.value) / (field.endsWith('hit_rate') ? 100 : 1);
    }),
  );
  holder.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach((button) =>
    button.addEventListener('click', () => {
      current.config.conditions.splice(Number(button.dataset.delete), 1);
      renderConditions();
    }),
  );
}

function filtered() {
  const search = requireElement<HTMLInputElement>(root, '#search').value.trim().toLowerCase(),
    status = requireElement<HTMLSelectElement>(root, '#status').value;
  const sampleType = requireElement<HTMLSelectElement>(root, '#sample-type').value;
  return sessions.filter(
    (s) =>
      `${s.session_id} ${s.condition_id} ${s.recruitment_batch ?? ''} ${s.ip ?? ''}`
        .toLowerCase()
        .includes(search) &&
      (sampleType === 'all' || (s.sample_type ?? 'unmarked') === sampleType) &&
      (status === 'all' ||
        (status === 'done' && s.completed) ||
        (status === 'online-active' && !s.completed && s.online === true) ||
        (status === 'active' && !s.completed && !s.closed_at) ||
        (status === 'closed' && Boolean(s.closed_at)) ||
        (status === 'issues' && s.issues.length > 0)),
  );
}

function renderSessions() {
  const shown = filtered();
  const completedCount = sessions.filter((s) => s.completed).length;
  const onlineActiveCount = sessions.filter((s) => !s.completed && s.online === true).length;
  const testCount = sessions.filter((s) => s.sample_type === 'test').length;
  requireElement(root, '#metrics').innerHTML = `
    <span><b>${sessions.length}</b>全部会话</span>
    <span><b>${completedCount}</b>已完成数据</span>
    <span><b>${onlineActiveCount}</b>在线进行中</span>
    <span><b>${testCount}</b>测试会话</span>
    <span><b>${shown.length}</b>当前筛选</span>
  `;
  requireElement(root, '#sessions').innerHTML =
    shown
      .map((s) => {
        const pct =
          s.total_trials > 0
            ? Math.min(100, Math.round((s.completed_trials / s.total_trials) * 100))
            : 0;
        const stageText = s.current_stage ?? (s.completed ? '已完成' : '进行中');
        const sampleType = s.sample_type ?? 'unmarked';
        return `<tr>
          <td class="session-id">
            ${s.online ? '<span class="dot pulse" title="设备当前在线"></span> ' : ''}
            ${esc(s.session_id)}
            <span class="cell-sub">配置 v${s.configuration_revision} · <span class="badge${sampleType === 'test' ? ' practice' : ''}">${sampleTypeLabels[sampleType]}</span></span>
            ${s.recruitment_batch ? `<span class="cell-sub">批次 ${esc(s.recruitment_batch)}</span>` : ''}
          </td>
          <td>
            <span class="badge device-tag">${esc(deviceClassLabel(s.device_class))}</span>
            <span>${esc(participationModeLabel(s.participation_mode))}</span>
            <span class="cell-sub">${esc(s.ip ?? '历史会话')}</span>
          </td>
          <td>${esc(s.condition_id)}</td>
          <td>
            <strong>${esc(stageText)}</strong>
            <span class="cell-sub">任务 ${s.completed_trials}/${s.total_trials} · 模块 ${s.completed_modules}/${s.total_modules}</span>
            <div class="mini-bar"><i style="width:${pct}%"></i></div>
          </td>
          <td>
            ${s.formal_points} 分
            <span class="cell-sub">${s.reward_cny === null ? '比例未设置' : '¥' + s.reward_cny.toFixed(2)}</span>
          </td>
          <td class="session-id">${esc(s.reward_code ?? '完成后生成')}</td>
          <td>
            <span>${esc(formatDateTime(s.last_seen_at ?? s.updated_at))}</span>
            <span class="cell-sub">入场 ${esc(formatClock(s.created_at))}</span>
          </td>
          <td class="issues">${s.issues.map(esc).join('<br>') || '—'}</td>
        </tr>`;
      })
      .join('') || '<tr><td colspan="8" class="empty-cell">暂无符合条件的会话</td></tr>';
}

async function refresh(silent = false) {
  if (!token || refreshing) return;
  refreshing = true;
  try {
    overview = await request<OverviewResponse>('/api/admin/overview');
    sessions = overview.sessions;
    renderOverview();
    renderDevices();
    renderSessions();
    if (!silent) notice('监控数据与进度已更新。');
  } catch (error) {
    notice(String(error), true);
  } finally {
    refreshing = false;
  }
}

async function download(format: string) {
  try {
    const ids = filtered().map((s) => s.session_id);
    if (!ids.length) throw new Error('没有可导出的会话。');
    const response = await fetch(
      `/api/admin/export?format=${format}&session_ids=${encodeURIComponent(ids.join(','))}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!response.ok) throw new Error(await response.text());
    const url = URL.createObjectURL(await response.blob()),
      link = document.createElement('a');
    link.href = url;
    link.download = `paper2-${new Date().toISOString().slice(0, 10)}.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notice(`已导出 ${ids.length} 个会话。`);
  } catch (error) {
    notice(String(error), true);
  }
}

login();
