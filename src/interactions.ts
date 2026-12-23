import { t } from './i18n';

export function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/* ==========================================================================
   1. TAP / TAB PILL GLIDE
   ========================================================================== */

interface PillRect {
  x: number;
  y: number;
  width: number;
  height: number;
  dir: string;
}

const pillRectCache = new Map<string, PillRect>();

function applyPillRect(gliderEl: HTMLElement, rect: PillRect, axis: 'x' | 'y' | 'both') {
  if (axis === 'y') {
    gliderEl.style.height = `${rect.height}px`;
    gliderEl.style.transform = `translate3d(0, ${rect.y}px, 0)`;
  } else {
    gliderEl.style.width = `${rect.width}px`;
    gliderEl.style.height = `${rect.height}px`;
    gliderEl.style.transform = `translate3d(${rect.x}px, ${rect.y}px, 0)`;
  }
}

function measurePillRect(containerEl: HTMLElement, activeEl: HTMLElement): PillRect {
  const containerRect = containerEl.getBoundingClientRect();
  const activeRect = activeEl.getBoundingClientRect();
  return {
    x: activeRect.left - containerRect.left - containerEl.clientLeft,
    y: activeRect.top - containerRect.top - containerEl.clientTop,
    width: activeRect.width,
    height: activeRect.height,
    dir: document.documentElement.dir || 'ltr'
  };
}

export function positionPillGlider(
  containerEl: HTMLElement,
  gliderEl: HTMLElement,
  activeEl: HTMLElement | null,
  cacheKey: string,
  axis: 'x' | 'y' | 'both' = 'both',
  snapOnly = false
): void {
  if (!activeEl) {
    gliderEl.style.opacity = '0';
    return;
  }

  const next = measurePillRect(containerEl, activeEl);
  if (next.width === 0 && next.height === 0) {
    gliderEl.style.opacity = '0';
    return;
  }

  const prev = pillRectCache.get(cacheKey);
  const changed =
    prev &&
    (Math.abs(prev.x - next.x) > 0.5 ||
      Math.abs(prev.y - next.y) > 0.5 ||
      Math.abs(prev.width - next.width) > 0.5 ||
      Math.abs(prev.height - next.height) > 0.5);

  if (!snapOnly && prev && prev.dir === next.dir && changed && !prefersReducedMotion()) {
    gliderEl.style.transition = 'none';
    gliderEl.style.opacity = '1';
    applyPillRect(gliderEl, prev, axis);
    void gliderEl.offsetWidth;
    gliderEl.style.transition = '';
    applyPillRect(gliderEl, next, axis);
  } else {
    gliderEl.style.transition = 'none';
    gliderEl.style.opacity = '1';
    applyPillRect(gliderEl, next, axis);
    void gliderEl.offsetWidth;
    gliderEl.style.transition = '';
  }

  pillRectCache.set(cacheKey, next);
}

export function observePillGliderResize(
  containerEl: HTMLElement,
  gliderEl: HTMLElement,
  getActiveEl: () => HTMLElement | null,
  cacheKey: string,
  axis: 'x' | 'y' | 'both' = 'both'
): () => void {
  const onResize = () => {
    if (!containerEl.isConnected || !gliderEl.isConnected) return;
    positionPillGlider(containerEl, gliderEl, getActiveEl(), cacheKey, axis, true);
  };

  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(onResize);
    observer.observe(containerEl);
    return () => observer.disconnect();
  }

  window.addEventListener('resize', onResize);
  return () => window.removeEventListener('resize', onResize);
}

/* ==========================================================================
   2. HOLD TO CONFIRM
   ========================================================================== */

export interface HoldToConfirmOptions {
  duration?: number;
  variant?: 'fill' | 'ring';
  hintText?: string;
  holdingLabel?: string;
  onConfirm: () => void;
  stopPropagation?: boolean;
}

const HOLD_RING_CIRCUMFERENCE = 2 * Math.PI * 13; // ~81.68

export function bindHoldToConfirm(
  button: HTMLElement,
  options: HoldToConfirmOptions
): () => void {
  const duration = options.duration ?? 900;
  const variant = options.variant ?? 'fill';
  const hintText = options.hintText ?? t('hold.hint');
  const stopPropagation = options.stopPropagation ?? false;

  button.classList.add('hold-confirm-btn', variant === 'ring' ? 'hold-confirm-ring' : 'hold-confirm-fill');
  if (!button.getAttribute('title')) {
    button.setAttribute('title', hintText);
  }
  button.style.setProperty('--hold-progress', '0');

  let ringIndicator: SVGCircleElement | null = null;

  if (variant === 'fill') {
    if (!button.querySelector('.hold-confirm-progress')) {
      const bar = document.createElement('span');
      bar.className = 'hold-confirm-progress';
      bar.setAttribute('aria-hidden', 'true');
      button.prepend(bar);
    }
  } else {
    let svg = button.querySelector('.hold-ring-svg') as SVGSVGElement | null;
    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'hold-ring-svg');
      svg.setAttribute('viewBox', '0 0 32 32');
      svg.setAttribute('aria-hidden', 'true');

      const track = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      track.setAttribute('class', 'hold-ring-track');
      track.setAttribute('cx', '16');
      track.setAttribute('cy', '16');
      track.setAttribute('r', '13');

      const indicator = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      indicator.setAttribute('class', 'hold-ring-indicator');
      indicator.setAttribute('cx', '16');
      indicator.setAttribute('cy', '16');
      indicator.setAttribute('r', '13');
      indicator.style.strokeDasharray = `${HOLD_RING_CIRCUMFERENCE}`;
      indicator.style.strokeDashoffset = `${HOLD_RING_CIRCUMFERENCE}`;

      svg.appendChild(track);
      svg.appendChild(indicator);
      button.appendChild(svg);
      ringIndicator = indicator;
    } else {
      ringIndicator = svg.querySelector('.hold-ring-indicator');
    }
  }

  let rafId: number | null = null;
  let startTime = 0;
  let isHolding = false;
  let confirmed = false;
  let activePointerId: number | null = null;
  let hintPopover: HTMLDivElement | null = null;
  let hintTimer: number | null = null;
  let nudgeTimer: number | null = null;

  const setProgress = (value: number) => {
    const clamped = Math.max(0, Math.min(1, value));
    button.style.setProperty('--hold-progress', clamped.toFixed(4));
    if (ringIndicator) {
      const offset = HOLD_RING_CIRCUMFERENCE * (1 - clamped);
      ringIndicator.style.strokeDashoffset = offset.toFixed(2);
    }
  };

  const removeHint = () => {
    if (hintTimer !== null) {
      window.clearTimeout(hintTimer);
      hintTimer = null;
    }
    if (hintPopover) {
      hintPopover.remove();
      hintPopover = null;
    }
  };

  const showHint = () => {
    removeHint();
    const rect = button.getBoundingClientRect();
    const popover = document.createElement('div');
    popover.className = 'hold-hint-popover';
    popover.setAttribute('role', 'status');
    popover.setAttribute('aria-live', 'polite');
    popover.textContent = hintText;
    document.body.appendChild(popover);

    const popRect = popover.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const clampedLeft = Math.max(
      12,
      Math.min(window.innerWidth - popRect.width - 12, centerX - popRect.width / 2)
    );

    const placeBelow = rect.top - popRect.height - 10 < 8;
    const topPos = placeBelow ? rect.bottom + 8 : rect.top - popRect.height - 8;

    popover.style.left = `${Math.round(clampedLeft)}px`;
    popover.style.top = `${Math.round(topPos)}px`;
    if (placeBelow) popover.classList.add('below');

    requestAnimationFrame(() => {
      popover.classList.add('visible');
    });

    hintPopover = popover;
    hintTimer = window.setTimeout(() => {
      if (hintPopover) {
        hintPopover.classList.remove('visible');
        const old = hintPopover;
        hintPopover = null;
        window.setTimeout(() => old.remove(), 180);
      }
      hintTimer = null;
    }, 1600);
  };

  const triggerNudge = () => {
    if (prefersReducedMotion()) return;
    button.classList.remove('hold-nudge');
    void button.offsetWidth;
    button.classList.add('hold-nudge');
    if (nudgeTimer !== null) window.clearTimeout(nudgeTimer);
    nudgeTimer = window.setTimeout(() => {
      button.classList.remove('hold-nudge');
      nudgeTimer = null;
    }, 320);
  };

  const stopRaf = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const cancelHold = (showShortClickHint: boolean) => {
    if (!isHolding) return;
    const elapsed = performance.now() - startTime;
    isHolding = false;
    stopRaf();
    button.classList.remove('holding');
    setProgress(0);

    if (activePointerId !== null) {
      try {
        if (button.hasPointerCapture?.(activePointerId)) {
          button.releasePointerCapture(activePointerId);
        }
      } catch {
        // Ignore capture release errors on detached elements
      }
      activePointerId = null;
    }

    if (showShortClickHint && !confirmed && elapsed < 280) {
      triggerNudge();
      showHint();
    }
  };

  const step = (now: number) => {
    if (!button.isConnected) {
      cancelHold(false);
      return;
    }
    const progress = (now - startTime) / duration;
    setProgress(progress);

    if (progress >= 1) {
      confirmed = true;
      isHolding = false;
      stopRaf();
      button.classList.remove('holding');
      button.classList.add('hold-confirmed');
      removeHint();
      navigator.vibrate?.(12);
      options.onConfirm();
      return;
    }

    rafId = requestAnimationFrame(step);
  };

  const startHold = () => {
    if (confirmed || isHolding) return;
    removeHint();
    isHolding = true;
    startTime = performance.now();
    button.classList.add('holding');
    button.classList.remove('hold-confirmed');
    setProgress(0);
    rafId = requestAnimationFrame(step);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (stopPropagation) e.stopPropagation();
    if (e.pointerType !== 'mouse') e.preventDefault();
    activePointerId = e.pointerId;
    try {
      button.setPointerCapture?.(e.pointerId);
    } catch {
      activePointerId = null;
    }
    startHold();
  };

  const onPointerUp = (e: PointerEvent) => {
    if (stopPropagation) e.stopPropagation();
    cancelHold(true);
  };

  const onPointerCancel = () => cancelHold(false);

  const onPointerLeave = (e: PointerEvent) => {
    if (activePointerId === null || !button.hasPointerCapture?.(e.pointerId)) {
      cancelHold(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      if (stopPropagation) e.stopPropagation();
      startHold();
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (stopPropagation) e.stopPropagation();
      cancelHold(true);
    }
  };

  const onBlur = () => cancelHold(false);

  const onClick = (e: MouseEvent) => {
    e.preventDefault();
    if (stopPropagation) e.stopPropagation();
  };

  const onContextMenu = (e: MouseEvent) => {
    if (isHolding) e.preventDefault();
  };

  button.addEventListener('pointerdown', onPointerDown);
  button.addEventListener('pointerup', onPointerUp);
  button.addEventListener('pointercancel', onPointerCancel);
  button.addEventListener('lostpointercapture', onPointerCancel);
  button.addEventListener('pointerleave', onPointerLeave);
  button.addEventListener('keydown', onKeyDown);
  button.addEventListener('keyup', onKeyUp);
  button.addEventListener('blur', onBlur);
  button.addEventListener('click', onClick);
  button.addEventListener('contextmenu', onContextMenu);

  return () => {
    stopRaf();
    removeHint();
    if (nudgeTimer !== null) {
      window.clearTimeout(nudgeTimer);
      nudgeTimer = null;
    }
    button.classList.remove('holding', 'hold-nudge');
    button.removeEventListener('pointerdown', onPointerDown);
    button.removeEventListener('pointerup', onPointerUp);
    button.removeEventListener('pointercancel', onPointerCancel);
    button.removeEventListener('lostpointercapture', onPointerCancel);
    button.removeEventListener('pointerleave', onPointerLeave);
    button.removeEventListener('keydown', onKeyDown);
    button.removeEventListener('keyup', onKeyUp);
    button.removeEventListener('blur', onBlur);
    button.removeEventListener('click', onClick);
    button.removeEventListener('contextmenu', onContextMenu);
  };
}

/* ==========================================================================
   3. ORIGIN-AWARE MENU
   ========================================================================== */

export function openOriginAwareMenu(
  triggerEl: HTMLElement,
  menuEl: HTMLElement,
  wrapperEl: HTMLElement,
  event?: MouseEvent,
  openClass = 'open'
): void {
  wrapperEl.classList.remove('menu-flip-up', 'menu-align-end');
  menuEl.classList.remove('menu-flip-up', 'menu-align-end');

  const triggerRect = triggerEl.getBoundingClientRect();
  const menuRect = menuEl.getBoundingClientRect();
  const measuredHeight = menuEl.offsetHeight || menuRect.height || 200;
  const measuredWidth = menuEl.offsetWidth || menuRect.width || 180;

  const spaceBelow = window.innerHeight - triggerRect.bottom;
  const spaceAbove = triggerRect.top;
  const neededHeight = Math.min(measuredHeight, 280) + 14;
  const isFlippedUp = spaceBelow < neededHeight && spaceAbove > spaceBelow;

  if (isFlippedUp) {
    wrapperEl.classList.add('menu-flip-up');
    menuEl.classList.add('menu-flip-up');
  }

  const isRtl = document.documentElement.dir === 'rtl';
  const overflowsRight = !isRtl && menuRect.right > window.innerWidth - 10 && menuRect.left > 12;
  const overflowsLeft = isRtl && menuRect.left < 10 && menuRect.right < window.innerWidth - 12;
  const endAnchoredOverflows =
    (isRtl && menuRect.right > window.innerWidth - 10) || (!isRtl && menuRect.left < 10);

  if (overflowsRight || overflowsLeft || endAnchoredOverflows) {
    wrapperEl.classList.add('menu-align-end');
    menuEl.classList.add('menu-align-end');
  }

  const finalMenuRect = menuEl.getBoundingClientRect();
  const triggerCenterX = triggerRect.left + triggerRect.width / 2;
  const hasValidPointerX =
    event && event.clientX > 0 && event.clientX >= triggerRect.left && event.clientX <= triggerRect.right;
  const anchorX = hasValidPointerX ? triggerCenterX * 0.6 + event!.clientX * 0.4 : triggerCenterX;

  const scaleFactor = finalMenuRect.width > 0 && measuredWidth > 0 ? finalMenuRect.width / measuredWidth : 1;
  const rawOriginX = (anchorX - finalMenuRect.left) / scaleFactor;
  const originX = Math.max(12, Math.min(Math.max(12, measuredWidth - 12), rawOriginX));

  menuEl.style.setProperty('--menu-origin-x', `${originX.toFixed(1)}px`);
  menuEl.style.setProperty('--menu-origin-y', isFlippedUp ? '100%' : '0%');
  menuEl.style.setProperty('--menu-offset-y', isFlippedUp ? '8px' : '-8px');

  wrapperEl.classList.add(openClass);
  if (openClass !== 'open') {
    menuEl.classList.add(openClass);
  }
  triggerEl.setAttribute('aria-expanded', 'true');
}

export function closeOriginAwareMenu(
  triggerEl: HTMLElement | null,
  wrapperEl: HTMLElement | null,
  openClass = 'open'
): void {
  if (!wrapperEl) return;
  wrapperEl.classList.remove(openClass);
  triggerEl?.setAttribute('aria-expanded', 'false');
}

/* ==========================================================================
   4. VELOCITY TILT DRAG CONTROLLER
   ========================================================================== */

let transparentDragImg: HTMLImageElement | null = null;

function getTransparentDragImage(): HTMLImageElement {
  if (!transparentDragImg) {
    transparentDragImg = new Image();
    transparentDragImg.src =
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  }
  return transparentDragImg;
}

export class VelocityDragController {
  private ghost: HTMLElement | null = null;
  private rafId: number | null = null;
  private targetX = 0;
  private targetY = 0;
  private smoothX = 0;
  private smoothY = 0;
  private offsetX = 0;
  private offsetY = 0;
  private tilt = 0;

  private onDragOver = (e: DragEvent) => {
    if (e.clientX !== 0 || e.clientY !== 0) {
      this.targetX = e.clientX - this.offsetX;
      this.targetY = e.clientY - this.offsetY;
    }
  };

  private onGlobalEnd = () => {
    this.stop();
  };

  private tick = () => {
    if (!this.ghost) return;

    const dx = this.targetX - this.smoothX;
    const dy = this.targetY - this.smoothY;
    this.smoothX += dx * 0.36;
    this.smoothY += dy * 0.36;

    const desiredTilt = Math.max(-8, Math.min(8, dx * 0.42));
    this.tilt += (desiredTilt - this.tilt) * 0.22;

    this.ghost.style.transform = `translate3d(${this.smoothX.toFixed(1)}px, ${this.smoothY.toFixed(1)}px, 0) rotate(${this.tilt.toFixed(2)}deg) scale(1.03)`;
    this.rafId = requestAnimationFrame(this.tick);
  };

  public start(sourceEl: HTMLElement, dragEvent: DragEvent): void {
    this.stop();

    if (prefersReducedMotion() || window.matchMedia?.('(pointer: coarse)').matches) {
      return;
    }

    const rect = sourceEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    try {
      dragEvent.dataTransfer?.setDragImage(getTransparentDragImage(), 0, 0);
    } catch {
      // Fallback to browser default if setDragImage fails
    }

    const hasPointer = dragEvent.clientX !== 0 || dragEvent.clientY !== 0;
    this.offsetX = hasPointer ? Math.max(0, Math.min(rect.width, dragEvent.clientX - rect.left)) : rect.width / 2;
    this.offsetY = hasPointer ? Math.max(0, Math.min(rect.height, dragEvent.clientY - rect.top)) : rect.height / 2;

    this.smoothX = this.targetX = rect.left;
    this.smoothY = this.targetY = rect.top;
    this.tilt = 0;

    const clone = sourceEl.cloneNode(true) as HTMLElement;
    clone.removeAttribute('id');
    clone.removeAttribute('draggable');
    clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    clone.classList.remove('dragging');
    clone.classList.add('drag-velocity-ghost');
    clone.setAttribute('aria-hidden', 'true');
    clone.style.width = `${rect.width}px`;
    clone.style.height = `${rect.height}px`;
    clone.style.transform = `translate3d(${this.smoothX.toFixed(1)}px, ${this.smoothY.toFixed(1)}px, 0) rotate(0deg) scale(1.03)`;

    document.body.appendChild(clone);
    this.ghost = clone;

    document.addEventListener('dragover', this.onDragOver, true);
    window.addEventListener('dragend', this.onGlobalEnd, true);
    window.addEventListener('drop', this.onGlobalEnd, true);

    this.rafId = requestAnimationFrame(this.tick);
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    document.removeEventListener('dragover', this.onDragOver, true);
    window.removeEventListener('dragend', this.onGlobalEnd, true);
    window.removeEventListener('drop', this.onGlobalEnd, true);
    if (this.ghost) {
      this.ghost.remove();
      this.ghost = null;
    }
  }
}

/* ==========================================================================
   5. SKELETON HANDOFF BUILDERS
   ========================================================================== */

export function renderSidebarProjectsSkeleton(): string {
  return `
    <div class="skeleton-sidebar-list" aria-busy="true">
      <div class="skeleton-block skeleton-sidebar-item"></div>
      <div class="skeleton-block skeleton-sidebar-item" style="width: 88%;"></div>
      <div class="skeleton-block skeleton-sidebar-item" style="width: 74%;"></div>
    </div>
  `;
}

export function renderBoardSkeleton(): string {
  const cardSkeleton = (titleWidth: string, hasMeta = true) => `
    <div class="skeleton-card">
      <div class="skeleton-row" style="justify-content: space-between;">
        <div class="skeleton-block" style="width: 64px; height: 14px; border-radius: 4px;"></div>
        <div class="skeleton-block" style="width: 54px; height: 18px; border-radius: 6px;"></div>
      </div>
      <div class="skeleton-block" style="width: ${titleWidth}; height: 15px;"></div>
      <div class="skeleton-block" style="width: 58%; height: 12px;"></div>
      ${hasMeta ? `
        <div class="skeleton-row" style="justify-content: space-between; margin-top: 6px;">
          <div class="skeleton-block" style="width: 72px; height: 12px;"></div>
          <div class="skeleton-block" style="width: 24px; height: 24px; border-radius: 50%;"></div>
        </div>
      ` : ''}
    </div>
  `;

  return `
    <div class="skeleton-view" aria-busy="true">
      <div class="content-header">
        <div class="skeleton-row" style="gap: 12px;">
          <div class="skeleton-block" style="width: 32px; height: 32px; border-radius: 8px;"></div>
          <div class="skeleton-block" style="width: 210px; height: 28px;"></div>
          <div class="skeleton-block" style="width: 62px; height: 28px; border-radius: 8px;"></div>
        </div>
        <div class="skeleton-row" style="gap: 10px;">
          <div class="skeleton-block" style="width: 210px; height: 38px; border-radius: 8px;"></div>
          <div class="skeleton-block" style="width: 112px; height: 38px; border-radius: 8px;"></div>
        </div>
      </div>

      <div class="toolbar skeleton-toolbar">
        <div class="skeleton-block" style="width: 196px; height: 38px; border-radius: 8px;"></div>
        <div class="skeleton-block" style="width: 128px; height: 38px; border-radius: 8px;"></div>
        <div class="skeleton-block" style="width: 110px; height: 38px; border-radius: 8px;"></div>
        <div class="skeleton-block" style="width: 124px; height: 38px; border-radius: 8px;"></div>
      </div>

      <div class="board-viewport skeleton-board-viewport">
        ${[
          [cardSkeleton('88%'), cardSkeleton('72%', false)],
          [cardSkeleton('92%'), cardSkeleton('64%')],
          [cardSkeleton('78%')],
          [cardSkeleton('84%'), cardSkeleton('70%', false)]
        ]
          .map(
            cards => `
            <div class="column skeleton-column">
              <div class="column-header">
                <div class="skeleton-row" style="gap: 8px;">
                  <div class="skeleton-block" style="width: 10px; height: 10px; border-radius: 50%;"></div>
                  <div class="skeleton-block" style="width: 96px; height: 16px;"></div>
                </div>
                <div class="skeleton-block" style="width: 28px; height: 22px; border-radius: 12px;"></div>
              </div>
              <div class="task-list-container">
                ${cards.join('')}
              </div>
            </div>
          `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderTableSkeleton(): string {
  const row = `
    <div class="skeleton-table-row">
      <div class="skeleton-block" style="width: 72px; height: 14px;"></div>
      <div class="skeleton-block" style="flex: 1; max-width: 320px; height: 14px;"></div>
      <div class="skeleton-block" style="width: 82px; height: 24px; border-radius: 999px;"></div>
      <div class="skeleton-block" style="width: 78px; height: 24px; border-radius: 999px;"></div>
      <div class="skeleton-block" style="width: 26px; height: 26px; border-radius: 50%;"></div>
      <div class="skeleton-block" style="width: 90px; height: 14px;"></div>
    </div>
  `;

  return `
    <div class="skeleton-view" aria-busy="true">
      <div class="content-header">
        <div class="skeleton-row" style="gap: 12px;">
          <div class="skeleton-block" style="width: 32px; height: 32px; border-radius: 8px;"></div>
          <div class="skeleton-block" style="width: 200px; height: 28px;"></div>
        </div>
        <div class="skeleton-row" style="gap: 10px;">
          <div class="skeleton-block" style="width: 210px; height: 38px; border-radius: 8px;"></div>
          <div class="skeleton-block" style="width: 112px; height: 38px; border-radius: 8px;"></div>
        </div>
      </div>

      <div class="toolbar skeleton-toolbar">
        <div class="skeleton-block" style="width: 196px; height: 38px; border-radius: 8px;"></div>
        <div class="skeleton-block" style="width: 120px; height: 38px; border-radius: 8px;"></div>
        <div class="skeleton-block" style="width: 120px; height: 38px; border-radius: 8px;"></div>
      </div>

      <div class="table-viewport">
        ${[0, 1]
          .map(
            () => `
            <div class="table-group-card">
              <div class="table-group-header">
                <div class="skeleton-row" style="gap: 10px;">
                  <div class="skeleton-block" style="width: 12px; height: 12px; border-radius: 50%;"></div>
                  <div class="skeleton-block" style="width: 110px; height: 16px;"></div>
                </div>
                <div class="skeleton-block" style="width: 48px; height: 22px; border-radius: 999px;"></div>
              </div>
              <div class="skeleton-table-rows">
                ${row}${row}${row}
              </div>
            </div>
          `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderBacklogSkeleton(): string {
  const row = `
    <div class="skeleton-backlog-row">
      <div class="skeleton-row" style="gap: 10px; flex: 1;">
        <div class="skeleton-block" style="width: 22px; height: 20px; border-radius: 5px;"></div>
        <div class="skeleton-block" style="width: 68px; height: 14px;"></div>
        <div class="skeleton-block" style="width: 46%; height: 14px;"></div>
      </div>
      <div class="skeleton-row" style="gap: 10px;">
        <div class="skeleton-block" style="width: 90px; height: 26px; border-radius: 6px;"></div>
        <div class="skeleton-block" style="width: 62px; height: 22px; border-radius: 999px;"></div>
        <div class="skeleton-block" style="width: 24px; height: 24px; border-radius: 50%;"></div>
      </div>
    </div>
  `;

  return `
    <div class="skeleton-view" aria-busy="true">
      <div class="content-header">
        <div class="skeleton-row" style="gap: 12px;">
          <div class="skeleton-block" style="width: 32px; height: 32px; border-radius: 8px;"></div>
          <div class="skeleton-block" style="width: 210px; height: 28px;"></div>
        </div>
        <div class="skeleton-row" style="gap: 10px;">
          <div class="skeleton-block" style="width: 112px; height: 38px; border-radius: 8px;"></div>
          <div class="skeleton-block" style="width: 132px; height: 38px; border-radius: 8px;"></div>
        </div>
      </div>

      <div class="backlog-viewport">
        ${[0, 1]
          .map(
            () => `
            <div class="sprint-card">
              <div class="sprint-header">
                <div class="skeleton-row" style="gap: 10px;">
                  <div class="skeleton-block" style="width: 150px; height: 20px;"></div>
                  <div class="skeleton-block" style="width: 64px; height: 22px; border-radius: 999px;"></div>
                </div>
                <div class="skeleton-row" style="gap: 8px;">
                  <div class="skeleton-block" style="width: 72px; height: 26px; border-radius: 999px;"></div>
                  <div class="skeleton-block" style="width: 104px; height: 32px; border-radius: 8px;"></div>
                </div>
              </div>
              <div class="backlog-list">
                ${row}${row}${row}
              </div>
            </div>
          `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderDashboardSkeleton(): string {
  return `
    <div class="skeleton-view" aria-busy="true">
      <div class="content-header">
        <div class="skeleton-row" style="gap: 12px;">
          <div class="skeleton-block" style="width: 32px; height: 32px; border-radius: 8px;"></div>
          <div class="skeleton-block" style="width: 200px; height: 28px;"></div>
        </div>
      </div>

      <div class="dashboard-viewport">
        <div class="stats-grid">
          ${[0, 1, 2, 3]
            .map(
              () => `
              <div class="stat-card">
                <div style="display: flex; flex-direction: column; gap: 10px; flex: 1;">
                  <div class="skeleton-block" style="width: 60%; height: 14px;"></div>
                  <div class="skeleton-block" style="width: 44%; height: 32px;"></div>
                </div>
                <div class="skeleton-block" style="width: 48px; height: 48px; border-radius: 12px;"></div>
              </div>
            `
            )
            .join('')}
        </div>

        <div class="charts-grid">
          <div class="chart-card">
            <div class="skeleton-block" style="width: 160px; height: 18px;"></div>
            <div style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 28px;">
              <div class="skeleton-block" style="width: 156px; height: 156px; border-radius: 50%;"></div>
              <div style="display: flex; flex-direction: column; gap: 12px;">
                <div class="skeleton-block" style="width: 108px; height: 14px;"></div>
                <div class="skeleton-block" style="width: 96px; height: 14px;"></div>
                <div class="skeleton-block" style="width: 102px; height: 14px;"></div>
              </div>
            </div>
          </div>
          <div class="chart-card">
            <div class="skeleton-block" style="width: 180px; height: 18px;"></div>
            <div class="skeleton-block" style="flex: 1; width: 100%; border-radius: 12px;"></div>
          </div>
        </div>
      </div>
    </div>
  `;
}
