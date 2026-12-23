import { store } from '../store';
import { t } from '../i18n';
import { Icons } from './Icons';
import { escapeHtml } from '../utils';
import {
  bindHoldToConfirm,
  observePillGliderResize,
  positionPillGlider,
  renderSidebarProjectsSkeleton
} from '../interactions';

export class Sidebar {
  private container: HTMLElement | null = null;
  private unsubscribe: (() => void) | null = null;
  private lastToggledControl: 'theme' | 'lang' | null = null;
  private exportBtnState: 'idle' | 'loading' | 'success' = 'idle';
  private importBtnState: 'idle' | 'loading' | 'success' | 'error' = 'idle';
  private wasHydrating = false;
  private disposers: (() => void)[] = [];
  private timers: number[] = [];

  constructor() {}

  public mount(container: HTMLElement) {
    this.container = container;
    
    // Read saved width and apply as CSS custom property
    const savedWidth = localStorage.getItem('beera_sidebar_width');
    if (savedWidth) {
      document.documentElement.style.setProperty('--sidebar-width', savedWidth);
    }

    this.unsubscribe = store.subscribe(() => this.render());
  }

  public unmount() {
    this.clearDisposers();
    this.timers.forEach(id => window.clearTimeout(id));
    this.timers = [];
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    this.container = null;
  }

  private clearDisposers() {
    this.disposers.forEach(dispose => dispose());
    this.disposers = [];
  }

  private schedule(fn: () => void, ms: number) {
    const id = window.setTimeout(() => {
      this.timers = this.timers.filter(tId => tId !== id);
      fn();
    }, ms);
    this.timers.push(id);
  }

  private render() {
    if (!this.container) return;
    
    const state = store.getState();
    const activeProjectId = state.activeProjectId;

    this.container.classList.add('sidebar');

    const isLoadingProjects = Boolean(state.isHydrating && state.projects.length === 0);
    const shouldHandoffProjects = !isLoadingProjects && this.wasHydrating;
    this.wasHydrating = isLoadingProjects;
    
    let projectsHtml = '';
    if (isLoadingProjects) {
      projectsHtml = renderSidebarProjectsSkeleton();
    } else {
      state.projects.forEach(project => {
        const isActive = project.id === activeProjectId;
        projectsHtml += `
          <div class="project-item ${isActive ? 'active' : ''}" data-project-id="${escapeHtml(project.id)}">
            <div class="project-item-meta">
              <span class="project-icon" style="display: flex; color: var(--primary);">${Icons.project(16)}</span>
              <span class="project-name" title="${escapeHtml(project.name)}">${escapeHtml(project.name)}</span>
              <span class="project-key-badge">${escapeHtml(project.key)}</span>
            </div>
            ${state.projects.length > 1 ? `
              <button type="button" class="project-delete-btn" data-project-id="${escapeHtml(project.id)}" title="${escapeHtml(t('hold.hintDelete'))}" aria-label="${escapeHtml(t('project.delete'))}">
                ✕
              </button>
            ` : ''}
          </div>
        `;
      });
    }

    const activeView = state.currentView;
    const langSquashClass = this.lastToggledControl === 'lang' ? 'toggle-squash-pop' : '';
    const themeSquashClass = this.lastToggledControl === 'theme' ? 'toggle-squash-pop' : '';
    this.lastToggledControl = null;

    const exportStateClass =
      this.exportBtnState === 'loading'
        ? 'is-loading'
        : this.exportBtnState === 'success'
        ? 'is-success'
        : '';
    const exportInner =
      this.exportBtnState === 'loading'
        ? `<span class="btn-spinner" aria-hidden="true"></span><span>${t('btn.working')}</span>`
        : this.exportBtnState === 'success'
        ? `${Icons.check(13)}<span>${t('nav.exported')}</span>`
        : `${Icons.export(12)}<span>${t('nav.export')}</span>`;

    const importStateClass =
      this.importBtnState === 'loading'
        ? 'is-loading'
        : this.importBtnState === 'success'
        ? 'is-success'
        : this.importBtnState === 'error'
        ? 'is-error'
        : '';
    const importInner =
      this.importBtnState === 'loading'
        ? `<span class="btn-spinner" aria-hidden="true"></span><span>${t('btn.working')}</span>`
        : this.importBtnState === 'success'
        ? `${Icons.check(13)}<span>${t('nav.imported')}</span>`
        : this.importBtnState === 'error'
        ? `<span>${t('nav.importFailed')}</span>`
        : `${Icons.import(12)}<span>${t('nav.import')}</span>`;

    this.container.innerHTML = `
      <div class="sidebar-nav" style="margin-top: 0;">
        <div class="sidebar-nav-group" id="sidebar-nav-group">
          <div class="nav-pill-glider" id="sidebar-nav-glider" aria-hidden="true"></div>
          <div class="nav-item ${activeView === 'board' ? 'active' : ''}" data-view="board">
            <span style="display: flex; color: currentColor;">${Icons.board(18)}</span>
            <span>${t('nav.board')}</span>
          </div>
          <div class="nav-item ${activeView === 'table' ? 'active' : ''}" data-view="table">
            <span style="display: flex; color: currentColor;">${Icons.table(18)}</span>
            <span>${t('nav.table')}</span>
          </div>
          <div class="nav-item ${activeView === 'backlog' ? 'active' : ''}" data-view="backlog">
            <span style="display: flex; color: currentColor;">${Icons.layers(18)}</span>
            <span>${t('nav.backlog')}</span>
          </div>
          <div class="nav-item ${activeView === 'dashboard' ? 'active' : ''}" data-view="dashboard">
            <span style="display: flex; color: currentColor;">${Icons.dashboard(18)}</span>
            <span>${t('nav.dashboard')}</span>
          </div>
        </div>
        
        <div class="projects-section-title-wrap" style="display: flex; justify-content: space-between; align-items: center;">
          <div class="projects-section-title">${t('nav.projects')}</div>
          <button class="btn-text" id="btn-new-project" style="display: flex; align-items: center; justify-content: center; cursor: pointer; padding: 4px; border-radius: 4px;" title="${t('nav.newProject')}">
            ${Icons.plus(16)}
          </button>
        </div>
        
        <div class="project-list ${shouldHandoffProjects ? 'handoff-enter' : ''}">
          ${projectsHtml || `<div style="padding: 12px; color: var(--text-muted); font-size: 0.9rem;">${t('project.empty.desc')}</div>`}
        </div>
      </div>
      
      <div class="sidebar-footer">
        <div class="toggle-controls">
          <button type="button" class="toggle-btn ${langSquashClass}" id="btn-toggle-lang" title="${t('nav.lang.' + (state.language === 'en' ? 'he' : 'en'))}" style="display: inline-flex; align-items: center; justify-content: center; gap: 6px;">
            <span class="toggle-icon" style="display: flex;">${Icons.globe(14)}</span>
            <span>${state.language === 'en' ? 'עברית' : 'English'}</span>
          </button>
          <button type="button" class="toggle-btn ${themeSquashClass}" id="btn-toggle-theme" title="${t('nav.theme.' + (state.theme === 'dark' ? 'light' : 'dark'))}" style="display: inline-flex; align-items: center; justify-content: center; gap: 6px;">
            <span class="toggle-icon" style="display: flex;">${state.theme === 'dark' ? Icons.sun(14) : Icons.moon(14)}</span>
            <span>${state.theme === 'dark' ? t('nav.theme.light') : t('nav.theme.dark')}</span>
          </button>
        </div>
        <div style="display: flex; gap: 8px;">
          <button type="button" class="btn btn-secondary btn-progress ${exportStateClass}" id="btn-export-data" style="flex: 1; padding: 8px; font-size: 0.8rem;">
            <span class="btn-progress-bar" aria-hidden="true"></span>
            <span class="btn-progress-content">${exportInner}</span>
          </button>
          <button type="button" class="btn btn-secondary btn-progress ${importStateClass}" id="btn-import-data" style="flex: 1; padding: 8px; font-size: 0.8rem;">
            <span class="btn-progress-bar" aria-hidden="true"></span>
            <span class="btn-progress-content">${importInner}</span>
          </button>
        </div>
        <input type="file" id="import-file-input" style="display: none;" accept=".json" />
      </div>
      <div class="sidebar-resizer" id="sidebar-resizer"></div>
    `;

    this.bindEvents();
  }

  private bindEvents() {
    if (!this.container) return;
    this.clearDisposers();

    // Tap Pill Glide on Sidebar Nav
    const navGroup = this.container.querySelector('#sidebar-nav-group') as HTMLElement | null;
    const navGlider = this.container.querySelector('#sidebar-nav-glider') as HTMLElement | null;
    if (navGroup && navGlider) {
      const getActiveNav = () => navGroup.querySelector('.nav-item.active') as HTMLElement | null;
      positionPillGlider(navGroup, navGlider, getActiveNav(), 'sidebar-nav-glider', 'y');
      this.disposers.push(
        observePillGliderResize(navGroup, navGlider, getActiveNav, 'sidebar-nav-glider', 'y')
      );
    }

    // View switcher (board vs table vs backlog vs dashboard)
    this.container.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', () => {
        const view = item.getAttribute('data-view') as 'board' | 'table' | 'backlog' | 'dashboard';
        store.setView(view);
        window.dispatchEvent(new CustomEvent('close-mobile-sidebar'));
      });
    });

    // Project switching (ignore clicks/holds originating from the delete button or its SVG ring)
    this.container.querySelectorAll('.project-item').forEach(item => {
      item.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        if (target.closest('.project-delete-btn')) return;

        const projectId = item.getAttribute('data-project-id');
        if (projectId) {
          store.setActiveProject(projectId);
          window.dispatchEvent(new CustomEvent('close-mobile-sidebar'));
        }
      });
    });

    // Delete project (Hold to Confirm ring, no native confirm dialog)
    this.container.querySelectorAll('.project-delete-btn').forEach(btn => {
      const projectId = btn.getAttribute('data-project-id');
      if (!projectId) return;
      this.disposers.push(
        bindHoldToConfirm(btn as HTMLElement, {
          duration: 1100,
          variant: 'ring',
          hintText: t('hold.hintDelete'),
          stopPropagation: true,
          onConfirm: () => store.deleteProject(projectId)
        })
      );
    });

    // Toggle Language
    const langBtn = this.container.querySelector('#btn-toggle-lang');
    if (langBtn) {
      langBtn.addEventListener('click', () => {
        this.lastToggledControl = 'lang';
        window.dispatchEvent(new CustomEvent('close-mobile-sidebar'));
        store.toggleLanguage();
      });
    }

    // Toggle Theme
    const themeBtn = this.container.querySelector('#btn-toggle-theme');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        this.lastToggledControl = 'theme';
        store.toggleTheme();
      });
    }

    // New Project Modal open trigger (global event)
    const newProjectBtn = this.container.querySelector('#btn-new-project');
    if (newProjectBtn) {
      newProjectBtn.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('close-mobile-sidebar'));
        window.dispatchEvent(new CustomEvent('open-new-project-modal'));
      });
    }

    // Export Data (Button to Progress)
    const exportBtn = this.container.querySelector('#btn-export-data');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        if (this.exportBtnState !== 'idle') return;
        const dataStr = store.exportData();
        const blob = new Blob([dataStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `antigravity-jira-backup-${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        this.exportBtnState = 'loading';
        this.render();
        this.schedule(() => {
          this.exportBtnState = 'success';
          this.render();
          this.schedule(() => {
            this.exportBtnState = 'idle';
            this.render();
          }, 1500);
        }, 280);
      });
    }

    // Import Data (Button to Progress, no alert popups)
    const importBtn = this.container.querySelector('#btn-import-data');
    const importInput = this.container.querySelector('#import-file-input') as HTMLInputElement;
    if (importBtn && importInput) {
      importBtn.addEventListener('click', () => {
        if (this.importBtnState === 'loading') return;
        importInput.click();
      });

      importInput.addEventListener('change', () => {
        const file = importInput.files?.[0];
        if (!file) return;

        this.importBtnState = 'loading';
        this.render();

        const reader = new FileReader();
        reader.onload = (e) => {
          const content = e.target?.result as string;
          const success = store.importData(content);
          this.importBtnState = success ? 'success' : 'error';
          this.render();
          this.schedule(() => {
            this.importBtnState = 'idle';
            this.render();
          }, 1800);
        };
        reader.onerror = () => {
          this.importBtnState = 'error';
          this.render();
          this.schedule(() => {
            this.importBtnState = 'idle';
            this.render();
          }, 1800);
        };
        reader.readAsText(file);
        importInput.value = '';
      });
    }

    // Initialize sidebar resizing listeners
    this.setupResizer();
  }

  /**
   * Binds custom col-resize dragging event listeners to the edge handle.
   * Calculates delta constraints and handles LTR/RTL drag inversion automatically.
   */
  private setupResizer() {
    if (!this.container) return;
    const resizer = this.container.querySelector('#sidebar-resizer') as HTMLElement;
    if (!resizer) return;

    let startX = 0;
    let startWidth = 0;

    const onMouseMove = (e: MouseEvent) => {
      const deltaX = e.clientX - startX;
      const isRtl = document.documentElement.dir === 'rtl';
      // In RTL, dragging left (negative deltaX) increases width, dragging right decreases width
      const multiplier = isRtl ? -1 : 1;
      const newWidth = startWidth + deltaX * multiplier;
      
      // Limit sidebar width between 200px and 480px to protect responsive column layout
      const constrainedWidth = Math.max(200, Math.min(480, newWidth));
      
      document.documentElement.style.setProperty('--sidebar-width', `${constrainedWidth}px`);
      localStorage.setItem('beera_sidebar_width', `${constrainedWidth}px`);
    };

    const onMouseUp = () => {
      resizer.classList.remove('dragging');
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      
      // Re-enable text selection and clear global cursor lock
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    resizer.addEventListener('mousedown', (e) => {
      e.preventDefault(); // prevent unwanted text highlighting during resize
      startX = e.clientX;
      startWidth = this.container!.getBoundingClientRect().width;
      resizer.classList.add('dragging');
      
      // Lock global document cursor and disable selection
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    });
  }
}
