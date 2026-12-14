import {
  CLIENT_VERSION,
  CONTRACT_VERSION,
  hasFreePulls,
  hasScheduledAiVersions,
  type ChatRequest,
  type ChatService,
} from '@contracts';
import { readChatStream } from '../../experiment/chat-stream-reader.js';
import { type ImmersiveRun } from '../../experiment/immersive-run.js';
import {
  ADVICE_DISPLAY_NAME,
  STANDARD_QUESTION,
  FOLLOWUP_QUESTION,
} from '../../domain/chat-materials.js';
import { arrow, spark } from './symbols.js';
import { randomId } from '../../uuid.js';
import { AI_VERSION_ROUNDS, aiVersionById } from '../../domain/ai-versions.js';
import { requireElement } from './dom.js';

interface Message {
  request: ChatRequest;
  prefix: string;
  text: string;
  completed: boolean;
  node: HTMLElement;
}
export class ChatPanel {
  readonly dialog: HTMLDialogElement;
  private messages: Message[] = [];
  private active: AbortController | null = null;
  private interrupted: Message | null = null;
  private input: HTMLTextAreaElement;
  private status: HTMLElement;
  private body: HTMLElement;
  private finish: HTMLButtonElement;
  private send: HTMLButtonElement;
  private resume: HTMLButtonElement;
  private closeButton: HTMLButtonElement;
  private mustFinishInitial = false;
  private readonly versionIntro: string;
  private readonly review: boolean;
  private readonly onVisibility = (): void => {
    if (document.hidden) this.active?.abort();
  };
  constructor(
    private run: ImmersiveRun,
    private service: ChatService,
    onFinish: () => void,
    onClose?: () => void,
  ) {
    this.review = run.canReviewAdvice;
    const branded = hasFreePulls(run.session.experiment_plan?.version);
    const version =
      hasScheduledAiVersions(run.session.experiment_plan?.version)
        ? aiVersionById(run.trial.performance_reference.ai_accuracy_tier)
        : undefined;
    const displayName = version?.label ?? (branded ? ADVICE_DISPLAY_NAME : '研究助手');
    const roundInVersion = (run.trial.trial_index_in_block % AI_VERSION_ROUNDS) + 1;
    const switching = roundInVersion === 1 && run.trial.trial_index_in_block > 0;
    const versionGreeting = switching ? '现在切换到 ' : '我是 ';
    this.versionIntro = version
      ? `${versionGreeting}${version.label}，这个版本的设定命中率为 ${version.percent}%。这是本版本的第 ${roundInVersion} 轮，每个版本各 ${AI_VERSION_ROUNDS} 轮，正式任务共 ${run.trial.block_total_trials} 轮。\n\n`
      : '';
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'assistant-dialog';
    this.dialog.setAttribute('aria-label', displayName + '对话');
    this.dialog.innerHTML = `<div class="chat-shell">
      <header class="chat-header"><div class="assistant-brand">${spark}<div>${displayName}<small>本轮独立会话</small></div></div><button class="chat-close" aria-label="收起对话">✕</button></header>
      <div class="chat-context"><span>第 ${run.trial.trial_index_in_block + 1} 轮</span>${run.trial.advice_timing === 'before_choice' ? '<span>先看建议，再选机器</span>' : `<span>你的独立预测 <b>机器 ${run.independent}</b></span>`}${branded ? '' : '<span class="script-label">模拟助手</span>'}</div>
      <div class="conversation"><div class="chat-welcome">${spark}<h2>一起看看这一轮。</h2><p>向助手请求建议，再由你确认最终预测。</p></div><div class="messages"></div></div>
      <button class="scroll-latest" hidden>回到最新消息 ↓</button>
      <div class="chat-controls"><p class="chat-status" role="status"></p><button class="resume-chat" hidden>继续读取同一回答</button>
      <div class="question-chips"><button data-question="prediction">本轮预测</button><button data-question="explain">如何使用建议</button></div>
      <div class="composer"><textarea rows="2" aria-label="给研究助手发消息" maxlength="2000"></textarea><button class="send-chat" aria-label="发送消息">${arrow}</button></div>
      <p class="chat-disclosure">${branded ? '可点上方的常用问题继续对话' : '固定材料演示 · 支持上方标准问题 · 未连接真实模型'}</p>
      <button class="primary finish-chat" disabled>${branded ? '返回选择下注机器' : '返回并确认最终预测'} <span>↗</span></button></div></div>`;
    document.body.append(this.dialog);
    this.input = this.get('textarea');
    this.input.value = STANDARD_QUESTION;
    this.status = this.get('.chat-status');
    this.body = this.get('.conversation');
    this.finish = this.get('.finish-chat');
    this.send = this.get('.send-chat');
    this.resume = this.get('.resume-chat');
    this.closeButton = this.get<HTMLButtonElement>('.chat-close');
    this.closeButton.onclick = () => {
      if (!this.mustFinishInitial) this.dialog.close();
    };
    this.dialog.addEventListener('close', () => {
      this.active?.abort();
      this.run.note('chat_closed');
      onClose?.();
    });
    this.dialog.addEventListener('cancel', (event) => {
      if (this.mustFinishInitial) {
        event.preventDefault();
        return;
      }
      this.active?.abort();
    });
    document.addEventListener('visibilitychange', this.onVisibility);
    this.finish.onclick = () => {
      if (!this.active && !this.mustFinishInitial && (this.review || run.chatCompleted)) {
        if (!this.review) run.finishChat();
        this.dialog.close();
        onFinish();
      }
    };
    this.send.onclick = () => {
      if (this.active) this.active.abort();
      else void this.submit();
    };
    this.input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (!this.active) void this.submit();
      }
    };
    this.dialog.querySelectorAll<HTMLButtonElement>('[data-question]').forEach((b) => {
      b.onclick = () => {
        if (!this.active) {
          this.input.value =
            b.dataset.question === 'prediction' ? STANDARD_QUESTION : FOLLOWUP_QUESTION;
          this.input.focus();
        }
      };
    });
    this.resume.onclick = () => {
      if (this.interrupted && !this.active) void this.play(this.interrupted);
    };
    const latest = this.get<HTMLButtonElement>('.scroll-latest');
    latest.onclick = () => {
      this.body.scrollTop = this.body.scrollHeight;
    };
    this.body.onscroll = () => {
      latest.hidden = this.body.scrollHeight - this.body.scrollTop - this.body.clientHeight < 70;
    };
  }
  private trialHistoryIntro(): string {
    if (!hasFreePulls(this.run.session.experiment_plan?.version)) return '';
    const counts = new Map(
      this.run.trial.machines.map(({ machine_id }) => [machine_id, { hits: 0, total: 0 }]),
    );
    for (const entry of this.run.audit) {
      if (entry.type !== 'free_pull_result') continue;
      const data = entry.data as { machine: string; hit: boolean } | null;
      const count = data && counts.get(data.machine);
      if (!count || typeof data.hit !== 'boolean') continue;
      count.total += 1;
      if (data.hit) count.hits += 1;
    }
    if ([...counts.values()].every((count) => count.total === 0)) {
      return '你还没有试拉记录。我先给你本轮的建议。\n\n';
    }
    const observations = [...counts].map(([machine, count]) =>
      count.total
        ? `机器 ${machine} 试拉了 ${count.total} 次，中了 ${count.hits} 次`
        : `机器 ${machine} 还没试过`,
    );
    return `我先看了你的试拉记录：${observations.join('；')}。试拉次数少时，结果容易波动，可以先把这几次的表现当作参考。\n\n`;
  }

  private get<T extends HTMLElement>(selector: string): T {
    return requireElement<T>(this.dialog, selector);
  }
  open(showRecommendation = false, mandatory = false): void {
    const hasCompletedMessage = this.messages.some((m) => m.completed);
    this.mustFinishInitial = mandatory && !hasCompletedMessage;
    this.controls();
    if (!this.dialog.open) this.dialog.showModal();
    this.run.note('chat_opened', mandatory ? { auto: true } : null);
    if (showRecommendation && !this.messages.length) void this.submit();
  }
  dispose(): void {
    this.active?.abort();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.dialog.remove();
  }
  private controls(): void {
    this.send.innerHTML = this.active ? '<span class="stop-square"></span>' : arrow;
    this.send.setAttribute('aria-label', this.active ? '停止回答' : '发送消息');
    this.input.disabled = this.active !== null;
    this.closeButton.hidden = this.mustFinishInitial;
    this.closeButton.disabled = this.mustFinishInitial;
    this.finish.disabled =
      this.active !== null ||
      this.mustFinishInitial ||
      (!this.review && !this.run.chatCompleted) ||
      this.interrupted !== null;
    this.resume.hidden = this.active !== null || this.interrupted === null;
    this.dialog.querySelectorAll<HTMLButtonElement>('[data-question]').forEach((b) => {
      b.disabled = this.active !== null || this.interrupted !== null;
    });
  }
  private async submit(): Promise<void> {
    if (this.active || !this.input.value.trim()) return;
    if (this.interrupted) {
      this.status.textContent = '请先继续读取当前回答。';
      return;
    }
    const text = this.input.value.trim();
    if (!this.run.advice) {
      this.status.textContent = '本阶段没有可用建议';
      return;
    }
    const request: ChatRequest = {
      session_id: this.run.session.session_id,
      trial_id: this.run.trialId,
      advice_id: this.run.advice.advice_id,
      request_id: randomId(),
      user_text: text,
      user_text_chars: text.length,
      source_choice: 'ai',
      locale: 'zh-CN',
      client_versions: {
        contract_version: CONTRACT_VERSION,
        client_version: CLIENT_VERSION,
        material_version: this.run.session.material_version,
        protocol_version: this.run.session.protocol_version,
      },
    };
    this.get('.chat-welcome').hidden = true;
    const user = document.createElement('div');
    user.className = 'user-message';
    user.textContent = text;
    const answer = document.createElement('div');
    answer.className = 'assistant-message';
    answer.innerHTML = `<div class="message-avatar">${spark}</div><div class="answer-copy"><p class="answer-text"></p></div>`;
    this.get('.messages').append(user, answer);
    const message: Message = {
      request,
      prefix: text === STANDARD_QUESTION ? this.versionIntro + this.trialHistoryIntro() : '',
      text: '',
      completed: false,
      node: requireElement(answer, '.answer-text'),
    };
    this.messages.push(message);
    this.input.value = '';
    this.body.scrollTop = this.body.scrollHeight;
    await this.play(message);
  }
  private async play(message: Message): Promise<void> {
    this.active = new AbortController();
    this.interrupted = null;
    this.status.textContent = '正在生成回答…';
    this.controls();
    let accumulated = '';
    let completed = false;
    this.run.note('chat_requested', message.request);
    message.node.classList.add('typing');
    try {
      for await (const event of readChatStream(
        this.service.streamReply(message.request, this.active.signal),
        message.request.request_id,
      )) {
        this.run.note('chat_stream_event', event);
        if (event.type === 'text_delta') {
          accumulated += event.text;
          if (accumulated.length > message.text.length) {
            const follow =
              this.body.scrollHeight - this.body.scrollTop - this.body.clientHeight < 80;
            message.text = accumulated;
            message.node.textContent = message.prefix + accumulated;
            if (follow) this.body.scrollTop = this.body.scrollHeight;
            this.run.note('chat_fragment_rendered', {
              request_id: message.request.request_id,
              sequence: event.sequence,
              text: event.text,
              dialog_open: this.dialog.open,
              document_visible: !document.hidden,
            });
          }
        }
        if (event.type === 'completed') completed = true;
        if (event.type === 'failed') throw new Error(event.error_message);
      }
      // A browser paint separates text delivery from making the final action available.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      // Hidden or closed conversations cannot count as completed presentation.
      completed = completed && this.dialog.open && !document.hidden;
      message.completed = completed;
      if (completed) {
        this.mustFinishInitial = false;
        if (!this.review && message.request.user_text === STANDARD_QUESTION) {
          await this.run.markAdvicePresented();
          this.run.chatCompleted = true;
        }
        this.run.note('chat_display_completed', {
          request_id: message.request.request_id,
          text: message.prefix + message.text,
        });
        this.status.textContent = this.review || this.run.chatCompleted
          ? '回答完成。你可以继续提问，或返回确认预测。'
          : '请选择“本轮预测”，获取本轮建议。';
        if (!message.node.parentElement?.querySelector('.copy-message')) {
          const copy = document.createElement('button');
          copy.className = 'copy-message';
          copy.textContent = '复制回答';
          copy.onclick = async () => {
            try {
              await navigator.clipboard.writeText(message.prefix + message.text);
              copy.textContent = '已复制';
            } catch {
              this.status.textContent = '无法访问剪贴板，请选择文字复制。';
            }
          };
          message.node.parentElement?.append(copy);
        }
      } else {
        this.interrupted = message;
        this.status.textContent = '已停止。已显示的内容保留，可继续读取同一回答。';
      }
    } catch (error) {
      this.interrupted = message;
      this.status.textContent = error instanceof Error ? error.message : '回答暂时不可用';
      this.run.note('chat_failed', this.status.textContent);
    } finally {
      message.node.classList.remove('typing');
      this.active = null;
      this.controls();
    }
  }
}
