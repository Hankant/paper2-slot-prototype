import type { DeviceClass, ParticipationMode } from '@contracts';
import { ENTRY_MATERIAL, type EntryAcknowledgement } from '../../domain/entry-materials.js';
import type { EntryMaterialShape } from '../../domain/collection-materials.js';
import { requireElement } from './dom.js';

export interface EntryScreenOptions {
  /** Consent/instructions copy override (collection mode). Default: preview material. */
  readonly material?: EntryMaterialShape;
  /** Header badge text. Default: 单轮体验. */
  readonly badge?: string;
  readonly footerLeft?: string;
  readonly footerRight?: string;
  /** Show the entry-code + participation-mode step before consent. */
  readonly credential?: {
    readonly onSubmit?: (credential: {
      entry_code: string;
      participation_mode: ParticipationMode;
    }) => void | Promise<void>;
  };
  /** Device detected by the caller (shown read-only; never asked here). */
  readonly detectedDeviceClass?: DeviceClass;
}

/** No experiment session is opened until both entry steps have been completed. */
export function mountEntry(
  onStart: (entry: EntryAcknowledgement) => Promise<void>,
  options: EntryScreenOptions = {},
): void {
  const material = options.material ?? ENTRY_MATERIAL;
  const badge = options.badge ?? '单轮体验';
  const footerLeft = options.footerLeft ?? '预测任务 · 本地交互原型';
  const footerRight = options.footerRight ?? '参与说明草稿 / 非正式招募';
  const deviceLabel: Record<DeviceClass, string> = {
    mobile: '手机',
    desktop: '电脑',
    tablet: '平板',
    unknown: '未识别',
  };
  const root = requireElement<HTMLElement>(document, '#paper2-immersive-root');
  let busy = false;
  let credential: { entry_code: string; participation_mode: ParticipationMode } | null = null;
  const get = <T extends HTMLElement>(selector: string): T => requireElement<T>(root, selector);

  function shell(step: 'access' | 'consent' | 'exit', content: string): void {
    const accessNav =
      options.credential === undefined
        ? ''
        : `<span ${step === 'access' ? 'aria-current="step"' : ''}><b>00</b>参与码</span><i></i>`;
    root.innerHTML = `<div class="experience entry-experience">
      <header class="topbar"><span class="wordmark"><span class="brand-mark">p.</span>PREDICTION LAB</span><span class="entry-badge">${badge}</span></header>
      <main class="entry-main"><nav class="entry-progress" aria-label="开始前的步骤">${accessNav}<span ${step === 'consent' ? 'aria-current="step"' : ''}><b>01</b>知情同意</span><i></i><span><b>02</b>开始实验</span></nav>${content}</main>
      <footer class="experience-footer"><span>${footerLeft}</span><span>${footerRight}</span></footer></div>`;
    window.scrollTo(0, 0);
    get<HTMLHeadingElement>('h1').focus({ preventScroll: true });
  }

  function credentialStep(): void {
    shell(
      'access',
      `<div class="instructions-heading"><p class="eyebrow">参与码 / ACCESS</p><h1 tabindex="-1">输入参与码，选择参与方式。</h1><p class="entry-lead">参与码由研究组织提供；参与方式与设备类型会分别记录。</p></div>
      <section class="consent-card" aria-labelledby="access-title"><h2 id="access-title" class="eyebrow">访问信息</h2>
      <fieldset class="credential-fields"><label for="entry-code">参与码</label><input id="entry-code" type="text" inputmode="text" autocomplete="off" spellcheck="false" placeholder="例如 COLLECT-2026" minlength="4" aria-describedby="entry-code-error" required><p id="entry-code-error" class="entry-error" role="alert"></p>
      <legend>参与方式</legend><div class="mode-options"><label><input type="radio" name="participation-mode" value="on_site" checked><span>现场参与<small>在研究现场扫码或登记进入</small></span></label><label><input type="radio" name="participation-mode" value="remote"><span>远程参与<small>通过链接在自有设备上完成</small></span></label></div>
      <p class="device-note">检测到的设备类型：<b>${deviceLabel[options.detectedDeviceClass ?? 'unknown']}</b>（按浏览器信息自动识别，单独记录）</p></fieldset>
      <div class="entry-actions"><button class="primary" id="credential-next" disabled>继续阅读知情同意 <span>→</span></button></div></section>`,
    );
    const input = get<HTMLInputElement>('#entry-code');
    const next = get<HTMLButtonElement>('#credential-next');
    input.oninput = () => {
      get('.entry-error').textContent = '';
      input.removeAttribute('aria-invalid');
      next.disabled = input.value.trim().length < input.minLength;
    };
    next.onclick = async () => {
      if (busy || next.disabled) return;
      busy = true;
      input.disabled = true;
      next.disabled = true;
      next.textContent = '正在验证参与码…';
      get('.entry-error').textContent = '';
      const mode = root.querySelector<HTMLInputElement>('input[name="participation-mode"]:checked');
      credential = {
        entry_code: input.value.trim(),
        participation_mode: (mode?.value === 'remote' ? 'remote' : 'on_site') as ParticipationMode,
      };
      try {
        await options.credential?.onSubmit?.(credential);
        consent();
      } catch (error) {
        get('.entry-error').textContent =
          error instanceof Error ? error.message : '暂时无法验证参与码，请重试。';
        input.setAttribute('aria-invalid', 'true');
      } finally {
        busy = false;
        input.disabled = false;
        next.disabled = input.value.trim().length < input.minLength;
        next.textContent = '继续阅读知情同意 →';
      }
    };
  }

  function consent(): void {
    let acceptedAt: string | null = null;
    shell(
      'consent',
      `<section class="consent-card entry-consent-card" aria-labelledby="consent-title">
      ${material.pending ? `<span class="draft-pill">${material.status}</span>` : ''}
      <h1 id="consent-title" tabindex="-1">${material.title}</h1>
      <p class="consent-summary">简单来说，本实验就是猜测三台老虎机哪个会中奖的实验，AI会给你建议，但是你可以不听，它也不一定对。实验是<strong>匿名</strong>的，不会收集姓名、学号等身份信息。</p>
      <details class="consent-details"><summary>查看完整知情同意书</summary>
      <div class="consent-sections">${material.sections.map((s, i) => `<section><h3><span>${String(i + 1).padStart(2, '0')}</span>${s.title}</h3><p>${s.text}</p></section>`).join('')}</div>
      ${material.pending ? `<details class="entry-pending"><summary>正式版本尚需确认的信息</summary><p>${material.pending}</p></details>` : ''}
      </details>
      <div class="entry-actions"><button type="button" class="entry-secondary" id="decline">不同意并退出</button><button type="button" class="primary" id="accept">我已阅读并确定</button></div>
      <p class="entry-error" role="alert" hidden></p>
      </section>`,
    );
    const accept = get<HTMLButtonElement>('#accept');
    const decline = get<HTMLButtonElement>('#decline');
    const errorNotice = get('.entry-error');
    accept.onclick = async () => {
      if (busy || accept.disabled) return;
      busy = true;
      acceptedAt ??= new Date().toISOString();
      accept.disabled = true;
      decline.disabled = true;
      accept.textContent = '正在进入…';
      errorNotice.hidden = true;
      try {
        await onStart({
          consent_version: material.consentVersion,
          instructions_version: material.instructionsVersion,
          accepted_at: acceptedAt,
          started_at: acceptedAt,
          ...(credential === null
            ? {}
            : {
                ...credential,
                device_class: options.detectedDeviceClass ?? 'unknown',
              }),
        } as EntryAcknowledgement);
      } catch (error) {
        errorNotice.textContent =
          error instanceof Error ? error.message : '暂时无法开始，请重试。';
        errorNotice.hidden = false;
        accept.disabled = false;
        decline.disabled = false;
        accept.textContent = '重试进入实验';
      } finally {
        busy = false;
      }
    };
    decline.onclick = declined;
  }

  function declined(): void {
    credential = null;
    shell(
      'exit',
      `<section class="entry-exit"><span class="exit-symbol">↗</span><p class="eyebrow">参与由你决定</p><h1 tabindex="-1">已退出本次体验。</h1><p>现在可以关闭此页面。</p><button class="entry-secondary" id="return">返回参与说明</button></section>`,
    );
    get<HTMLButtonElement>('#return').onclick = () =>
      options.credential === undefined ? consent() : credentialStep();
  }

  if (options.credential === undefined) consent();
  else credentialStep();
}
