import { store } from '../store';
import { t } from '../i18n';
import { Icons } from './Icons';
import { escapeHtml } from '../utils';
import { isSupabaseConfigured } from '../supabase';

export class AuthModal {
  private backdrop: HTMLElement | null = null;
  private unsubscribe: (() => void) | null = null;
  private mode: 'signin' | 'signup' = 'signin';
  private errorMsg: string | null = null;
  private infoMsg: string | null = null;
  private submitState: 'idle' | 'loading' | 'success' | 'error' = 'idle';
  private resetTimer: number | null = null;
  private rememberMe = localStorage.getItem('beera_remember_me') !== 'false';
  private savedEmail = localStorage.getItem('beera_saved_email') || '';

  public mount(backdropElement: HTMLElement) {
    this.backdrop = backdropElement;
    this.unsubscribe = store.subscribe((state) => {
      if (!isSupabaseConfigured || state.syncStatus !== 'unauthenticated') {
        this.backdrop?.classList.remove('active');
        this.submitState = 'idle';
        this.clearResetTimer();
      } else {
        this.backdrop?.classList.add('active');
        this.render();
      }
    });
  }

  public unmount() {
    this.clearResetTimer();
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    if (this.backdrop) {
      this.backdrop.classList.remove('active');
      this.backdrop.innerHTML = '';
      this.backdrop = null;
    }
  }

  private clearResetTimer() {
    if (this.resetTimer !== null) {
      window.clearTimeout(this.resetTimer);
      this.resetTimer = null;
    }
  }

  private render() {
    if (!this.backdrop) return;

    const isSignin = this.mode === 'signin';

    const btnStateClass =
      this.submitState === 'loading'
        ? 'is-loading'
        : this.submitState === 'success'
        ? 'is-success'
        : this.submitState === 'error'
        ? 'is-error'
        : '';

    const btnContent =
      this.submitState === 'loading'
        ? `<span class="btn-spinner" aria-hidden="true"></span><span>${isSignin ? t('auth.signingIn') : t('auth.creating')}</span>`
        : this.submitState === 'success'
        ? `${Icons.check(15)}<span>${t('btn.done')}</span>`
        : `<span>${isSignin ? t('auth.btn.signin') : t('auth.btn.signup')}</span>`;

    this.backdrop.innerHTML = `
      <div class="modal-card modal-card-small" style="max-width: 420px;">
        <div class="modal-header" style="justify-content: center; flex-direction: column; gap: 8px; text-align: center; padding-bottom: 12px;">
          <div style="color: var(--primary); display: flex; align-items: center; justify-content: center;">
            ${Icons.beer(36)}
          </div>
          <h3 style="margin: 0; font-size: 1.35rem;">${isSignin ? t('auth.title.signin') : t('auth.title.signup')}</h3>
          <p style="margin: 0; font-size: 0.85rem; color: var(--text-secondary);">${t('auth.subtitle')}</p>
        </div>

        <div class="modal-body" style="padding-top: 16px;">
          ${this.errorMsg ? `
            <div style="background: hsla(var(--hsl-urgent), 0.14); border: 1px solid hsl(var(--hsl-urgent)); color: hsl(var(--hsl-urgent)); padding: 10px 12px; border-radius: 8px; font-size: 0.85rem; margin-bottom: 14px;">
              ${escapeHtml(this.errorMsg)}
            </div>
          ` : ''}

          ${this.infoMsg ? `
            <div style="background: hsla(var(--hsl-done), 0.14); border: 1px solid hsl(var(--hsl-done)); color: hsl(var(--hsl-done)); padding: 10px 12px; border-radius: 8px; font-size: 0.85rem; margin-bottom: 14px;">
              ${escapeHtml(this.infoMsg)}
            </div>
          ` : ''}

          <form id="form-auth" style="display: flex; flex-direction: column; gap: 14px;">
            <div class="form-group">
              <label class="form-label" for="auth-email-input">${t('auth.email')}</label>
              <input
                type="email"
                class="form-input"
                id="auth-email-input"
                placeholder="you@example.com"
                value="${escapeHtml(this.savedEmail)}"
                autocomplete="email"
                required
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="auth-password-input">${t('auth.password')}</label>
              <input
                type="password"
                class="form-input"
                id="auth-password-input"
                placeholder="••••••••"
                minlength="6"
                autocomplete="${isSignin ? 'current-password' : 'new-password'}"
                required
              />
            </div>

            <div class="form-row" style="display: flex; align-items: center; justify-content: space-between; margin: -2px 0 2px 0;">
              <label class="beera-switch" for="auth-remember-me">
                <input
                  type="checkbox"
                  id="auth-remember-me"
                  class="beera-switch-input"
                  ${this.rememberMe ? 'checked' : ''}
                />
                <span class="beera-switch-track" aria-hidden="true">
                  <span class="beera-switch-thumb"></span>
                </span>
                <span class="beera-switch-label">${t('auth.rememberMe')}</span>
              </label>
            </div>

            <button
              type="submit"
              class="btn btn-primary btn-progress ${btnStateClass}"
              id="btn-auth-submit"
              style="width: 100%; justify-content: center; padding: 12px; margin-top: 4px;"
              ${this.submitState === 'loading' ? 'disabled' : ''}
            >
              <span class="btn-progress-bar" aria-hidden="true"></span>
              <span class="btn-progress-content">${btnContent}</span>
            </button>
          </form>

          <div style="text-align: center; margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border-color);">
            <button
              type="button"
              class="btn-text"
              id="btn-auth-switch-mode"
              style="color: var(--primary); font-size: 0.85rem; cursor: pointer; background: none; border: none;"
            >
              ${isSignin ? t('auth.switch.toSignup') : t('auth.switch.toSignin')}
            </button>
          </div>
        </div>
      </div>
    `;

    this.bindEvents();
  }

  private bindEvents() {
    if (!this.backdrop) return;

    const form = this.backdrop.querySelector('#form-auth') as HTMLFormElement | null;
    const switchBtn = this.backdrop.querySelector('#btn-auth-switch-mode') as HTMLButtonElement | null;
    const rememberInput = this.backdrop.querySelector('#auth-remember-me') as HTMLInputElement | null;

    rememberInput?.addEventListener('change', () => {
      this.rememberMe = rememberInput.checked;
      localStorage.setItem('beera_remember_me', this.rememberMe ? 'true' : 'false');
      const track = this.backdrop?.querySelector('.beera-switch-track');
      if (track) {
        track.classList.remove('squash-animate');
        void (track as HTMLElement).offsetWidth;
        track.classList.add('squash-animate');
      }
    });

    switchBtn?.addEventListener('click', () => {
      this.clearResetTimer();
      this.mode = this.mode === 'signin' ? 'signup' : 'signin';
      this.submitState = 'idle';
      this.errorMsg = null;
      this.infoMsg = null;
      this.render();
    });

    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.submitState === 'loading') return;

      const emailInput = this.backdrop?.querySelector('#auth-email-input') as HTMLInputElement | null;
      const passwordInput = this.backdrop?.querySelector('#auth-password-input') as HTMLInputElement | null;
      const email = emailInput?.value.trim() || '';
      const password = passwordInput?.value || '';

      if (!email || !password) return;

      const rememberEl = this.backdrop?.querySelector('#auth-remember-me') as HTMLInputElement | null;
      const remember = rememberEl ? rememberEl.checked : true;
      this.rememberMe = remember;
      localStorage.setItem('beera_remember_me', remember ? 'true' : 'false');
      if (remember) {
        localStorage.setItem('beera_saved_email', email);
        this.savedEmail = email;
      } else {
        localStorage.removeItem('beera_saved_email');
        this.savedEmail = '';
      }

      this.clearResetTimer();
      this.submitState = 'loading';
      this.errorMsg = null;
      this.infoMsg = null;
      this.render();

      if (this.mode === 'signin') {
        const { error } = await store.signIn(email, password);
        if (error) {
          this.submitState = 'error';
          this.errorMsg = error;
          this.render();
          this.resetTimer = window.setTimeout(() => {
            this.submitState = 'idle';
            this.resetTimer = null;
            this.render();
          }, 650);
        } else {
          this.submitState = 'success';
          this.render();
        }
      } else {
        const { error, needsConfirmation } = await store.signUp(email, password);
        if (error) {
          this.submitState = 'error';
          this.errorMsg = error;
          this.render();
          this.resetTimer = window.setTimeout(() => {
            this.submitState = 'idle';
            this.resetTimer = null;
            this.render();
          }, 650);
        } else if (needsConfirmation) {
          this.submitState = 'success';
          this.infoMsg = t('auth.signup.checkEmail');
          this.mode = 'signin';
          this.render();
          this.resetTimer = window.setTimeout(() => {
            this.submitState = 'idle';
            this.resetTimer = null;
            this.render();
          }, 1500);
        } else {
          this.submitState = 'success';
          this.render();
        }
      }
    });
  }
}
