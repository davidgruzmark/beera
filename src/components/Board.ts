import { store } from '../store';
import { t } from '../i18n';
import { Task, TaskPriority, TaskStatus, TaskType, AppFilters, Project } from '../types';
import { Icons } from './Icons';
import { escapeHtml, getSprintDaysRemaining } from '../utils';
import {
  VelocityDragController,
  bindHoldToConfirm,
  closeOriginAwareMenu,
  observePillGliderResize,
  openOriginAwareMenu,
  positionPillGlider,
  renderBoardSkeleton
} from '../interactions';

export class Board {
  private container: HTMLElement | null = null;
  private unsubscribe: (() => void) | null = null;
  private activeDragTaskId: string | null = null;
  private handleOutsideClickBound: ((e: MouseEvent) => void) | null = null;
  private handleKeydownBound: ((e: KeyboardEvent) => void) | null = null;
  private disposers: (() => void)[] = [];
  private dragController = new VelocityDragController();
  private wasSkeleton = false;
  private hasMountedOnce = false;
  private lastProjectId: string | null = null;

  constructor() {}

  public mount(container: HTMLElement) {
    this.container = container;
    this.unsubscribe = store.subscribe(() => this.render());
  }

  public unmount() {
    this.clearDisposers();
    this.dragController.stop();
    if (this.handleOutsideClickBound) {
      document.removeEventListener('click', this.handleOutsideClickBound);
      this.handleOutsideClickBound = null;
    }
    if (this.handleKeydownBound) {
      document.removeEventListener('keydown', this.handleKeydownBound);
      this.handleKeydownBound = null;
    }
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

  private getTypeIcon(type: TaskType): string {
    switch (type) {
      case 'bug':
        return Icons.bug(12);
      case 'feature':
        return Icons.feature(12);
      case 'story':
        return Icons.story(12);
      default:
        return Icons.checklist(12);
    }
  }

  private render() {
    if (!this.container) return;

    const activeEl = document.activeElement as HTMLInputElement | null;
    const wasSearchFocused = activeEl?.id === 'board-search';
    const searchCursorPos = wasSearchFocused ? activeEl.selectionStart : null;

    const state = store.getState();
    const project = store.getActiveProject();

    if (state.isHydrating && !project) {
      this.clearDisposers();
      this.container.className = 'main-content';
      this.container.innerHTML = renderBoardSkeleton();
      this.wasSkeleton = true;
      return;
    }

    if (!project) {
      this.clearDisposers();
      this.wasSkeleton = false;
      this.renderEmptyState();
      return;
    }

    const shouldHandoff = this.wasSkeleton || !this.hasMountedOnce || this.lastProjectId !== project.id;
    this.wasSkeleton = false;
    this.hasMountedOnce = true;
    this.lastProjectId = project.id;

    this.container.className = 'main-content';

    const activeSprint = store.getActiveSprint(project);
    const currentUserId = store.getCurrentUserId();

    // Unique tags for filter dropdown
    const allTags = new Set<string>();
    project.tasks.forEach(task => task.tags.forEach(tag => allTags.add(tag)));

    const tagItemButtons = Array.from(allTags)
      .map(
        tag =>
          `<button type="button" class="beera-dropdown-item ${state.filters.tag === tag ? 'active' : ''}" data-value="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`
      )
      .join('');

    const memberItemButtons = project.members
      .map(
        m =>
          `<button type="button" class="beera-dropdown-item ${state.filters.assignee === m.userId ? 'active' : ''}" data-value="${escapeHtml(m.userId)}">${escapeHtml(m.profile.displayName)}</button>`
      )
      .join('');

    // Selected labels for dropdown triggers
    let selectedPriorityLabel = t('board.filter.priority');
    if (state.filters.priority !== 'all') {
      selectedPriorityLabel = t('priority.' + state.filters.priority);
    }

    const selectedTagLabel = state.filters.tag === 'all' ? t('board.filter.tag') : state.filters.tag;

    let selectedAssigneeLabel = t('board.filter.assignee');
    if (state.filters.assignee === 'me') {
      selectedAssigneeLabel = t('board.filter.myTasks');
    } else if (state.filters.assignee !== 'all') {
      const assignedMember = project.members.find(m => m.userId === state.filters.assignee);
      if (assignedMember) selectedAssigneeLabel = assignedMember.profile.displayName;
    }

    // Active Sprint Banner (shown when boardScope === 'active_sprint')
    let sprintBannerHtml = '';
    if (state.filters.boardScope === 'active_sprint') {
      if (activeSprint) {
        const sprintTasks = project.tasks.filter(task => task.sprintId === activeSprint.id);
        const totalPts = sprintTasks.reduce((s, item) => s + (item.storyPoints || 0), 0);
        const donePts = sprintTasks
          .filter(item => item.status === 'done')
          .reduce((s, item) => s + (item.storyPoints || 0), 0);
        const daysLeft = getSprintDaysRemaining(activeSprint);
        const daysLabel =
          daysLeft === null
            ? ''
            : daysLeft >= 0
            ? `${daysLeft} ${t('board.sprint.daysLeft')}`
            : t('board.sprint.overdue');

        sprintBannerHtml = `
          <div class="sprint-banner">
            <div class="sprint-banner-info">
              <span class="sprint-status-pill sprint-status-active">${t('sprint.status.active')}</span>
              <strong style="font-size: 0.98rem;">${escapeHtml(activeSprint.name)}</strong>
              ${activeSprint.goal ? `<span style="color: var(--text-secondary); font-size: 0.85rem;">— ${escapeHtml(activeSprint.goal)}</span>` : ''}
            </div>
            <div class="sprint-banner-meta">
              ${daysLabel ? `<span>${escapeHtml(daysLabel)}</span>` : ''}
              <span class="story-points-badge">${donePts}/${totalPts} ${t('sprint.points')}</span>
              <button type="button" class="btn btn-secondary" id="btn-board-complete-sprint" data-sprint-id="${escapeHtml(activeSprint.id)}" style="padding: 5px 10px; font-size: 0.78rem;">
                ${t('sprint.complete')}
              </button>
            </div>
          </div>
        `;
      } else {
        sprintBannerHtml = `
          <div class="sprint-banner">
            <div class="sprint-banner-info">
              <span style="color: var(--primary); display: flex;">${Icons.sprint(16)}</span>
              <span style="font-size: 0.88rem; color: var(--text-secondary);">${t('board.sprint.none')}</span>
            </div>
            <button type="button" class="btn btn-secondary" id="btn-go-backlog" style="padding: 5px 12px; font-size: 0.8rem;">
              ${t('nav.backlog')}
            </button>
          </div>
        `;
      }
    }

    const hasSearch = state.filters.search.length > 0;
    const isSearchExpanded = wasSearchFocused || hasSearch;

    // Headers and Toolbar HTML
    let html = `
      <div class="content-header">
        <div class="project-details-title">
          <span>${escapeHtml(project.icon)}</span>
          <span>${escapeHtml(project.name)}</span>
          <span class="project-key-title">${escapeHtml(project.key)}</span>
        </div>

        <div class="content-header-actions">
          <div class="board-mode-switcher" id="board-mode-switcher">
            <span class="mode-pill-glider" id="board-mode-glider" aria-hidden="true"></span>
            <button type="button" class="mode-pill ${state.filters.boardScope === 'all' ? 'active' : ''}" data-scope="all">
              ${t('board.mode.all')}
            </button>
            <button type="button" class="mode-pill ${state.filters.boardScope === 'active_sprint' ? 'active' : ''}" data-scope="active_sprint">
              ${t('board.mode.sprint')}
            </button>
          </div>
          <button type="button" class="btn btn-secondary header-action-btn" id="btn-board-share">
            ${Icons.users(15)}
            <span>${t('share.btn')}</span>
          </button>
        </div>
      </div>

      ${sprintBannerHtml}

      <!-- Toolbar with Search and Custom Filters (Centered Arrows & Opens Below) -->
      <div class="toolbar">
        <div class="toolbar-filters">
          <div class="search-input-wrapper ${isSearchExpanded ? 'expanded' : ''} ${hasSearch ? 'has-value' : ''}" id="board-search-wrapper">
            <span class="search-icon" style="display: flex; align-items: center;">${Icons.search(16)}</span>
            <input 
              type="text" 
              class="search-input" 
              id="board-search" 
              placeholder="${t('board.search')}" 
              value="${escapeHtml(state.filters.search)}" 
            />
            <kbd class="search-shortcut-hint" aria-hidden="true">/</kbd>
            <button type="button" class="search-clear-btn" id="btn-board-search-clear" aria-label="${escapeHtml(t('search.clear'))}" title="${escapeHtml(t('search.clear'))}">
              ${Icons.close(13)}
            </button>
          </div>

          <div class="beera-dropdown" id="dropdown-filter-priority">
            <button type="button" class="beera-dropdown-trigger" aria-haspopup="listbox" aria-expanded="false">
              <span class="beera-dropdown-label">${escapeHtml(selectedPriorityLabel)}</span>
              <span class="beera-dropdown-arrow">${Icons.chevronDown(13)}</span>
            </button>
            <div class="beera-dropdown-menu" role="listbox">
              <button type="button" class="beera-dropdown-item ${state.filters.priority === 'all' ? 'active' : ''}" data-value="all">${t('board.filter.priority')}</button>
              <button type="button" class="beera-dropdown-item ${state.filters.priority === 'low' ? 'active' : ''}" data-value="low">${t('priority.low')}</button>
              <button type="button" class="beera-dropdown-item ${state.filters.priority === 'medium' ? 'active' : ''}" data-value="medium">${t('priority.medium')}</button>
              <button type="button" class="beera-dropdown-item ${state.filters.priority === 'high' ? 'active' : ''}" data-value="high">${t('priority.high')}</button>
              <button type="button" class="beera-dropdown-item ${state.filters.priority === 'urgent' ? 'active' : ''}" data-value="urgent">${t('priority.urgent')}</button>
            </div>
          </div>

          <div class="beera-dropdown" id="dropdown-filter-tag">
            <button type="button" class="beera-dropdown-trigger" aria-haspopup="listbox" aria-expanded="false">
              <span class="beera-dropdown-label">${escapeHtml(selectedTagLabel)}</span>
              <span class="beera-dropdown-arrow">${Icons.chevronDown(13)}</span>
            </button>
            <div class="beera-dropdown-menu" role="listbox">
              <button type="button" class="beera-dropdown-item ${state.filters.tag === 'all' ? 'active' : ''}" data-value="all">${t('board.filter.tag')}</button>
              ${tagItemButtons}
            </div>
          </div>

          <div class="beera-dropdown" id="dropdown-filter-assignee">
            <button type="button" class="beera-dropdown-trigger" aria-haspopup="listbox" aria-expanded="false">
              <span class="beera-dropdown-label">${escapeHtml(selectedAssigneeLabel)}</span>
              <span class="beera-dropdown-arrow">${Icons.chevronDown(13)}</span>
            </button>
            <div class="beera-dropdown-menu" role="listbox">
              <button type="button" class="beera-dropdown-item ${state.filters.assignee === 'all' ? 'active' : ''}" data-value="all">${t('board.filter.assignee')}</button>
              ${currentUserId ? `<button type="button" class="beera-dropdown-item ${state.filters.assignee === 'me' ? 'active' : ''}" data-value="me">${t('board.filter.myTasks')}</button>` : ''}
              ${memberItemButtons}
            </div>
          </div>
        </div>
      </div>

      <!-- Board columns viewport -->
      <div class="board-viewport ${shouldHandoff ? 'handoff-enter' : ''}">
    `;

    // Define columns
    const columns: { id: TaskStatus; name: string }[] = [
      { id: 'todo', name: t('column.todo') },
      { id: 'inprogress', name: t('column.inprogress') },
      { id: 'review', name: t('column.review') },
      { id: 'done', name: t('column.done') }
    ];

    // Filter tasks
    const filteredTasks = this.getFilteredTasks(
      project.tasks,
      state.filters,
      activeSprint?.id,
      currentUserId
    );

    columns.forEach(col => {
      const colTasks = filteredTasks.filter(task => task.status === col.id);

      let cardsHtml = '';
      colTasks.forEach(task => {
        cardsHtml += this.renderTaskCard(task, project);
      });

      html += `
        <div class="column column-${col.id}" data-column-status="${col.id}">
          <div class="column-header">
            <div class="column-title-wrap">
              <span class="column-dot"></span>
              <span class="column-name">${col.name}</span>
            </div>
            <span class="column-count">${colTasks.length}</span>
          </div>
          
          <div class="task-list-container" data-status="${col.id}">
            ${cardsHtml}
          </div>

          <!-- Quick Add Task at bottom of column -->
          <div class="quick-add-container">
            <form class="quick-add-form" data-status="${col.id}">
              <input 
                type="text" 
                class="quick-add-input" 
                placeholder="＋ ${t('board.task.add')}..." 
                required 
              />
            </form>
          </div>
        </div>
      `;
    });

    html += `
      </div>
    `;

    this.container.innerHTML = html;

    if (wasSearchFocused) {
      const searchInput = this.container.querySelector('#board-search') as HTMLInputElement | null;
      if (searchInput) {
        searchInput.focus();
        if (searchCursorPos !== null) {
          searchInput.setSelectionRange(searchCursorPos, searchCursorPos);
        }
      }
    }

    this.bindEvents();
  }

  private renderEmptyState() {
    if (!this.container) return;
    this.container.className = 'main-content';
    this.container.innerHTML = `
      <div class="empty-state-container">
        <div class="empty-state-illustration" style="color: var(--primary); display: flex; justify-content: center; margin-bottom: 16px;">${Icons.logo(64)}</div>
        <div class="empty-state-title">${t('project.empty.title')}</div>
        <div class="empty-state-desc">${t('project.empty.desc')}</div>
        <button class="btn btn-primary" id="btn-empty-create-project" style="display: inline-flex; align-items: center; gap: 8px;">
          ${Icons.plus(16)} <span>${t('project.create.title')}</span>
        </button>
      </div>
    `;

    const createBtn = this.container.querySelector('#btn-empty-create-project');
    if (createBtn) {
      createBtn.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('open-new-project-modal'));
      });
    }
  }

  private getFilteredTasks(
    tasks: Task[],
    filters: AppFilters,
    activeSprintId?: string,
    currentUserId?: string | null
  ): Task[] {
    return tasks.filter(task => {
      // Sprint scope filter when active sprint exists
      if (filters.boardScope === 'active_sprint' && activeSprintId) {
        if (task.sprintId !== activeSprintId) return false;
      }

      // Search text match
      const query = filters.search.toLowerCase().trim();
      const matchesSearch =
        query === '' ||
        task.title.toLowerCase().includes(query) ||
        task.description.toLowerCase().includes(query) ||
        task.id.toLowerCase().includes(query);

      // Priority match
      const matchesPriority = filters.priority === 'all' || task.priority === filters.priority;

      // Tag match
      const matchesTag = filters.tag === 'all' || task.tags.includes(filters.tag);

      // Assignee match
      let matchesAssignee = true;
      if (filters.assignee === 'me') {
        matchesAssignee = Boolean(currentUserId && task.assigneeId === currentUserId);
      } else if (filters.assignee !== 'all') {
        matchesAssignee = task.assigneeId === filters.assignee;
      }

      return matchesSearch && matchesPriority && matchesTag && matchesAssignee;
    });
  }

  private renderTaskCard(task: Task, project: Project): string {
    // Due Date alert
    let dueDateHtml = '';
    if (task.dueDate) {
      const today = new Date().toISOString().split('T')[0];
      const isOverdue = task.dueDate < today && task.status !== 'done';
      dueDateHtml = `
        <div class="due-date-indicator ${isOverdue ? 'overdue' : ''}" style="display: inline-flex; align-items: center; gap: 4px;">
          <span style="display: flex;">${Icons.calendar(12)}</span>
          <span>${escapeHtml(task.dueDate)}</span>
          ${isOverdue ? `<span style="color: hsl(var(--hsl-urgent)); display: flex;">${Icons.alert(12)}</span>` : ''}
        </div>
      `;
    }

    // Subtasks Progress
    let progressHtml = '';
    if (task.subTasks.length > 0) {
      const completed = task.subTasks.filter(st => st.completed).length;
      const pct = Math.round((completed / task.subTasks.length) * 100);
      progressHtml = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 10px; font-size: 0.75rem; color: var(--text-secondary);">
          <span style="display: inline-flex; align-items: center; gap: 4px;">
            ${Icons.checklist(12)}
            <span>${completed}/${task.subTasks.length}</span>
          </span>
          <span>${pct}%</span>
        </div>
        <div class="card-progress-bar-container">
          <div class="card-progress-bar" style="width: ${pct}%;"></div>
        </div>
      `;
    }

    // Time logged vs estimated
    let timeHtml = '';
    if (task.estimatedHours > 0 || task.loggedHours > 0) {
      timeHtml = `
        <div class="meta-group" title="${t('task.modal.timeTracking')}" style="display: inline-flex; align-items: center; gap: 4px;">
          <span>${Icons.clock(12)}</span>
          <span dir="ltr">${task.loggedHours}/${task.estimatedHours}h</span>
        </div>
      `;
    }

    // Comments count
    let commentsHtml = '';
    if (task.comments.length > 0) {
      commentsHtml = `
        <div class="meta-group" style="display: inline-flex; align-items: center; gap: 4px;">
          ${Icons.comment(12)}
          <span>${task.comments.length}</span>
        </div>
      `;
    }

    // Story points badge
    const pointsHtml =
      task.storyPoints > 0
        ? `<span class="story-points-badge" title="${t('task.modal.storyPoints')}">${task.storyPoints}</span>`
        : '';

    // Assignee avatar chip
    const assignee = project.members.find(m => m.userId === task.assigneeId)?.profile;
    const assigneeHtml = assignee
      ? `<span class="card-assignee-chip" style="background: ${escapeHtml(assignee.avatarColor || '#f59e0b')};" title="${escapeHtml(assignee.displayName)}">${escapeHtml((assignee.displayName || assignee.email).charAt(0).toUpperCase())}</span>`
      : '';

    // Tags
    let tagsHtml = '';
    if (task.tags.length > 0) {
      tagsHtml = `<div class="task-card-tags">`;
      task.tags.slice(0, 3).forEach(tag => {
        tagsHtml += `<span class="tag-badge">${escapeHtml(tag)}</span>`;
      });
      tagsHtml += `</div>`;
    }

    const taskType = task.taskType || 'task';
    const hasMeta = Boolean(dueDateHtml || timeHtml || commentsHtml || pointsHtml || assigneeHtml);

    return `
      <div class="task-card" draggable="true" data-task-id="${escapeHtml(task.id)}">
        <div class="task-card-header">
          <div class="task-card-badges">
            <span class="badge-type badge-type-${escapeHtml(taskType)}" title="${t('type.' + taskType)}">
              ${this.getTypeIcon(taskType)}
            </span>
            <span class="task-card-key">${escapeHtml(task.id)}</span>
          </div>
          <span class="badge-priority badge-priority-${escapeHtml(task.priority)}">
            ${t('priority.' + task.priority)}
          </span>
        </div>
        <div class="task-card-title">${escapeHtml(task.title)}</div>
        
        ${tagsHtml}
        
        ${progressHtml}

        ${hasMeta ? `
        <div class="task-card-meta">
          ${dueDateHtml}
          <div style="display: flex; align-items: center; gap: 8px; margin-inline-start: auto;">
            ${timeHtml}
            ${commentsHtml}
            ${pointsHtml}
            ${assigneeHtml}
          </div>
        </div>
        ` : ''}
      </div>
    `;
  }

  private bindEvents() {
    if (!this.container) return;
    this.clearDisposers();

    // Tap Pill Glide for Board scope switcher
    const modeSwitcher = this.container.querySelector('#board-mode-switcher') as HTMLElement | null;
    const modeGlider = this.container.querySelector('#board-mode-glider') as HTMLElement | null;
    if (modeSwitcher && modeGlider) {
      const getActivePill = () => modeSwitcher.querySelector('.mode-pill.active') as HTMLElement | null;
      positionPillGlider(modeSwitcher, modeGlider, getActivePill(), 'board-scope-glider', 'x');
      this.disposers.push(
        observePillGliderResize(modeSwitcher, modeGlider, getActivePill, 'board-scope-glider', 'x')
      );
    }

    // Mode switcher (All Tasks vs Active Sprint)
    this.container.querySelectorAll('.mode-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        const scope = btn.getAttribute('data-scope') as 'all' | 'active_sprint';
        if (scope) {
          store.setFilters({ boardScope: scope });
        }
      });
    });

    // Share / Team button
    this.container.querySelector('#btn-board-share')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('open-share-modal'));
    });

    // Go to Backlog CTA
    this.container.querySelector('#btn-go-backlog')?.addEventListener('click', () => {
      store.setView('backlog');
    });

    // Complete Sprint CTA (Hold to Confirm, no native confirm dialog)
    const completeBtn = this.container.querySelector('#btn-board-complete-sprint') as HTMLElement | null;
    if (completeBtn) {
      const sprintId = completeBtn.getAttribute('data-sprint-id');
      if (sprintId) {
        this.disposers.push(
          bindHoldToConfirm(completeBtn, {
            duration: 900,
            variant: 'fill',
            hintText: t('hold.hint'),
            onConfirm: () => store.completeSprint(sprintId)
          })
        );
      }
    }

    // Search Expand & Filter
    const searchWrapper = this.container.querySelector('#board-search-wrapper') as HTMLElement | null;
    const searchInput = this.container.querySelector('#board-search') as HTMLInputElement | null;
    const searchClearBtn = this.container.querySelector('#btn-board-search-clear') as HTMLButtonElement | null;

    if (searchInput && searchWrapper) {
      searchInput.addEventListener('focus', () => {
        searchWrapper.classList.add('expanded');
      });
      searchInput.addEventListener('blur', () => {
        if (searchInput.value.length === 0) {
          searchWrapper.classList.remove('expanded');
        }
      });
      searchInput.addEventListener('input', (e) => {
        const val = (e.target as HTMLInputElement).value;
        store.setFilters({ search: val });
      });
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          if (searchInput.value.length > 0) {
            e.preventDefault();
            e.stopPropagation();
            store.setFilters({ search: '' });
          } else {
            searchInput.blur();
          }
        }
      });
    }

    searchClearBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      store.setFilters({ search: '' });
      const freshInput = this.container?.querySelector('#board-search') as HTMLInputElement | null;
      freshInput?.focus();
    });

    if (this.handleOutsideClickBound) {
      document.removeEventListener('click', this.handleOutsideClickBound);
      this.handleOutsideClickBound = null;
    }
    if (this.handleKeydownBound) {
      document.removeEventListener('keydown', this.handleKeydownBound);
      this.handleKeydownBound = null;
    }

    // Origin-Aware Custom Dropdown Trigger toggles
    this.container.querySelectorAll('.beera-dropdown').forEach(dropdown => {
      const trigger = dropdown.querySelector('.beera-dropdown-trigger') as HTMLElement | null;
      const menu = dropdown.querySelector('.beera-dropdown-menu') as HTMLElement | null;
      if (!trigger || !menu) return;

      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = dropdown.classList.contains('open');
        if (!isOpen) {
          closeOriginAwareMenu(
            document.getElementById('top-bar-avatar'),
            document.getElementById('profile-menu-container')
          );
          this.container?.querySelectorAll('.beera-dropdown.open').forEach(d => {
            if (d !== dropdown) {
              closeOriginAwareMenu(
                d.querySelector('.beera-dropdown-trigger'),
                d as HTMLElement
              );
            }
          });
          openOriginAwareMenu(trigger, menu, dropdown as HTMLElement, e as MouseEvent);
        } else {
          closeOriginAwareMenu(trigger, dropdown as HTMLElement);
        }
      });
    });

    // Close open dropdowns when clicking anywhere outside or pressing Escape
    this.handleOutsideClickBound = (e: MouseEvent) => {
      this.container?.querySelectorAll('.beera-dropdown.open').forEach(d => {
        if (!d.contains(e.target as Node)) {
          closeOriginAwareMenu(d.querySelector('.beera-dropdown-trigger'), d as HTMLElement);
        }
      });
    };
    this.handleKeydownBound = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        this.container?.querySelectorAll('.beera-dropdown.open').forEach(d => {
          closeOriginAwareMenu(d.querySelector('.beera-dropdown-trigger'), d as HTMLElement);
        });
      }
    };
    document.addEventListener('click', this.handleOutsideClickBound);
    document.addEventListener('keydown', this.handleKeydownBound);

    // Custom Priority filter items
    this.container.querySelectorAll('#dropdown-filter-priority .beera-dropdown-item').forEach(item => {
      item.addEventListener('click', () => {
        const dropdown = item.closest('.beera-dropdown') as HTMLElement | null;
        closeOriginAwareMenu(dropdown?.querySelector('.beera-dropdown-trigger') || null, dropdown);
        const val = item.getAttribute('data-value') as TaskPriority | 'all';
        store.setFilters({ priority: val });
      });
    });

    // Custom Tag filter items
    this.container.querySelectorAll('#dropdown-filter-tag .beera-dropdown-item').forEach(item => {
      item.addEventListener('click', () => {
        const dropdown = item.closest('.beera-dropdown') as HTMLElement | null;
        closeOriginAwareMenu(dropdown?.querySelector('.beera-dropdown-trigger') || null, dropdown);
        const val = item.getAttribute('data-value') || 'all';
        store.setFilters({ tag: val });
      });
    });

    // Custom Assignee filter items
    this.container.querySelectorAll('#dropdown-filter-assignee .beera-dropdown-item').forEach(item => {
      item.addEventListener('click', () => {
        const dropdown = item.closest('.beera-dropdown') as HTMLElement | null;
        closeOriginAwareMenu(dropdown?.querySelector('.beera-dropdown-trigger') || null, dropdown);
        const val = item.getAttribute('data-value') || 'all';
        store.setFilters({ assignee: val });
      });
    });

    // Task Card Click (to edit/view details)
    this.container.querySelectorAll('.task-card').forEach(card => {
      card.addEventListener('click', () => {
        const taskId = card.getAttribute('data-task-id');
        if (taskId) {
          window.dispatchEvent(new CustomEvent('open-task-modal', { detail: { taskId } }));
        }
      });
    });

    // Inline task creation
    this.container.querySelectorAll('.quick-add-form').forEach(form => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = form.querySelector('.quick-add-input') as HTMLInputElement;
        const status = form.getAttribute('data-status') as TaskStatus;
        const title = input.value.trim();
        if (title && status) {
          store.addTask(title, status);
          input.value = '';
        }
      });
    });

    // Drag and Drop Event Binding with Velocity Tilt ghost
    this.container.querySelectorAll('.task-card').forEach(card => {
      card.addEventListener('dragstart', (e) => {
        const dragEvent = e as DragEvent;
        this.activeDragTaskId = card.getAttribute('data-task-id');
        card.classList.add('dragging');
        if (dragEvent.dataTransfer) {
          dragEvent.dataTransfer.effectAllowed = 'move';
          dragEvent.dataTransfer.setData('text/plain', this.activeDragTaskId || '');
        }
        this.dragController.start(card as HTMLElement, dragEvent);
      });

      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        this.activeDragTaskId = null;
        this.dragController.stop();
      });
    });

    this.container.querySelectorAll('.column').forEach(column => {
      column.addEventListener('dragover', (e) => {
        e.preventDefault();
        const dragEvent = e as DragEvent;
        if (dragEvent.dataTransfer) {
          dragEvent.dataTransfer.dropEffect = 'move';
        }
        column.classList.add('drag-over');
      });

      column.addEventListener('dragleave', () => {
        column.classList.remove('drag-over');
      });

      column.addEventListener('drop', (e) => {
        e.preventDefault();
        column.classList.remove('drag-over');
        this.dragController.stop();
        const dragEvent = e as DragEvent;
        const taskId = dragEvent.dataTransfer?.getData('text/plain') || this.activeDragTaskId;
        const targetStatus = column.getAttribute('data-column-status') as TaskStatus;

        if (taskId && targetStatus) {
          const dropTargetCard = (e.target as HTMLElement).closest('.task-card');
          if (dropTargetCard) {
            const targetTaskId = dropTargetCard.getAttribute('data-task-id');
            const project = store.getActiveProject();
            if (project && targetTaskId) {
              const colTasks = project.tasks.filter(item => item.status === targetStatus);
              const targetIndex = colTasks.findIndex(item => item.id === targetTaskId);
              store.moveTask(taskId, targetStatus, targetIndex);
              return;
            }
          }
          store.moveTask(taskId, targetStatus);
        }
      });
    });
  }
}
