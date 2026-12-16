/**
 * @typedef {Object} Todo
 * @property {number} id - Auto-generated unique identifier (IndexedDB autoIncrement)
 * @property {string} text - Task description
 * @property {number} createdAt - Unix timestamp of task creation
 * @property {number} [completedAt] - Unix timestamp when task was completed (null if not completed)
 * @property {number} completed - Completion flag: 0 (active) or 1 (completed)
 * @property {number} deleted - Deletion flag: 0 (active) or 1 (trashed)
 * @property {number | null} deletedAt - Unix timestamp when task was deleted (null if not deleted)
 * @property {string | null} repeat - Repeat schedule: 'daily' | 'weekly' | 'biweekly' (twice weekly) | 'monthly' | 'biyearly' | 'yearly' | 'by-deadline' | '30s' (legacy) | '' | null
 * @property {number} [repeatIntervalMs] - Frozen interval in ms for 'by-deadline' repeats (deadline − now at creation)
 * @property {string} notes - Free-form notes
 * @property {Array<{id: string, text: string, done: boolean}>} subtasks - Simple checklist
 * @property {Array<{id: string, name: string, type: string, size: number, blob: Blob}>} attachments - File attachments
 * @property {'high' | 'medium' | 'low'} importance - Task priority level
 * @property {number | null} deadline - Unix timestamp of deadline (null if none)
 * @property {string | null} duration - Duration string: '5' | '10' | '30' | '60' | 'multi' | null
 * @property {number} [nextRepeatDate] - Next cycle timestamp for repeatable tasks (active or completed); deleted, never nulled
 * @property {number} repeatStack - Count of crossed cycles stacked while the task was still active (0 when none)
 * @property {number | null} [timerStartedAt] - Unix timestamp of the running focus session (only one app-wide); absent/null when idle
 * @property {number} [sprintTargetMs] - One-cycle target override (🏃 sprint button); cleared when the session banks
 * @property {number} [sprintStartedAt] - Timestamp of the last sprint pick; restarts the visible session clock from 0
 * @property {number} [timeSpentMs] - Milliseconds accumulated in the current focus cycle (reset on completion / re-emergence)
 * @property {Array<{startedAt: number, ms: number}>} [sessions] - Banked focus sessions; permanent history, survives cycle resets
 * @property {number} profileId - ID of the profile this todo belongs to
 */

// ── DOM References ─────────────────────────────────────────────

/** @type {HTMLDialogElement} */
const dialog = document.getElementById('add-task-dialog');

/** @type {HTMLButtonElement} */
const addBtn = document.getElementById('add-btn');

/** @type {HTMLFormElement} */
const todoForm = document.getElementById('todo-form');

/** @type {HTMLInputElement} */
const todoInput = document.getElementById('todo-input');

/** @type {HTMLSelectElement} */
const repeatSelect = document.getElementById('repeat-select');

/** @type {HTMLElement} */
const repeatHint = document.getElementById('repeat-hint');

/** @type {HTMLSelectElement} */
const importanceSelect = document.getElementById('importance-select');

/** @type {HTMLInputElement} */
const deadlineInput = document.getElementById('deadline-input');

/** @type {HTMLSelectElement} */
const durationSelect = document.getElementById('duration-select');

/** @type {HTMLTextAreaElement} */
const notesInput = document.getElementById('notes-input');

/** @type {HTMLUListElement} */
const subtaskList = document.getElementById('subtask-list');

/** @type {HTMLInputElement} */
const subtaskInput = document.getElementById('subtask-input');

/** @type {HTMLButtonElement} */
const subtaskAddBtn = document.getElementById('subtask-add-btn');

/** @type {HTMLInputElement} */
const attachmentInput = document.getElementById('attachment-input');

/** @type {HTMLUListElement} */
const attachmentList = document.getElementById('attachment-list');

/** @type {HTMLElement} */
const attachmentGallery = document.getElementById('attachment-gallery');

/** @type {HTMLElement} */
const galleryTrack = document.getElementById('gallery-track');

/** @type {HTMLButtonElement} */
const galleryPrev = document.getElementById('gallery-prev');

/** @type {HTMLButtonElement} */
const galleryNext = document.getElementById('gallery-next');

/** @type {HTMLElement} */
const galleryCounter = document.getElementById('gallery-counter');

/** @type {HTMLElement} */
const todoList = document.getElementById('todo-list');
if (!todoList) console.error('todoList is null!');

/** @type {HTMLElement} */
const activeListEl = document.getElementById('active-list');

/** @type {HTMLElement} */
const footer = document.getElementById('footer');

/** @type {HTMLElement} */
const countEl = document.getElementById('count');

/** @type {HTMLDialogElement} */
const settingsDialog = document.getElementById('settings-dialog');

/** @type {HTMLElement} */
const settingsClose = document.getElementById('settings-close');

/** @type {HTMLElement} */
const settingsDeletedList = document.getElementById('settings-deleted-list');

/** @type {HTMLElement} */
const settingsPagination = document.getElementById('settings-pagination');

/** @type {HTMLDialogElement} */
const confirmDialog = document.getElementById('confirm-dialog');

/** @type {HTMLElement} */
const confirmMessage = document.getElementById('confirm-message');

/** @type {HTMLButtonElement} */
const confirmCancel = document.getElementById('confirm-cancel');

/** @type {HTMLButtonElement} */
const confirmOk = document.getElementById('confirm-ok');

/** Items per page for completed and trash views. */
/** @type {HTMLButtonElement} */
const dialogCancel = document.getElementById('dialog-cancel');

/** @type {HTMLButtonElement} */
const dialogDelete = document.getElementById('dialog-delete');

/** @type {HTMLElement} */
const dialogSubmit = document.querySelector('#add-task-dialog .dialog-submit');

/** @type {HTMLButtonElement} */
const filterToggle = document.getElementById('filter-toggle');

/** @type {HTMLElement} */
const filtersPanel = document.querySelector('.filters');

// ── IndexedDB Setup ──────────────────────────────────────────

/** @type {string} */
const DB_NAME = 'TodoAppDB';

/** @type {number} */
const DB_VERSION = 4;

/** @type {string} */
const STORE_NAME = 'todos';

/** @type {string} */
const PROFILES_STORE_NAME = 'profiles';

/** @type {string} */
const SFX_STORE_NAME = 'sfx';

/** @type {IDBDatabase | null} */
let db = null;

/** @type {Todo[]} */
let active = [];

/** @type {Todo[]} */
let completed = [];

/** @type {Todo[]} */
let deleted = [];

/** @type {number | null} */
let currentProfileId = null;

/** @type {number | null} */
let editingTodoId = null;

/** Working subtask list for the dialog. Deep-copied into the todo on save. */
let dialogSubtasks = [];

/** Working attachment list for the dialog. Each: {id, name, type, size, blob}. */
let dialogAttachments = [];

/** Object URLs created for image thumbnails; revoked on re-render/close. */
let attachmentThumbUrls = [];

/** @type {'notifications'|'data'|'personalization'|'trash'} */
let activeSettingsTab = 'notifications';

/** Items per page for completed and trash views. */
const PAGE_SIZE = 10;

/** @type {number} */
let completedPage = 1;

/** @type {number} */
let trashPage = 1;

// ── Confirm Dialog ────────────────────────────────────────────

/**
 * Shows the confirm dialog and resolves with the user's choice.
 * @param {string} message - The message shown in the dialog.
 * @param {boolean} [danger] - Style the confirm button as a destructive action.
 * @returns {Promise<boolean>} True if the user confirmed.
 */
function showConfirm(message, danger = false) {
  return new Promise(resolve => {
    confirmMessage.textContent = message;
    confirmOk.classList.toggle('danger', danger);
    confirmCancel.className = danger ? 'dialog-neutral' : 'dialog-cancel';
    let settled = false;
    const settle = (result) => {
      if (settled) return;
      settled = true;
      confirmDialog.close();
      resolve(result);
    };
    confirmOk.onclick = () => settle(true);
    confirmCancel.onclick = () => settle(false);
    confirmDialog.onclose = () => settle(false);
    confirmDialog.showModal();
  });
}

/**
 * Inserts `item` into a sorted array at the correct position using binary search.
 * Mutates the array in place.
 * @template T
 * @param {T[]} arr - A sorted array
 * @param {T} item - Item to insert
 * @param {(a: T, b: T) => number} compare - Compare function returning <0 if a < b, >0 if a > b
 */
function binaryInsert(arr, item, compare) {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (compare(arr[mid], item) < 0) lo = mid + 1;
    else hi = mid;
  }
  arr.splice(lo, 0, item);
}


/**
 * Creates the 'todos' and 'profiles' object stores with their indexes on the given database.
 * @param {IDBDatabase} database
 */
function createStore(database) {
  const store = database.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
  store.createIndex('deleted', 'deleted', { unique: false });
  store.createIndex('completed', 'completed', { unique: false });
  store.createIndex('createdAt', 'createdAt', { unique: false });
  store.createIndex('completedAt', 'completedAt', { unique: false });
  store.createIndex('profileId', 'profileId', { unique: false });
  store.createIndex('nextRepeatDate', 'nextRepeatDate', { unique: false });

  const profilesStore = database.createObjectStore(PROFILES_STORE_NAME, { keyPath: 'id', autoIncrement: true });
  profilesStore.createIndex('name', 'name', { unique: false });
}

/**
 * v1 → v2 migration: adds the 'profileId' index to todos, ensures the 'profiles' store
 * exists, creates a 'Default' profile, and assigns all existing todos to it.
 * @param {IDBDatabase} database
 * @param {IDBTransaction} tx - The versionchange transaction
 */
function migrateToV2(database, tx) {
  if (!database.objectStoreNames.contains(PROFILES_STORE_NAME)) {
    const profilesStore = database.createObjectStore(PROFILES_STORE_NAME, { keyPath: 'id', autoIncrement: true });
    profilesStore.createIndex('name', 'name', { unique: false });
  }

  const todosStore = tx.objectStore(STORE_NAME);
  if (!todosStore.indexNames.contains('profileId')) {
    todosStore.createIndex('profileId', 'profileId', { unique: false });
  }

  const defaultProfileReq = tx.objectStore(PROFILES_STORE_NAME).add({ name: 'Default' });
  defaultProfileReq.onsuccess = () => {
    const profileId = defaultProfileReq.result;
    const cursorReq = todosStore.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      if (cursor.value.profileId == null) {
        cursor.update({ ...cursor.value, profileId });
      }
      cursor.continue();
    };
  };
  defaultProfileReq.onerror = () => console.error('Failed to create Default profile during migration:', defaultProfileReq.error);
}

/**
 * v2 → v3 migration: adds the 'nextRepeatDate' index to todos so due
 * repeatable tasks can be queried without scanning the whole store.
 * @param {IDBTransaction} tx - The versionchange transaction
 */
function migrateToV3(tx) {
  const todosStore = tx.objectStore(STORE_NAME);
  if (!todosStore.indexNames.contains('nextRepeatDate')) {
    todosStore.createIndex('nextRepeatDate', 'nextRepeatDate', { unique: false });
  }
}

/**
 * Handles database version upgrades.
 * @param {Event} event - The versionchange event
 */
function onUpgradeNeeded(event) {
  const database = event.target.result;
  const oldVersion = event.oldVersion;

  if (oldVersion < 1) {
    createStore(database);
  }

  if (oldVersion < 2) {
    migrateToV2(database, event.target.transaction);
  }

  if (oldVersion < 3) {
    migrateToV3(event.target.transaction);
  }

  if (oldVersion < 4) {
    if (!database.objectStoreNames.contains(SFX_STORE_NAME)) {
      database.createObjectStore(SFX_STORE_NAME, { keyPath: 'id' });
    }
  }
}

/**
 * Shows a banner when a DB version upgrade is blocked by another open tab.
 * Removed automatically once the blocked open succeeds.
 */
function showBlockedBanner() {
  if (document.getElementById('db-blocked-banner')) return;
  const banner = document.createElement('div');
  banner.id = 'db-blocked-banner';
  banner.textContent =
    'Another tab has this app open and is blocking a database update. '
    + 'Close or reload the other tab — this page will continue automatically.';
  document.body.appendChild(banner);
}

/**
 * Opens the IndexedDB database, running any needed upgrades.
 * @returns {Promise<void>}
 */
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = onUpgradeNeeded;

    request.onsuccess = () => {
      document.getElementById('db-blocked-banner')?.remove();
      db = request.result;
      resolve();
    };

    request.onerror = () => reject(request.error);

    request.onblocked = () => {
      console.warn('DB upgrade blocked — another tab has the DB open. Close it and reload.');
      showBlockedBanner();
    };
  });
}

/**
 * Inserts or updates a todo in the store.
 * @param {Todo} todo
 * @returns {Promise<number>} The stored key (id).
 */
function dbPut(todo) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const request = store.put(todo);
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Inserts a new todo into the store (autoIncrement ID).
 * @param {Todo} todo
 * @returns {Promise<number>} The assigned ID.
 */
function dbAdd(todo) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const request = store.add(todo);
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Deletes a todo by ID.
 * @param {number} id
 * @returns {Promise<void>}
 */
function dbDelete(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Retrieves all todos for a profile, split into active/completed/deleted arrays.
 * @param {number} profileId - Profile to load todos for
 * @returns {Promise<{active: Todo[], completed: Todo[], deleted: Todo[]}>}
 */
function dbGet(profileId) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).index('profileId').getAll(profileId);
    request.onsuccess = () => {
      const all = request.result;
      const active = [], completed = [], deleted = [];
      for (const todo of all) {
        if (todo.deleted === 1) deleted.push(todo);
        else if (todo.completed === 1) completed.push(todo);
        else active.push(todo);
      }
      resolve({ active, completed, deleted });
    };
    request.onerror = () => reject(request.error);
  });
}

/**
 * Retrieves all profiles from the store.
 * @returns {Promise<{id: number, name: string}[]>}
 */
function dbGetProfiles() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROFILES_STORE_NAME, 'readonly');
    const request = tx.objectStore(PROFILES_STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Saves a profile (insert or update).
 * @param {{id?: number, name: string}} profile
 * @returns {Promise<number>}
 */
function dbPutProfile(profile) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROFILES_STORE_NAME, 'readwrite');
    const store = tx.objectStore(PROFILES_STORE_NAME);
    const obj = profile.id ? profile : { name: profile.name };
    const request = profile.id ? store.put(obj) : store.add(obj);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Deletes a profile by ID.
 * @param {number} id
 * @returns {Promise<void>}
 */
function dbDeleteProfile(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PROFILES_STORE_NAME, 'readwrite');
    tx.objectStore(PROFILES_STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Counts todos belonging to a profile.
 * @param {number} profileId
 * @returns {Promise<number>}
 */
function dbCountProfileTodos(profileId) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).index('profileId').count(profileId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Deletes all todos belonging to a profile.
 * @param {number} profileId
 * @returns {Promise<void>}
 */
function dbDeleteProfileTodos(profileId) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const index = tx.objectStore(STORE_NAME).index('profileId');
    const cursorReq = index.openCursor(IDBKeyRange.only(profileId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Returns all todos across all profiles.
 * @returns {Promise<Object[]>}
 */
function dbGetAllTodos() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Returns all todos whose `nextRepeatDate` is at or before `nowMs`, via
 * the `nextRepeatDate` index (records without one are excluded).
 * @param {number} nowMs - Upper bound (inclusive), ms since epoch.
 * @returns {Promise<Object[]>}
 */
function dbGetDueTodos(nowMs) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const index = tx.objectStore(STORE_NAME).index('nextRepeatDate');
    const request = index.getAll(IDBKeyRange.upperBound(nowMs));
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

/** @type {number | null} */
let editingProfileId = null;

/**
 * Renders the profiles list in the settings panel.
 */
async function renderProfiles() {
  const list = document.getElementById('settings-profiles-list');
  if (!list) return;
  list.innerHTML = '';
  const profiles = await dbGetProfiles();

  if (profiles.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty-state';
    empty.textContent = 'No profiles yet.';
    list.appendChild(empty);
    return;
  }

  for (const profile of profiles) {
    const li = document.createElement('li');
    li.className = 'profile-item' + (profile.id === currentProfileId ? ' active' : '');
    li.dataset.id = profile.id;
    li.innerHTML = `
      <span class="profile-name">${escapeHtml(profile.name)}</span>
      <div class="profile-actions">
        ${profile.id === currentProfileId
          ? '<span class="profile-active-badge">Active</span>'
          : `<button class="settings-action-btn profile-load-btn" data-action="load" data-id="${profile.id}">Load</button>`}
        <button class="settings-action-btn profile-export-btn" data-action="export" data-id="${profile.id}">Export</button>
        <button class="settings-action-btn profile-edit-btn" data-action="edit" data-id="${profile.id}">Edit</button>
        <button class="settings-action-btn danger profile-delete-btn" data-action="delete" data-id="${profile.id}">Delete</button>
      </div>
    `;
    list.appendChild(li);
  }
}

/**
 * Opens the profile dialog for adding or editing.
 * @param {number|null} id - Profile ID to edit, or null for new
 */
function openProfileDialog(id = null) {
  editingProfileId = id;
  const dialog = document.getElementById('profile-dialog');
  const title = document.getElementById('profile-dialog-title');
  const input = document.getElementById('profile-name-input');
  const saveBtn = document.getElementById('profile-save-btn');

  if (id !== null) {
    dbGetProfiles().then(profiles => {
      const profile = profiles.find(p => p.id === id);
      if (profile) {
        title.textContent = 'Edit Profile';
        input.value = profile.name;
        saveBtn.textContent = 'Save';
      }
    });
  } else {
    title.textContent = 'New Profile';
    input.value = '';
    saveBtn.textContent = 'Add';
  }
  dialog.showModal();
}

/**
 * Saves the profile from the dialog.
 */
async function saveProfile() {
  const input = document.getElementById('profile-name-input');
  const name = input.value.trim();
  if (!name) return;

  try {
    await dbPutProfile({ id: editingProfileId, name });
    document.getElementById('profile-dialog').close();
    renderProfiles();
  } catch (err) {
    console.error('Failed to save profile:', err);
  }
}

/**
 * Deletes a profile and all of its todos after confirmation.
 * @param {number} id
 */
async function deleteProfile(id) {
  if (id === currentProfileId) {
    alert('Cannot delete the active profile.');
    return;
  }
  const profiles = await dbGetProfiles();
  if (profiles.length <= 1) {
    alert('Cannot delete the last profile.');
    return;
  }
  const todoCount = await dbCountProfileTodos(id);
  const taskWord = todoCount === 1 ? 'task' : 'tasks';
  if (!(await showConfirm(`Delete this profile and its ${todoCount} ${taskWord}? This cannot be undone.`, true))) return;
  try {
    await dbDeleteProfileTodos(id);
    await dbDeleteProfile(id);
    renderProfiles();
  } catch (err) {
    console.error('Failed to delete profile:', err);
  }
}

/**
 * Switches to the given profile: loads its todos into memory,
 * resets pagination/urgency state, and re-renders the UI.
 * @param {number} id
 */
async function loadProfile(id) {
  if (id === currentProfileId) return;
  await activateProfile(id);
}

/**
 * Loads the given profile into memory and re-renders, even when it is
 * already the active profile.
 * @param {number} id
 */
async function activateProfile(id) {
  currentProfileId = id;
  localStorage.setItem('activeProfile', String(id));
  const reemergeResult = await runScheduledReemergence();
  ({ active, completed, deleted } = await dbGet(currentProfileId));
  active.sort((a, b) => b.createdAt - a.createdAt);
  completed.sort((a, b) => b.completedAt - a.completedAt);
  completedPage = 1;
  trashPage = 1;
  lastUrgencyMap.clear();
  active.forEach(todo => lastUrgencyMap.set(todo.id, calculateUrgency(todo.deadline, todo.duration)));
  notifyLoadEvents(reemergeResult);
  render();
  renderProfiles();
  // Focus view belongs to the old profile — close it; resume the tick if
  // this profile has a persisted running session (wall-clock keeps counting).
  closeFocusView();
  syncFocusTick();
  if (activeSettingsTab === 'trash') renderSettingsTrash();
}

/**
 * Escapes HTML special characters to prevent XSS.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ── Timestamp Formatting ──────────────────────────────────────

/**
 * Converts a millisecond timestamp to a formatted date string.
 * @param {number} timestamp - Unix timestamp in milliseconds.
 * @returns {string} Formatted date string.
 */
function formatTimestamp(timestamp) {
  const d = new Date(timestamp);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hour = String(d.getHours()).padStart(2, '0');
  const minute = String(d.getMinutes()).padStart(2, '0');
  const second = String(d.getSeconds()).padStart(2, '0');
  // Include the year only for other years, to keep this-year timestamps compact
  const year = d.getFullYear() === new Date().getFullYear() ? '' : `/${d.getFullYear()}`;
  return `${month}/${day}${year} ${hour}:${minute}:${second}`;
}

/**
 * Formats a remaining time in milliseconds to a human-readable string.
 * @param {number} ms - Remaining time in milliseconds.
 * @returns {string} Formatted remaining time.
 */
function formatRemaining(ms) {
  const absMs = Math.abs(ms);
  const seconds = Math.floor(absMs / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days >= 7) return `${Math.floor(days / 7)}w ${days % 7}d`;
  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

/**
 * Converts a duration string to milliseconds.
 * @param {string | null} duration
 * @returns {number} Duration in milliseconds.
 */
function getDurationMs(duration) {
  if (duration === 'multi') return 3 * 60 * 60 * 1000;
  return (parseInt(duration) || 5) * 60 * 1000;
}

/** Units for humanizing by-deadline repeat intervals (approximate calendar
 *  units; no weeks — intervals go straight from months to days). */
const INTERVAL_UNITS = [
  { ms: 365 * 24 * 60 * 60 * 1000, label: 'y' },
  { ms: 30 * 24 * 60 * 60 * 1000, label: 'mo' },
  { ms: 24 * 60 * 60 * 1000, label: 'd' },
  { ms: 60 * 60 * 1000, label: 'h' },
  { ms: 60 * 1000, label: 'm' },
  { ms: 1000, label: 's' },
];

/**
 * Formats a millisecond interval as at most two units, largest first:
 * "3d 5h", "1mo 12d", "45m". Used for by-deadline repeat intervals.
 *
 * Rounding up: when the interval falls within INTERVAL_ROUND_TOLERANCE of
 * a whole multiple of a unit larger than the smallest displayed one, just
 * that unit is shown instead (e.g. "3d 23h" → "4d", "58m" → "1h").
 * @param {number} ms
 * @returns {string}
 */
const INTERVAL_ROUND_TOLERANCE = 0.1; // round up when within 10% of a unit

function formatInterval(ms) {
  const total = Math.max(0, Math.floor(ms / 1000)) * 1000;
  let rem = total;
  const parts = [];
  let smallestMs = Infinity;
  for (const u of INTERVAL_UNITS) {
    const n = Math.floor(rem / u.ms);
    if (n > 0) {
      parts.push(`${n}${u.label}`);
      smallestMs = u.ms;
      rem -= n * u.ms;
    }
    if (parts.length === 2) break;
  }
  if (parts.length === 0) return '0s';
  // Round up to a single larger unit when close enough to a whole multiple.
  for (const u of INTERVAL_UNITS) {
    if (u.ms <= smallestMs) break; // only units larger than the smallest shown
    const n = Math.ceil(total / u.ms);
    if (n * u.ms - total <= INTERVAL_ROUND_TOLERANCE * u.ms) return `${n}${u.label}`;
  }
  return parts.join(' ');
}

// ── Urgency Calculation ───────────────────────────────────────

/**
 * Calculates the urgency level of a task based on deadline and duration.
 * @param {number | null} deadline - Deadline timestamp or null.
 * @param {string | null} duration - Duration string or null.
 * @returns {'stressy' | 'balanced' | 'lax'} Urgency level.
 */
function calculateUrgency(deadline, duration) {
  if (!deadline) return 'lax';
  const now = Date.now();
  const durationMs = getDurationMs(duration);
  const availableTime = deadline - now;

  if (availableTime <= 0) return 'stressy';

  const ratio = availableTime / durationMs;

  // Multi-hour tasks need more buffer
  const timeThreshold = duration === 'multi' ? 2 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;

  if (ratio <= 3) return 'stressy';
  if (ratio > 5 && availableTime > timeThreshold) return 'lax';
  return 'balanced';
}

// ── Notification ──────────────────────────────────────────────

/**
 * Sends a grouped notification for task changes (re-emerges + urgency changes).
 * @param {{ type: string; text: string; from?: string; to?: string }[]} changes
 */
function sendGroupedNotification(changes) {
  if (!notificationsEnabled()) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  const reEmerges = changes.filter(c => c.type === 're-emerged');
  const urgencyChanges = changes.filter(c => c.type === 'urgency-change');

  const hasBoth = reEmerges.length && urgencyChanges.length;
  const title = hasBoth
    ? `${reEmerges.length} task${reEmerges.length > 1 ? 's' : ''} re-emerged, ${urgencyChanges.length} urgency change${urgencyChanges.length > 1 ? 's' : ''}`
    : reEmerges.length > 0
      ? `${reEmerges.length} task${reEmerges.length > 1 ? 's' : ''} re-emerged`
      : `${urgencyChanges.length} urgency change${urgencyChanges.length > 1 ? 's' : ''}`;

  const body = (hasBoth ? [...reEmerges.slice(0, 3), ...urgencyChanges.slice(0, 3)]
    : reEmerges.length > 0 ? reEmerges : urgencyChanges)
    .map(c => c.type === 're-emerged' ? `🔄 ${c.text}` : `⚡ ${c.text}: ${c.from} → ${c.to}`)
    .join('\n');

  new Notification(title, {
    body: body || 'Tasks updated',
    icon: './icon-192x192.png',
    tag: 'todo-updates'
  });
}

/**
 * Sends a foreground notification listing active tasks.
 * Called every 30 seconds while the app is visible.
 */
function sendForegroundNotification() {
  if (active.length === 0) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  const preview = active.slice(0, 5).map(t => t.text).join(' • ');
  const suffix = active.length > 5 ? ` +${active.length - 5} more` : '';

  new Notification('Active tasks', {
    body: `${active.length} task${active.length > 1 ? 's' : ''}${preview ? ': ' + preview + suffix : ''}`,
    icon: './icon-192x192.png',
    tag: 'active-tasks'
  });
}

// ── Background Check ──────────────────────────────────────────

/**
 * Tracks urgency changes on active todos.
 * Re-emergence is handled by runScheduledReemergence; trash purging is manual (Purge Trash button).
 */
function checkTasks() {
  let changed = false;
  const changes = [];

  // Urgency check on active todos only
  active.forEach(todo => {
    const urgency = calculateUrgency(todo.deadline, todo.duration);
    const prev = lastUrgencyMap.get(todo.id);
    if (prev && prev !== urgency) {
      changed = true;
      changes.push({ type: 'urgency-change', text: todo.text, from: prev, to: urgency });
    }
    lastUrgencyMap.set(todo.id, urgency);
  });

  if (changed) {
    // Keep the load-time "newly urgent" dedup set (see notifyLoadEvents)
    // current, so a reload doesn't re-announce a task whose urgency change
    // was already notified while the app was open.
    const urgentKey = `lastUrgentIds_${currentProfileId}`;
    localStorage.setItem(urgentKey, JSON.stringify(
      active.filter(t => calculateUrgency(t.deadline, t.duration) === 'stressy').map(t => t.id)
    ));
    render();
    sendGroupedNotification(changes);
  }
}


// ── Scheduled Re-emergence ────────────────────────────────────

/**
 * Next fixed re-emergence moment for a todo's repeat value, strictly
 * after `afterMs`, local time.
 *
 *   daily    - 5am, any calendar day
 *   weekly   - 5am Sunday
 *   biweekly - 5pm Wednesday or 5am Sunday, whichever is next
 *   monthly  - 5am on the 1st of a month
 *   biyearly - 5am Jul 1 or 5am Jan 1, whichever is next
 *   yearly   - 5am Jan 1
 *
 * @param {string} repeat - The todo's repeat value.
 * @param {number} afterMs - Lower bound (exclusive), ms since epoch.
 * @returns {number | null} Timestamp of the next moment, or null for
 *   repeat values outside the fixed schedule (e.g. legacy '30s').
 */
function nextCrossMoment(repeat, afterMs) {
  const d = new Date(afterMs);

  // next moment (strictly after afterMs): weekday wd at `hour`, local time
  const nextWeekday = (wd, hour) => {
    const t = new Date(d);
    t.setHours(hour, 0, 0, 0);
    t.setDate(t.getDate() + ((wd - t.getDay() + 7) % 7));
    if (t.getTime() <= afterMs) t.setDate(t.getDate() + 7);
    return t.getTime();
  };

  // next moment (strictly after afterMs): month m, day `day`, at 5am
  const nextAnnual = (m, day) => {
    let t = new Date(d.getFullYear(), m, day);
    t.setHours(5, 0, 0, 0);
    if (t.getTime() <= afterMs) {
      t = new Date(d.getFullYear() + 1, m, day);
      t.setHours(5, 0, 0, 0);
    }
    return t.getTime();
  };

  switch (repeat) {
    case 'daily': {
      const t = new Date(d);
      t.setHours(5, 0, 0, 0);
      if (t.getTime() <= afterMs) t.setDate(t.getDate() + 1);
      return t.getTime();
    }
    case 'weekly':
      return nextWeekday(0, 5);
    case 'biweekly':
      return Math.min(nextWeekday(3, 17), nextWeekday(0, 5));
    case 'monthly': {
      let t = new Date(d.getFullYear(), d.getMonth(), 1);
      t.setHours(5, 0, 0, 0);
      if (t.getTime() <= afterMs) {
        t = new Date(d.getFullYear(), d.getMonth() + 1, 1);
        t.setHours(5, 0, 0, 0);
      }
      return t.getTime();
    }
    case 'biyearly':
      return Math.min(nextAnnual(6, 1), nextAnnual(0, 1));
    case 'yearly':
      return nextAnnual(0, 1);
    default:
      return null;
  }
}

/**
 * Counts the fixed crosses of `repeat` in [lastMs, nowMs] in O(1) via
 * shift-and-compare: shift both timestamps back by the boundary's
 * wall-clock hour so the boundary lands on MIDNIGHT in the shifted frame,
 * then count with calendar-tuple arithmetic. `lastMs` itself counts as one
 * cross (the due stored moment). All times are local.
 * The shift is a WALL-CLOCK shift (rebuild the tuple with hour - h and let
 * Date normalize), NOT ms subtraction — subtracting ms across a DST
 * transition shifts the wall clock by 4 or 6 hours and corrupts the
 * comparison. For 'by-deadline' repeats the schedule is a plain relative
 * interval (`intervalMs`), so crossing math is just integer division.
 * @param {string} repeat
 * @param {number} lastMs
 * @param {number} nowMs
 * @param {number} [intervalMs] - Interval for 'by-deadline' repeats
 * @returns {number|null} - null for repeats with no fixed schedule
 */
function crossesCount(repeat, lastMs, nowMs, intervalMs = 0) {
  if (nowMs < lastMs) return 0;

  const shift = (ms, h) => {
    const t = new Date(ms);
    return new Date(
      t.getFullYear(), t.getMonth(), t.getDate(),
      t.getHours() - h, t.getMinutes(), t.getSeconds(), t.getMilliseconds(),
    );
  };

  const l5 = shift(lastMs, 5), n5 = shift(nowMs, 5);
  const l17 = shift(lastMs, 17), n17 = shift(nowMs, 17);

  const monthKey = (t) => t.getFullYear() * 12 + (t.getMonth() + 1);
  // DST-safe day ordinal, built from the tuple (not from ms)
  const dayIndex = (t) =>
    Math.floor(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 86400000);

  // weekday-T midnights in (l, n] (l, n already shifted so T's boundary
  // is a midnight); the boolean "crossed?" is just this > 0
  const weekdayOpen = (l, n, T) => {
    const d = dayIndex(n) - dayIndex(l);
    const k = (n.getDay() - T + 7) % 7;
    return Math.max(0, Math.ceil((d - k) / 7));
  };

  // month-m-1st midnights in (l, n]
  const monthOpen = (l, n, m) =>
    Math.floor((monthKey(n) - m) / 12) - Math.floor((monthKey(l) - m) / 12);

  switch (repeat) {
    case 'daily': return dayIndex(n5) - dayIndex(l5) + 1;
    case 'weekly': return weekdayOpen(l5, n5, 0) + 1;
    case 'biweekly': return weekdayOpen(l17, n17, 3) + weekdayOpen(l5, n5, 0) + 1;
    case 'monthly': return monthKey(n5) - monthKey(l5) + 1;
    case 'biyearly': return monthOpen(l5, n5, 7) + monthOpen(l5, n5, 1) + 1;
    case 'yearly': return n5.getFullYear() - l5.getFullYear() + 1;
    case 'by-deadline': {
      // Relative interval: the stored moment plus every interval boundary
      // after it up to nowMs (stored moment counts as one cross, same
      // convention as the fixed schedules above).
      if (!(intervalMs > 0)) return null;
      return Math.floor((nowMs - lastMs) / intervalMs) + 1;
    }
    default: return null;
  }
}

/**
 * Sets (or deletes) `nextRepeatDate` for a todo based on its repeat value.
 * Fixed-schedule repeats use the next fixed moment strictly after `afterMs`;
 * 'by-deadline' repeats use `afterMs + repeatIntervalMs` (frozen interval).
 * Deletes the field when the repeat is absent or has no schedule (e.g.
 * legacy '30s', or a by-deadline task with no interval) — never sets it to null.
 * @param {Object} todo - The todo to sync.
 * @param {number} [afterMs] - Lower bound (exclusive), defaults to now.
 */
function syncNextRepeatDate(todo, afterMs = Date.now()) {
  if (!todo.repeat) {
    delete todo.nextRepeatDate;
    return;
  }
  if (todo.repeat === 'by-deadline') {
    if (todo.repeatIntervalMs > 0) todo.nextRepeatDate = afterMs + todo.repeatIntervalMs;
    else delete todo.nextRepeatDate;
    return;
  }
  const next = nextCrossMoment(todo.repeat, afterMs);
  if (next != null) todo.nextRepeatDate = next;
  else delete todo.nextRepeatDate;
}

/**
 * Processes repeatable tasks whose `nextRepeatDate` has arrived — across
 * all profiles. Pure DB operation: completed tasks re-emerge (they move
 * back to active, `completedAt` cleared, `nextRepeatDate` re-anchored to
 * the next fixed moment, subtasks reset; the stored cross is consumed by
 * the re-emergence itself, and any crosses after it — while the app was
 * closed — are added to `repeatStack`); due active tasks stack (every
 * cross missed since their stored date is added to `repeatStack` and
 * `nextRepeatDate` advances to the next fixed moment, so missed cycles
 * accumulate until the task is completed, which resets the stack. Due
 * active tasks are grouped by repeat value: all tasks of a type land on
 * the same final date, so it is computed once per type. Callers run this
 * before their `dbGet` so the fresh load picks up the re-emerged/stacked
 * state.
 * @returns {Promise<{reemerged: Object[], stacked: Object[]}>} The tasks that
 *   re-emerged and stacked, so the caller can notify the user.
 */
async function runScheduledReemergence() {
  const now = Date.now();
  const due = await dbGetDueTodos(now);
  const reemerged = [];
  const stacked = [];

  // First pass: re-emerge completed tasks, group due active tasks by repeat.
  const activeByRepeat = new Map();
  for (const todo of due) {
    // The index only matches records that have a nextRepeatDate, but
    // trashed completed repeatables keep theirs — skip those.
    if (todo.deleted !== 0 || !todo.repeat) continue;
    if (todo.completed === 1) {
      // Re-emerge: completed → active. The stored cross is consumed by the
      // re-emergence itself; any crosses after it (app was closed) stack,
      // matching what would have accumulated had the app been open.
      todo.completed = 0;
      todo.completedAt = null;
      const crossed = crossesCount(todo.repeat, todo.nextRepeatDate, now, todo.repeatIntervalMs);
      todo.repeatStack = crossed != null ? crossed - 1 : 0;
      syncNextRepeatDate(todo);
      // New cycle: reset subtask progress (decompleting keeps it — same cycle).
      if (todo.subtasks?.length) {
        todo.subtasks = todo.subtasks.map(s => ({ ...s, done: false }));
      }
      // New cycle: clear the focus cycle counter (session history survives).
      bankRunningSession(todo);
      todo.timeSpentMs = 0;
      await dbPut(todo);
      reemerged.push(todo);
    } else {
      // Fixed-schedule repeats all share one final date per type, so they
      // group by repeat value; by-deadline tasks each carry their own
      // interval, so those group by interval instead.
      const key = todo.repeat === 'by-deadline'
        ? `by-deadline:${todo.repeatIntervalMs || 0}`
        : todo.repeat;
      if (!activeByRepeat.has(key)) activeByRepeat.set(key, []);
      activeByRepeat.get(key).push(todo);
    }
  }

  // Second pass: stack due active tasks. All tasks of a repeat type land
  // on the same final date, so compute it once per type (per interval, for
  // by-deadline tasks).
  for (const [key, group] of activeByRepeat) {
    const isDeadlineRepeat = key.startsWith('by-deadline:');
    const intervalMs = isDeadlineRepeat ? Number(key.slice('by-deadline:'.length)) : 0;
    const final = isDeadlineRepeat
      ? (intervalMs > 0 ? now + intervalMs : null)
      : nextCrossMoment(key, now);
    for (const todo of group) {
      if (final == null) {
        // Legacy repeat with no fixed schedule: stop tracking it.
        delete todo.nextRepeatDate;
      } else {
        // Count every cross in [stored, now] — the stored date is itself
        // due (it's in the scan), so it counts as a missed cross too.
        todo.repeatStack = (todo.repeatStack || 0) + crossesCount(todo.repeat, todo.nextRepeatDate, now, todo.repeatIntervalMs);
        todo.nextRepeatDate = final;
      }
      await dbPut(todo);
      stacked.push(todo);
    }
  }

  if (reemerged.length > 0 || stacked.length > 0) {
    console.log(`Scheduled re-emergence: ${reemerged.length} task(s) re-emerged, ${stacked.length} task(s) stacked`);
  }
  return { reemerged, stacked };
}

// ── Load-time Notification ────────────────────────────────────

const NOTIF_HISTORY_KEY = 'notifHistory';
const NOTIF_HISTORY_MAX = 50;

/** Whether the user has enabled notifications (Settings → Notifications). */
function notificationsEnabled() {
  return JSON.parse(localStorage.getItem('notifEnabled') || 'false');
}

/**
 * Records a load-time notification in the history (newest first, capped).
 * @param {{ ts: number; title: string; body: string }} entry
 */
function recordNotifHistory(entry) {
  const history = JSON.parse(localStorage.getItem(NOTIF_HISTORY_KEY) || '[]');
  history.unshift(entry);
  if (history.length > NOTIF_HISTORY_MAX) history.length = NOTIF_HISTORY_MAX;
  localStorage.setItem(NOTIF_HISTORY_KEY, JSON.stringify(history));
}

/** Renders the notification history list in Settings → Notifications. */
function renderNotifHistory() {
  const el = document.getElementById('notif-history');
  if (!el) return;
  const history = JSON.parse(localStorage.getItem(NOTIF_HISTORY_KEY) || '[]');
  el.innerHTML = '';
  if (history.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'setting-hint';
    empty.textContent = 'No notifications yet.';
    el.appendChild(empty);
    return;
  }
  history.forEach(entry => {
    const item = document.createElement('div');
    item.className = 'notif-history-item';
    const title = document.createElement('div');
    title.className = 'notif-history-title';
    title.textContent = entry.title;
    const body = document.createElement('div');
    body.className = 'notif-history-body';
    body.textContent = entry.body;
    const when = document.createElement('div');
    when.className = 'notif-history-when';
    when.textContent = new Date(entry.ts).toLocaleString();
    item.append(title, body, when);
    el.appendChild(item);
  });
}

/**
 * Sends (and records) the load-time notification: tasks that re-emerged or
 * stacked while the app was closed, plus tasks that newly became urgent.
 * The OS banner is only sent when notifications are enabled and permission is
 * granted; the history entry is recorded whenever notifications are enabled,
 * so the user can review past events in Settings → Notifications.
 * @param {{ reemerged: Object[], stacked: Object[] }} result - from runScheduledReemergence
 */
function notifyLoadEvents({ reemerged, stacked }) {
  if (!notificationsEnabled()) return;

  const handledIds = new Set([...reemerged, ...stacked].map(t => t.id));
  const urgentKey = `lastUrgentIds_${currentProfileId}`;
  const prevUrgent = new Set(JSON.parse(localStorage.getItem(urgentKey) || '[]'));

  const urgentNow = [];
  for (const t of active) {
    if (calculateUrgency(t.deadline, t.duration) === 'stressy') urgentNow.push(t);
  }
  // Only announce tasks that became urgent since the last load of this profile.
  const newlyUrgent = urgentNow.filter(t => !prevUrgent.has(t.id) && !handledIds.has(t.id));
  localStorage.setItem(urgentKey, JSON.stringify(urgentNow.map(t => t.id)));

  const total = reemerged.length + stacked.length + newlyUrgent.length;
  if (total === 0) return;

  const parts = [];
  if (reemerged.length) parts.push(`${reemerged.length} re-emerged`);
  if (stacked.length) parts.push(`${stacked.length} stacked`);
  if (newlyUrgent.length) parts.push(`${newlyUrgent.length} urgent`);
  const title = parts.join(', ');

  const groups = [];
  if (reemerged.length) groups.push({ label: '🔄 Re-emerged', tasks: reemerged });
  if (stacked.length) groups.push({ label: '📚 Stacked', tasks: stacked });
  if (newlyUrgent.length) groups.push({ label: '⚡ Urgent', tasks: newlyUrgent });
  const MAX_PER_GROUP = 4;
  const body = groups.map(g => {
    const names = g.tasks.slice(0, MAX_PER_GROUP).map(t => t.text);
    const extra = g.tasks.length - names.length;
    return `${g.label}: ${names.join(', ')}${extra > 0 ? ` +${extra} more` : ''}`;
  }).join('\n');

  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, { body, icon: './icon-192x192.png', tag: 'todo-load' });
    } catch (err) {
      console.warn('Load notification failed:', err);
    }
  }

  recordNotifHistory({ ts: Date.now(), title, body });
  if (activeSettingsTab === 'notifications') renderNotifHistory();
}

// ── Render ────────────────────────────────────────────────────

/** In-memory urgency tracking — populated on init, updated in checkTasks */
const lastUrgencyMap = new Map();

// Feather icons (https://feathericons.com, MIT © Cole Bemis) for the note and
// attachments badges — sized via .badge svg in styles.css, colored by the
// badge's theme token.
const ICON_NOTE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>';
const ICON_PAPERCLIP = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>';
const ICON_IMAGE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';

/**
 * Image attachments (MIME type starts with "image/").
 * @param {Object} todo - The todo object
 * @returns {Array} The image attachments (empty array when there are none)
 */
function imageAttachments(todo) {
  return (todo.attachments || []).filter(a => a.type && a.type.startsWith('image/'));
}

/**
 * Revokes the object URLs held by a todo <li> (if any) — used by the
 * images section in the Details panel. Called whenever the item is
 * removed from or replaced in the DOM.
 * @param {HTMLElement} el - The todo <li>
 */
function revokeTodoUrls(el) {
  if (el._urls) {
    for (const url of el._urls) URL.revokeObjectURL(url);
    el._urls = null;
  }
}

/**
 * Builds a DOM element for a single todo item.
 * Extracted from render() for targeted DOM updates.
 * @param {Object} todo - The todo object
 * @param {'active' | 'completed' | 'deleted'} view - Which section this belongs to
 * @returns {HTMLElement}
 */
/** Creates a badge span with a class, text, and optional title. */
function makeBadge(className, text, title = null) {
  const badge = document.createElement('span');
  badge.className = className;
  badge.textContent = text;
  if (title) badge.title = title;
  return badge;
}

/** Builds a row's meta line: importance, plus (task rows) urgency, repeat,
 *  deadline and timer badges. Trashed rows keep importance + repeat only. */
function buildItemMeta(todo, view, now) {
  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.appendChild(makeBadge(`badge importance-${todo.importance}`, todo.importance));

  if (view === 'active') {
    const urgency = calculateUrgency(todo.deadline, todo.duration);
    meta.appendChild(makeBadge(`badge urgency-${urgency}`, urgency.charAt(0).toUpperCase() + urgency.slice(1)));
  }

  if (todo.repeat) {
    meta.appendChild(makeBadge('badge repeatable', repeatBadgeText(todo),
      todo.repeat === 'by-deadline' ? `Repeats every ${formatInterval(todo.repeatIntervalMs)}` : null));
  }

  if (view === 'deleted') return meta;

  if (todo.deadline) {
    const remaining = todo.deadline - now;
    const dlBadge = makeBadge('badge deadline', remaining <= 0 ? 'Overdue' : formatRemaining(remaining));
    dlBadge.dataset.deadline = todo.deadline;
    meta.appendChild(dlBadge);
  }

  if (todo.timerStartedAt) {
    const tmBadge = buildTimerBadge(todo);
    tmBadge.textContent = '⏱ ' + formatClock(sessionElapsed(todo, now));
    meta.appendChild(tmBadge);
  }
  return meta;
}

/** What a row's extras panel would show — computed once, shared by the
 *  action-badge row and the panel itself. */
function collectRowExtras(todo) {
  const hasNotes = Boolean(todo.notes);
  const hasSubtasks = Boolean(todo.subtasks && todo.subtasks.length);
  const hasAttachments = Boolean(todo.attachments && todo.attachments.length);
  const images = imageAttachments(todo);
  const doneCount = todo.subtasks ? todo.subtasks.filter(s => s.done).length : 0;
  // Focus section is worth showing when a duration gives the bar a target,
  // or any focus time/history exists.
  const hasFocusInfo = Boolean(todo.duration) || Boolean(todo.sessions && todo.sessions.length) || todo.timeSpentMs > 0 || Boolean(todo.timerStartedAt);
  return { hasNotes, hasSubtasks, hasAttachments, images, doneCount, hasFocusInfo,
    showPanel: hasNotes || hasSubtasks || images.length > 0 || hasFocusInfo };
}

/** Builds the collapsible extras panel: notes, subtasks, image grid, focus stats. */
function buildExtrasPanel(todo, info) {
  const extras = document.createElement('div');
  extras.className = 'task-extras';

  if (info.hasNotes) {
    const notesSection = document.createElement('div');
    notesSection.className = 'extras-section';
    const notesHeading = document.createElement('div');
    notesHeading.className = 'extras-heading';
    notesHeading.textContent = 'Notes';
    const notesText = document.createElement('div');
    notesText.className = 'notes-text';
    notesText.textContent = todo.notes;
    notesSection.append(notesHeading, notesText);
    extras.appendChild(notesSection);
  }

  if (info.hasSubtasks) {
    const stSection = document.createElement('div');
    stSection.className = 'extras-section subtasks-section';
    const stHeading = document.createElement('div');
    stHeading.className = 'extras-heading';
    stHeading.textContent = `Subtasks (${info.doneCount}/${todo.subtasks.length})`;
    const stList = document.createElement('ul');
    stList.className = 'subtask-list';
    for (const st of todo.subtasks) {
      const stItem = document.createElement('li');
      stItem.className = 'subtask-item' + (st.done ? ' done' : '');
      stItem.dataset.action = 'toggle-subtask';
      stItem.dataset.id = todo.id;
      stItem.dataset.subtaskId = st.id;
      stItem.title = st.done ? 'Mark as not done' : 'Mark as done';
      const stCheck = document.createElement('span');
      stCheck.className = 'subtask-check';
      stCheck.textContent = st.done ? '✓' : '○';
      const stText = document.createElement('span');
      stText.className = 'subtask-text';
      stText.textContent = st.text;
      stItem.append(stCheck, stText);
      stList.appendChild(stItem);
    }
    stSection.append(stHeading, stList);
    extras.appendChild(stSection);
  }

  if (info.images.length > 0) {
    const imgSection = document.createElement('div');
    imgSection.className = 'extras-section';
    const imgHeading = document.createElement('div');
    imgHeading.className = 'extras-heading';
    imgHeading.textContent = `Images (${info.images.length})`;
    const imgGrid = document.createElement('div');
    imgGrid.className = 'image-grid';
    const urls = [];
    for (const att of info.images) {
      const img = document.createElement('img');
      const url = URL.createObjectURL(att.blob);
      urls.push(url);
      img.src = url;
      img.alt = att.name;
      img.loading = 'lazy';
      imgGrid.appendChild(img);
    }
    extras._urls = urls; // caller moves these onto the <li> for revocation
    imgSection.append(imgHeading, imgGrid);
    extras.appendChild(imgSection);
  }

  if (info.hasFocusInfo) {
    const fSection = document.createElement('div');
    fSection.className = 'extras-section focus-section';
    const fHeading = document.createElement('div');
    fHeading.className = 'extras-heading';
    fHeading.textContent = 'Focus';
    const fBody = document.createElement('div');
    fBody.className = 'focus-stats';
    const fCycle = document.createElement('div');
    fCycle.className = 'focus-cycle';
    const fBar = document.createElement('div');
    fBar.className = 'focus-bar';
    const fFill = document.createElement('div');
    fFill.className = 'focus-bar-fill';
    fBar.appendChild(fFill);
    const fAllTime = document.createElement('div');
    fAllTime.className = 'focus-alltime';
    fBody.append(fCycle, fBar, fAllTime);
    fSection.append(fHeading, fBody);
    fillFocusStats(todo, fBody);
    extras.appendChild(fSection);
  }

  return extras;
}

/** Builds a trashed row: struck-through text, badges, Restore / Delete Forever. */
function buildTrashBody(li, todo) {
  const textArea = document.createElement('div');
  textArea.className = 'text-area';

  const textEl = document.createElement('span');
  textEl.className = 'text';
  textEl.textContent = todo.text;
  textEl.style.textDecoration = 'line-through';

  textArea.append(textEl, buildItemMeta(todo, 'deleted', Date.now()));
  textArea.appendChild(buildTimestamps(todo));

  const actionsDiv = document.createElement('div');
  actionsDiv.className = 'trash-actions';

  const restoreBtn = document.createElement('button');
  restoreBtn.className = 'trash-btn restore-btn';
  restoreBtn.dataset.action = 'restore';
  restoreBtn.dataset.id = todo.id;
  restoreBtn.textContent = 'Restore';

  const permDeleteBtn = document.createElement('button');
  permDeleteBtn.className = 'trash-btn perm-delete-btn';
  permDeleteBtn.dataset.action = 'perm-delete';
  permDeleteBtn.dataset.id = todo.id;
  permDeleteBtn.textContent = 'Delete Forever';

  actionsDiv.append(restoreBtn, permDeleteBtn);
  li.append(textArea, actionsDiv);
}

/** Builds an active/completed row: checkbox, text + meta, actions, extras. */
function buildTaskBody(li, todo, view) {
  const now = Date.now();

  const checkbox = document.createElement('div');
  checkbox.className = 'checkbox';
  checkbox.dataset.action = 'toggle';
  checkbox.dataset.id = todo.id;

  const textArea = document.createElement('div');
  textArea.className = 'text-area';

  const textEl = document.createElement('span');
  textEl.className = 'text';
  textEl.textContent = todo.text;

  if (todo.repeatStack > 0) {
    // Stacked cycles shown on the title: total cycles owed (missed + current)
    const stackCount = document.createElement('span');
    stackCount.className = 'stack-count';
    stackCount.textContent = `x ${todo.repeatStack + 1}`;
    stackCount.title = `${todo.repeatStack} missed cycle${todo.repeatStack > 1 ? 's' : ''} stacked — complete to clear`;
    textEl.appendChild(stackCount);
  }

  textArea.append(textEl, buildItemMeta(todo, view, now));
  textArea.appendChild(buildTimestamps(todo));

  // Right-side extras: plain badges + Details expand button + Edit button
  const info = collectRowExtras(todo);

  const actions = document.createElement('div');
  actions.className = 'item-actions';

  if (info.hasNotes) {
    const noteBadge = makeBadge('badge note', '', 'Notes');
    noteBadge.innerHTML = ICON_NOTE;
    actions.appendChild(noteBadge);
  }

  if (info.hasSubtasks) {
    actions.appendChild(makeBadge('badge subtasks', `${info.doneCount}/${todo.subtasks.length}`,
      `${info.doneCount} of ${todo.subtasks.length} subtasks done`));
  }

  if (info.hasAttachments) {
    const parts = [];
    if (todo.attachments.length - info.images.length > 0) parts.push(ICON_PAPERCLIP);
    if (info.images.length > 0) parts.push(`${ICON_IMAGE} ${info.images.length}`);
    const attBadge = makeBadge('badge attachments', '');
    attBadge.innerHTML = parts.join(' ');
    attBadge.title = info.images.length > 0
      ? 'View images in Details'
      : todo.attachments.map(a => a.name).join(', ');
    actions.appendChild(attBadge);
  }

  if (info.showPanel) {
    const expandBtn = document.createElement('button');
    expandBtn.className = 'item-action expand-btn';
    expandBtn.textContent = 'Details';
    expandBtn.dataset.action = 'expand-extras';
    expandBtn.dataset.id = todo.id;
    expandBtn.setAttribute('aria-expanded', 'false');
    actions.appendChild(expandBtn);
  }

  const editBtn = document.createElement('button');
  editBtn.className = 'item-action edit-btn';
  editBtn.textContent = 'Edit';
  editBtn.dataset.action = 'edit';
  editBtn.dataset.id = todo.id;
  actions.appendChild(editBtn);

  const timerRunning = Boolean(todo.timerStartedAt);
  const timerBtn = document.createElement('button');
  timerBtn.className = 'item-action timer-btn' + (timerRunning ? ' running' : '');
  timerBtn.textContent = timerRunning ? 'Stop' : 'Start';
  timerBtn.title = timerRunning ? 'Stop focus timer' : 'Start focus timer';
  timerBtn.dataset.action = 'timer-toggle';
  timerBtn.dataset.id = todo.id;
  actions.appendChild(timerBtn);

  li.append(checkbox, textArea, actions);

  if (info.showPanel) {
    const extras = buildExtrasPanel(todo, info);
    if (extras._urls) { li._urls = extras._urls; delete extras._urls; }
    li.appendChild(extras);
  }
}

function buildItem(todo, view) {
  const li = document.createElement('li');
  li.className = `todo-item${view === 'completed' ? ' completed' : ''}${view === 'deleted' ? ' trash-item' : ''}`;
  li.dataset.id = todo.id;
  if (view === 'deleted') buildTrashBody(li, todo);
  else buildTaskBody(li, todo, view);
  return li;
}
/**
 * Builds a timestamps div for a todo item.
 * Shared between active/completed and deleted branches of buildItem.
 * @param {Object} todo
 * @returns {HTMLElement}
 */
function buildTimestamps(todo) {
  const timestamps = document.createElement('div');
  timestamps.className = 'timestamps';

  const createdSpan = document.createElement('span');
  createdSpan.className = 'timestamp created';
  createdSpan.textContent = 'created: ' + formatTimestamp(todo.createdAt);
  timestamps.appendChild(createdSpan);

  if (todo.completedAt) {
    const completedSpan = document.createElement('span');
    completedSpan.className = 'timestamp completed';
    completedSpan.textContent = `completed: ${formatTimestamp(todo.completedAt)}`;
    timestamps.appendChild(completedSpan);
  }

  if (todo.deletedAt) {
    const deletedSpan = document.createElement('span');
    deletedSpan.className = 'timestamp deleted';
    deletedSpan.textContent = 'deleted: ' + formatTimestamp(todo.deletedAt);
    timestamps.appendChild(deletedSpan);
  }

  return timestamps;
}

/**
 * Checks if a todo matches the current importance + deadline + urgency filters.
 * Used by targeted DOM helpers to avoid adding items that should be hidden.
 * @param {Object} todo - The todo to check
 * @param {boolean} isActive - Whether this is an active task (for urgency filter)
 * @returns {boolean}
 */
function matchesFilters(todo, isActive) {
  if (importanceFilter !== 'all' && todo.importance !== importanceFilter) return false;
  if (deadlineFilter !== 'all') {
    if (!todo.deadline) return false;
    if (deadlineFilter === 'overdue' && todo.deadline > Date.now()) return false;
    if (deadlineFilter === 'today') {
      const todayEnd = new Date();
      todayEnd.setHours(23, 59, 59, 999);
      if (todo.deadline > todayEnd.getTime()) return false;
    }
    if (deadlineFilter === 'week') {
      const weekEnd = new Date();
      weekEnd.setDate(weekEnd.getDate() + 7);
      weekEnd.setHours(23, 59, 59, 999);
      if (todo.deadline > weekEnd.getTime()) return false;
    }
  }
  if (isActive && urgencyFilter !== 'all') {
    if (calculateUrgency(todo.deadline, todo.duration) !== urgencyFilter) return false;
  }
  return true;
}

/**
 * Replaces an existing todo element with updated content.
 * If the updated todo no longer matches filters, removes it instead.
 * @param {Object} todo - The updated todo
 */
function updateTodoInDOM(todo) {
  const el = document.querySelector(`li[data-id="${todo.id}"]`);
  if (!el) return;
  const view = el.classList.contains('completed') ? 'completed' : 'active';
  if (!matchesFilters(todo, view === 'active')) {
    revokeTodoUrls(el);
    el.remove();
    return;
  }
  const newEl = buildItem(todo, view);
  revokeTodoUrls(el);
  el.replaceWith(newEl);
}

/**
 * Removes a todo element from its list. The element fades and
 * shrinks out via the `.removing` class and is removed on
 * `transitionend` (with a 400ms fallback in case the event never
 * fires). Reduce-motion skips the animation.
 * @param {number} id - Todo ID
 */
function removeTodoFromDOM(id) {
  const el = document.querySelector(`li[data-id="${id}"]`);
  if (!el) return;
  const dispose = () => {
    revokeTodoUrls(el);
    el.remove();
  };
  if (document.documentElement.classList.contains('reduce-motion')) {
    dispose();
    return;
  }
  el.addEventListener('transitionend', dispose, { once: true });
  setTimeout(dispose, 400);
  el.classList.add('removing');
}



/**
 * Populates the three section lists with filtered items.
 * Full DOM rebuild — called on filter changes and initial load.
 * Individual CRUD operations use targeted DOM helpers instead.
 */
function render() {
  const activeList = document.getElementById('active-list');
  const completedList = document.getElementById('completed-list');
  activeList.querySelectorAll('li.todo-item').forEach(revokeTodoUrls);
  completedList.querySelectorAll('li.todo-item').forEach(revokeTodoUrls);
  activeList.innerHTML = '';
  completedList.innerHTML = '';
  todoList.className = VIEW_CLASS_MAP[statusFilter] || '';

  if (statusFilter === 'active') {
    active.sort((t1, t2) => t2.createdAt - t1.createdAt);
    const activeItems = active.filter(todo => matchesFilters(todo, true));
    activeItems.forEach(todo => activeList.appendChild(buildItem(todo, 'active')));

    if (activeItems.length === 0) {
      const emptyMsg = document.createElement('li');
      emptyMsg.className = 'empty-state';
      emptyMsg.textContent = 'No tasks yet. Add one!';
      activeList.appendChild(emptyMsg);
    }

    updateFooter();
  } else if (statusFilter === 'completed') {
    const completedItems = completed.filter(todo => matchesFilters(todo, false));
    const completedTotal = completedItems.length;
    const completedPages = Math.max(1, Math.ceil(completedTotal / PAGE_SIZE));

    completedPage = Math.min(completedPage, completedPages);

    const completedStart = (completedPage - 1) * PAGE_SIZE;
    completedItems.slice(completedStart, completedStart + PAGE_SIZE)
      .forEach(todo => completedList.appendChild(buildItem(todo, 'completed')));

    if (completedItems.length === 0) {
      const emptyMsg = document.createElement('li');
      emptyMsg.className = 'empty-state';
      emptyMsg.textContent = 'No completed tasks.';
      completedList.appendChild(emptyMsg);
    }

    updateFooter(completedTotal, completedPages);
  }
  updateFilterButtons();
  if (activeSettingsTab === 'trash') renderSettingsTrash();
}

/**
 * Renders pagination controls.
 * @param {number} total - Total items
 * @param {number} totalPages - Total pages
 * @param {number} currentPage - Current page number
 * @param {'completed'|'trash'} view - View name
 */
function renderPagination(total, totalPages, currentPage, view) {
  const pagination = view === 'trash' ? settingsPagination : document.getElementById('pagination');
  if (!pagination) return;

  if (totalPages <= 1) {
    pagination.innerHTML = '';
    return;
  }

  const prevBtn = document.createElement('button');
  prevBtn.className = 'page-btn';
  prevBtn.textContent = '‹';
  prevBtn.disabled = currentPage <= 1;
  prevBtn.addEventListener('click', () => {
    if (view === 'completed') {
      completedPage--;
      render();
    } else {
      trashPage--;
      renderSettingsTrash();
    }
  });

  const pageInfo = document.createElement('span');
  pageInfo.className = 'page-info';
  pageInfo.textContent = `Page ${currentPage} of ${totalPages}`;

  const nextBtn = document.createElement('button');
  nextBtn.className = 'page-btn';
  nextBtn.textContent = '›';
  nextBtn.disabled = currentPage >= totalPages;
  nextBtn.addEventListener('click', () => {
    if (view === 'completed') {
      completedPage++;
      render();
    } else {
      trashPage++;
      renderSettingsTrash();
    }
  });

  pagination.replaceChildren(prevBtn, pageInfo, nextBtn);
}

/**
 * Updates the footer visibility and count based on current view.
 * Pagination params are optional — computed internally when omitted.
 */
function updateFooter(completedTotal, completedPages) {
  const hasItems = active.length || completed.length || deleted.length;
  footer.style.display = hasItems ? 'flex' : 'none';

  if (!hasItems) return;

  // Compute filtered pagination totals if not provided
  if (completedTotal === undefined) {
    completedTotal = completed.filter(t => matchesFilters(t, false)).length;
    completedPages = Math.max(1, Math.ceil(completedTotal / PAGE_SIZE));
  }

  if (statusFilter === 'completed') {
    countEl.textContent = `${completed.length} completed`;
    renderPagination(completedTotal, completedPages, completedPage, 'completed');
  } else {
    countEl.textContent = `${active.length} item${active.length !== 1 ? 's' : ''} left`;
    document.getElementById('pagination').innerHTML = '';
  }
}

/**
 * Renders trash items in the settings panel with pagination.
 */
function renderSettingsTrash() {
  settingsDeletedList.querySelectorAll('li.todo-item').forEach(revokeTodoUrls);
  settingsDeletedList.innerHTML = '';
  const trashTotal = deleted.length;
  const trashPages = Math.max(1, Math.ceil(trashTotal / PAGE_SIZE));

  trashPage = Math.min(trashPage, trashPages);

  const start = (trashPage - 1) * PAGE_SIZE;
  deleted.slice(start, start + PAGE_SIZE)
    .forEach(todo => settingsDeletedList.appendChild(buildItem(todo, 'deleted')));

  if (trashTotal === 0) {
    const emptyMsg = document.createElement('li');
    emptyMsg.className = 'empty-state';
    emptyMsg.textContent = 'Trash is empty.';
    settingsDeletedList.appendChild(emptyMsg);
  }

  if (trashPages <= 1) {
    settingsPagination.innerHTML = '';
  } else {
    renderPagination(trashTotal, trashPages, trashPage, 'trash');
  }
}



/**
 * Lightweight timer update: only refreshes urgency badges and deadline countdowns.
 * Called by the interval so the DOM isn't rebuilt every minute.
 */
function updateTimers() {
  const now = Date.now();

  // Build ID→todo lookup from active and completed (deleted items use .trash-item, not .todo-item)
  const todoMap = new Map();
  active.forEach(todo => todoMap.set(todo.id, todo));
  completed.forEach(todo => todoMap.set(todo.id, todo));

  const items = todoList.querySelectorAll('.todo-item');

  items.forEach(li => {
    const todo = todoMap.get(Number(li.dataset.id));
    if (!todo) return;

    const meta = li.querySelector('.meta');
    if (!meta) return;

    // Update urgency badge (only for active tasks)
    const emBadge = meta.querySelector('.badge.urgency');
    if (emBadge && todo.completed === 0) {
      const urgency = calculateUrgency(todo.deadline, todo.duration);
      emBadge.className = `badge urgency-${urgency}`;
      emBadge.textContent = urgency.charAt(0).toUpperCase() + urgency.slice(1);
    }

    // Update deadline badge / countdown
    const dlBadge = meta.querySelector('.badge.deadline');
    if (dlBadge) {
      const remaining = (dlBadge.dataset.deadline ? Number(dlBadge.dataset.deadline) : 0) - now;
      if (remaining <= 0) {
        dlBadge.textContent = 'Overdue';
      } else {
        dlBadge.textContent = formatRemaining(remaining);
      }
    }
  });

  updateFooter();
  updateFilterButtons();
}

/**
 * Highlights the currently active filter buttons based on filter state.
 * @returns {void}
 */
// ── Sound Effects ───────────────────────────────────────────

/** Whether the user has enabled sound effects (Settings → Personalization). Default: on. */
function sfxEnabled() {
  return JSON.parse(localStorage.getItem('sfxEnabled') || 'true');
}

// The three events that can make a sound — used for the palette, the
// settings UI, and validation of stored custom clips.
const SFX_EVENTS = [
  { id: 'complete', label: 'Complete a task' },
  { id: 'start', label: 'Start a focus session' },
  { id: 'sprint', label: 'Finish a sprint' },
];

/** Custom user-uploaded clips: eventId -> HTMLAudio element (object URL). */
const sfxPlayers = {};
/** eventId -> original file name, for the settings UI. */
const sfxNames = {};
/** eventId -> pending cut-off timer (pause handle for trimmed clips). */
const sfxCutTimers = {};
/** eventId -> pending rAF handle for an in-progress fade-out. */
const sfxFades = {};
/** Clip fade-out length (ms). Clips ease down to silence over this. */
const SFX_FADE_MS = 250;

/**
 * Eases a playing clip down to silence (quadratic curve) and resets it,
 * restoring the user's volume for the next play. Fire-and-forget.
 */
function sfxFadeOut(name, player) {
  const startVol = player.volume;
  const t0 = performance.now();
  const step = () => {
    const k = Math.max(0, 1 - (performance.now() - t0) / SFX_FADE_MS);
    try { player.volume = startVol * k * k; } catch { /* ignore */ }
    if (k > 0 && !player.paused) { sfxFades[name] = requestAnimationFrame(step); return; }
    sfxFades[name] = 0;
    try { player.pause(); player.currentTime = 0; player.volume = startVol; } catch { /* ignore */ }
  };
  sfxFades[name] = requestAnimationFrame(step);
}

/** Schedules the ease-out for a clip playing to its natural end. */
function sfxArmEndFade(name, player) {
  const arm = () => {
    const endMs = player.duration * 1000;
    if (!Number.isFinite(endMs) || endMs <= 0) return;
    clearTimeout(sfxCutTimers[name]);
    sfxCutTimers[name] = setTimeout(() => sfxFadeOut(name, player), Math.max(0, endMs - SFX_FADE_MS));
  };
  if (player.readyState >= 1) arm();
  else player.addEventListener('loadedmetadata', arm, { once: true });
}

/** Per-event tuning: volume (0–100) and cut-off length in seconds (0 = full clip). */
function sfxPrefs() {
  try { return JSON.parse(localStorage.getItem('sfxPrefs') || '{}') || {}; } catch { return {}; }
}
function sfxPref(id) {
  const p = sfxPrefs()[id] || {};
  return {
    vol: typeof p.vol === 'number' ? p.vol : 100,
    dur: typeof p.dur === 'number' && p.dur > 0 ? p.dur : 0,
  };
}
function setSfxPref(id, patch) {
  const all = sfxPrefs();
  all[id] = { ...sfxPref(id), ...patch };
  localStorage.setItem('sfxPrefs', JSON.stringify(all));
}

/** Stores a custom clip (Blob + name) for an event in IndexedDB. */
function sfxStorePut(entry) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SFX_STORE_NAME, 'readwrite');
    tx.objectStore(SFX_STORE_NAME).put(entry);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

/** Reads all stored custom clips. */
function sfxStoreGetAll() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SFX_STORE_NAME, 'readonly');
    const req = tx.objectStore(SFX_STORE_NAME).getAll();
    tx.oncomplete = () => resolve(req.result || []);
    tx.onerror = () => reject(tx.error);
  });
}

/** Removes a stored custom clip. */
function sfxStoreDelete(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SFX_STORE_NAME, 'readwrite');
    tx.objectStore(SFX_STORE_NAME).delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

/** Lazily-created AudioContext — only exists once the first sound plays. */
let sfxCtx = null;

function getSfxCtx() {
  const AC = typeof AudioContext !== 'undefined' ? AudioContext
    : (typeof webkitAudioContext !== 'undefined' ? webkitAudioContext : null);
  if (!AC) return null;
  if (!sfxCtx) {
    try { sfxCtx = new AC(); } catch { return null; }
  }
  // iOS/Safari may suspend the context until a user gesture; nudge it.
  if (sfxCtx.state === 'suspended') sfxCtx.resume().catch(() => {});
  return sfxCtx;
}

/**
 * Plays one soft tone. Deliberately mellow: laptop and phone speakers are
 * tiny, so everything is gentle sine/triangle with smooth envelopes.
 */
function sfxTone(ctx, { freq, at = 0, dur = 0.3, type = 'triangle', vol = 0.2 }) {
  const t0 = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  // Soft attack, smooth decay — no clicks, no harsh edges.
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

/**
 * The sound palette. Synthesized for now — each entry is a single call
 * site, so swapping in real recordings (.mp3) later touches only here.
 */
const SFX = {
  /** Task complete: gentle rising C-major arpeggio, a soft "ta-da". */
  complete(ctx, k = 1) {
    sfxTone(ctx, { freq: 523.25, dur: 0.35, vol: 0.2 * k });
    sfxTone(ctx, { freq: 659.25, at: 0.09, dur: 0.35, vol: 0.2 * k });
    sfxTone(ctx, { freq: 783.99, at: 0.18, dur: 0.5, vol: 0.2 * k });
  },
  /** Focus session start: soft rising two-note "off we go". */
  start(ctx, k = 1) {
    sfxTone(ctx, { freq: 440, type: 'sine', dur: 0.18, vol: 0.15 * k });
    sfxTone(ctx, { freq: 659.25, at: 0.1, type: 'sine', dur: 0.3, vol: 0.15 * k });
  },
  /** Sprint finished: bright double bell — "ding-ding!". */
  sprint(ctx, k = 1) {
    sfxTone(ctx, { freq: 880, type: 'sine', dur: 0.25, vol: 0.18 * k });
    sfxTone(ctx, { freq: 880, at: 0.18, type: 'sine', dur: 0.4, vol: 0.18 * k });
    sfxTone(ctx, { freq: 1318.51, at: 0.18, type: 'sine', dur: 0.4, vol: 0.06 * k }); // shimmer
  },
};

/**
 * Plays an event's sound: the user's custom clip if one is set, otherwise
 * the synthesized palette. Honors the per-event volume (both paths) and the
 * cut-off length (clips only; 0 = play the whole clip). Clips ease out over
 * the last few ms instead of stopping dead. Fire-and-forget.
 */
function playEventSound(name) {
  const { vol, dur } = sfxPref(name);
  const custom = sfxPlayers[name];
  if (custom) {
    clearTimeout(sfxCutTimers[name]);
    cancelAnimationFrame(sfxFades[name]);
    try {
      custom.volume = Math.min(1, Math.max(0, vol / 100));
      custom.currentTime = 0;
      custom.play().catch(() => {});
      if (dur > 0) {
        // Ease out so the clip reaches silence right at the cut-off mark.
        sfxCutTimers[name] = setTimeout(() => sfxFadeOut(name, custom),
          Math.max(0, dur * 1000 - SFX_FADE_MS));
      } else {
        sfxArmEndFade(name, custom);
      }
    } catch { /* ignore */ }
    return;
  }
  const ctx = getSfxCtx();
  if (!ctx || !SFX[name]) return;
  try { SFX[name](ctx, Math.min(1, Math.max(0, vol / 100))); } catch { /* audio must never break app logic */ }
}

/** Silences everything: playing clips, pending cut-offs, and synth tails. */
function stopAllSfx() {
  for (const id of Object.keys(sfxPlayers)) {
    clearTimeout(sfxCutTimers[id]);
    cancelAnimationFrame(sfxFades[id]);
    const player = sfxPlayers[id];
    try { player.pause(); player.currentTime = 0; } catch { /* ignore */ }
  }
  // Suspends the shared context so in-flight synth tones die too.
  if (sfxCtx && sfxCtx.state === 'running') sfxCtx.suspend().catch(() => {});
}

/** Plays a named sound effect if enabled. Silently no-ops without Web Audio. */
function playSfx(name) {
  if (!sfxEnabled()) return;
  playEventSound(name);
}

/** Plays the completion sound regardless of the toggle (Settings preview). */
function previewSfx() {
  playEventSound('complete');
}

/** Loads any stored custom clips into playable Audio elements (called at init). */
async function initSfxPlayers() {
  if (!db) return;
  let entries = [];
  try { entries = await sfxStoreGetAll(); } catch { return; }
  for (const e of entries) {
    if (!e || !SFX_EVENTS.some(ev => ev.id === e.id) || !(e.blob instanceof Blob)) continue;
    sfxPlayers[e.id] = new Audio(URL.createObjectURL(e.blob));
    sfxNames[e.id] = e.name || '';
  }
  renderSfxControls();
}

/** Saves an uploaded clip for an event and persists it (no preview playback). */
async function setCustomSfx(eventId, file) {
  if (!file || !(file.type || '').startsWith('audio/')) {
    alert('That file doesn\u2019t look like audio.');
    return;
  }
  try {
    await sfxStorePut({ id: eventId, blob: file, name: file.name });
  } catch {
    alert('Could not save the audio clip.');
    return;
  }
  if (sfxPlayers[eventId]) URL.revokeObjectURL(sfxPlayers[eventId].src);
  clearTimeout(sfxCutTimers[eventId]);
  cancelAnimationFrame(sfxFades[eventId]);
  sfxPlayers[eventId] = new Audio(URL.createObjectURL(file));
  sfxNames[eventId] = file.name;
  renderSfxControls();
}

/** Removes an event's custom clip, falling back to the synth sound. */
async function clearCustomSfx(eventId) {
  try { await sfxStoreDelete(eventId); } catch { /* keep UI consistent anyway */ }
  clearTimeout(sfxCutTimers[eventId]);
  cancelAnimationFrame(sfxFades[eventId]);
  if (sfxPlayers[eventId]) URL.revokeObjectURL(sfxPlayers[eventId].src);
  delete sfxPlayers[eventId];
  delete sfxNames[eventId];
  renderSfxControls();
}

/** Syncs the custom-audio buttons and tuning inputs with stored state. */
function renderSfxControls() {
  SFX_EVENTS.forEach(({ id }) => {
    const upload = document.querySelector(`[data-sfx-upload="${id}"]`);
    const clear = document.querySelector(`[data-sfx-clear="${id}"]`);
    if (!upload || !clear) return;
    const has = Boolean(sfxPlayers[id]);
    upload.textContent = has ? 'Replace clip' : 'Upload clip';
    upload.title = has && sfxNames[id] ? sfxNames[id] : '';
    clear.hidden = !has;
    const { vol, dur } = sfxPref(id);
    const volInput = document.getElementById(`sfx-vol-${id}`);
    const volVal = document.getElementById(`sfx-volval-${id}`);
    const durInput = document.getElementById(`sfx-dur-${id}`);
    if (volInput) volInput.value = vol;
    if (volVal) volVal.textContent = `${vol}%`;
    if (durInput && document.activeElement !== durInput) durInput.value = dur;
  });
}

// ── Focus Timer ─────────────────────────────────────────────

/** Sessions shorter than this are not banked (mis-click protection). */
const MIN_SESSION_MS = 30_000;

/** @type {number | null} Id of the task whose focus view is open (null = closed). */
let focusTodoId = null;
/** @type {number | null} Id of the 1s tick interval while a session runs. */
let focusTickId = null;

// One-shot guard so a finished sprint chimes exactly once per sprint.
let sprintChimed = false;

const focusView = document.getElementById('focus-view');
const focusName = document.getElementById('focus-name');
const focusElapsedEl = document.getElementById('focus-elapsed');
const focusInstanceEl = document.getElementById('focus-instance');
const focusProgress = document.getElementById('focus-progress');
const focusFill = document.getElementById('focus-progress-fill');
const focusTarget = document.getElementById('focus-target');

/** Finds a todo by id across active and completed lists. */
function findTodoById(id) {
  return active.find(t => t.id === id) || completed.find(t => t.id === id) || null;
}

/** Formats milliseconds as m:ss or h:mm:ss (focus clock). */
function formatClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = n => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Finds the todo with a running timer, if any (one timer app-wide). */
function findRunningTimer() {
  return active.find(t => t.timerStartedAt) || completed.find(t => t.timerStartedAt) || null;
}

/** Current-cycle elapsed: banked cycle time plus the running session. */
function focusElapsed(todo, now = Date.now()) {
  return (todo.timeSpentMs || 0) + (todo.timerStartedAt ? now - todo.timerStartedAt : 0);
}

/** Visible session clock: since the session start, or since the last sprint
 *  pick (a sprint restarts the clock from 0). Banking still uses timerStartedAt. */
function sessionElapsed(todo, now = Date.now()) {
  if (!todo.timerStartedAt) return 0;
  return now - (todo.sprintStartedAt || todo.timerStartedAt);
}

/** All-time total: every banked session plus the running session. */
function focusAllTime(todo, now = Date.now()) {
  const logged = (todo.sessions || []).reduce((sum, s) => sum + s.ms, 0);
  return logged + (todo.timerStartedAt ? now - todo.timerStartedAt : 0);
}

/** Banks a finished running session onto the todo if long enough to matter. */
function bankRunningSession(todo, now = Date.now()) {
  if (!todo || !todo.timerStartedAt) return;
  const ms = now - todo.timerStartedAt;
  if (ms >= MIN_SESSION_MS) {
    todo.sessions = [...(todo.sessions || []), { startedAt: todo.timerStartedAt, ms }];
    todo.timeSpentMs = (todo.timeSpentMs || 0) + ms;
  }
  todo.timerStartedAt = null;
  // The sprint target belonged to the session that just ended.
  delete todo.sprintTargetMs;
  delete todo.sprintStartedAt;
}

/** Starts (or, with another running, swaps to) a focus session on a task. */
async function startFocusTimer(todo) {
  if (!todo || todo.timerStartedAt) return;
  const running = findRunningTimer();
  if (running) {
    const ok = await showConfirm(
      `"${running.text}" has been running for ${formatClock(Date.now() - running.timerStartedAt)}. ` +
      `Stop it and start "${todo.text}"?`
    );
    if (!ok) return;
    await stopFocusTimer(running);
  }
  todo.timerStartedAt = Date.now();
  // A fresh session starts clean: no sprint target, no restarted clock.
  delete todo.sprintTargetMs;
  delete todo.sprintStartedAt;
  await dbPut(todo);
  updateTimerButtons();
  openFocusView(todo);
  syncFocusTick();
  playSfx('start');
}

/** Stops a task's running session, banking it if over the threshold. */
async function stopFocusTimer(todo) {
  if (!todo || !todo.timerStartedAt) return;
  bankRunningSession(todo);
  await dbPut(todo);
  stopAllSfx(); // silence any sound that was still playing
  if (focusTodoId === todo.id) closeFocusView();
  syncFocusTick();
  updateTimerButtons();
}

/** Card button handler: stops a running session, or starts a plain one. */
async function toggleFocusTimer(id) {
  const todo = findTodoById(id);
  if (!todo) return;
  if (todo.timerStartedAt) await stopFocusTimer(todo);
  else await startFocusTimer(todo);
}

/** Opens the full-screen focus view for a running task. */
function openFocusView(todo) {
  focusTodoId = todo.id;
  // If the sprint target was already passed before opening, don't chime retroactively.
  sprintChimed = Boolean(todo.sprintTargetMs && sessionElapsed(todo) >= todo.sprintTargetMs);
  focusView.hidden = false;
  updateFocusUI();
}

/** Closes the focus view. The session keeps running. */
function closeFocusView() {
  focusTodoId = null;
  sprintChimed = false;
  focusView.hidden = true;
}

/** Refreshes running-card badges and the open focus view (1s tick). */
function updateFocusUI() {
  updateTimerButtons();
  if (focusTodoId == null) return;
  const todo = findTodoById(focusTodoId);
  if (!todo || !todo.timerStartedAt) { closeFocusView(); syncFocusTick(); return; }
  const now = Date.now();
  const elapsed = sessionElapsed(todo, now);
  const totalElapsed = focusElapsed(todo, now);
  const sprintActive = Boolean(todo.sprintTargetMs);
  focusName.textContent = todo.text;
  // Sprint: the big clock counts DOWN from the target and clamps at 0:00 —
  // the session itself keeps running (the card badge keeps counting up).
  focusElapsedEl.textContent = sprintActive
    ? formatClock(Math.max(0, todo.sprintTargetMs - elapsed))
    : formatClock(elapsed);
  // Small line under the clock: this task's total for the current instance
  // (banked cycle time + running session). Hidden when nothing is banked yet.
  focusInstanceEl.hidden = !(todo.timeSpentMs > 0);
  focusInstanceEl.textContent = `Task total: ${formatClock(totalElapsed)}`;
  // Bar semantics: a sprint bar counts the (restarted) session clock against
  // the sprint target; otherwise it mirrors the details bar — the whole
  // instance (banked + running) against the planned duration.
  // Chime once, the moment the sprint clock reaches its target.
  if (sprintActive && !sprintChimed && elapsed >= todo.sprintTargetMs) {
    sprintChimed = true;
    playSfx('sprint');
  }
  const barElapsed = sprintActive ? elapsed : totalElapsed;
  const durationMs = sprintActive ? todo.sprintTargetMs : (todo.duration ? getDurationMs(todo.duration) : null);
  if (durationMs) {
    focusProgress.hidden = false;
    focusTarget.hidden = false;
    focusFill.style.width = (Math.min(barElapsed / durationMs, 1) * 100).toFixed(1) + '%';
    focusFill.classList.toggle('over', barElapsed > durationMs);
    const sprintTag = sprintActive ? '🏃 ' : '';
    focusTarget.textContent = barElapsed > durationMs
      ? `${sprintTag}${formatInterval(durationMs)} planned · +${formatInterval(barElapsed - durationMs)} over`
      : `${sprintTag}${formatInterval(durationMs)} planned`;
    document.querySelectorAll('.focus-sprint-btn').forEach(btn => {
      btn.classList.toggle('active', todo.sprintTargetMs === Number(btn.dataset.sprint) * 60000);
    });
  } else {
    focusProgress.hidden = true;
    focusTarget.hidden = true;
  }
}

/** Builds the ⏱ "timer running" badge element for a task card. */
function buildTimerBadge(todo) {
  const badge = document.createElement('span');
  badge.className = 'badge timer-running';
  badge.dataset.action = 'timer-open';
  badge.dataset.id = String(todo.id);
  badge.title = 'Focus timer running — click to open';
  return badge;
}

/** Syncs card buttons/badges with running state (structural changes). */
function updateTimerButtons() {
  const now = Date.now();
  document.querySelectorAll('.todo-item').forEach(li => {
    const todo = findTodoById(Number(li.dataset.id));
    if (!todo) return;
    const running = Boolean(todo.timerStartedAt);
    const btn = li.querySelector('.timer-btn');
    if (btn) {
      btn.textContent = running ? 'Stop' : 'Start';
      btn.classList.toggle('running', running);
      btn.title = running ? 'Stop focus timer' : 'Start focus timer';
    }
    let badge = li.querySelector('.badge.timer-running');
    if (running) {
      if (!badge) {
        badge = buildTimerBadge(todo);
        const meta = li.querySelector('.meta');
        if (meta) meta.appendChild(badge);
      }
      badge.textContent = '⏱ ' + formatClock(sessionElapsed(todo, now));
    } else if (badge) {
      badge.remove();
    }

    // Keep an expanded details panel's focus stats live while ticking.
    const stats = li.querySelector('.focus-stats');
    if (stats) fillFocusStats(todo, stats);
  });
}

/**
 * Fills a `.focus-stats` container (details extras) with the task's current
 * focus cycle, progress bar, and all-time line. Used at build time and on
 * every 1s tick while a session runs.
 * @param {Object} todo
 * @param {HTMLElement} body - Container holding .focus-cycle / .focus-bar / .focus-alltime
 */
function fillFocusStats(todo, body) {
  const now = Date.now();
  const cycleEl = body.querySelector('.focus-cycle');
  const barEl = body.querySelector('.focus-bar');
  const fillEl = body.querySelector('.focus-bar-fill');
  const allTimeEl = body.querySelector('.focus-alltime');
  const elapsed = focusElapsed(todo, now);
  // Details show the task's planned cycle, not an in-session sprint override.
  const durationMs = todo.duration ? getDurationMs(todo.duration) : null;

  if (cycleEl) {
    cycleEl.textContent = durationMs
      ? `${formatInterval(elapsed)} of ${formatInterval(durationMs)} focused` +
        (elapsed > durationMs ? ` (+${formatInterval(elapsed - durationMs)} over)` : '')
      : `${formatInterval(elapsed)} focused`;
  }
  if (barEl && fillEl) {
    barEl.hidden = !durationMs;
    if (durationMs) {
      fillEl.style.width = (Math.min(elapsed / durationMs, 1) * 100).toFixed(1) + '%';
      fillEl.classList.toggle('over', elapsed > durationMs);
    }
  }
  if (allTimeEl) {
    const sessions = todo.sessions || [];
    const allTime = focusAllTime(todo, now);
    allTimeEl.textContent = allTime > 0
      ? `All-time: ${formatInterval(allTime)} · ${sessions.length} session${sessions.length === 1 ? '' : 's'}`
      : '';
    allTimeEl.hidden = allTime <= 0;
  }
}

/** Runs the 1s tick while a session is running; stops it otherwise. */
function syncFocusTick() {
  if (findRunningTimer()) {
    if (focusTickId == null) focusTickId = setInterval(updateFocusUI, 1000);
  } else if (focusTickId != null) {
    clearInterval(focusTickId);
    focusTickId = null;
  }
}

document.getElementById('focus-stop').addEventListener('click', () => stopFocusTimer(findTodoById(focusTodoId)));
document.getElementById('focus-close').addEventListener('click', closeFocusView);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && focusTodoId != null) closeFocusView();
});

// ── Focus-view sprint buttons: 🏃 5/10/20 min retarget the running session ──
document.querySelectorAll('.focus-sprint-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    const todo = findTodoById(focusTodoId);
    if (!todo || !todo.timerStartedAt) return;
    const ms = Number(btn.dataset.sprint) * 60 * 1000;
    if (todo.sprintTargetMs === ms) {
      delete todo.sprintTargetMs; // re-click clears
      delete todo.sprintStartedAt;
    } else {
      todo.sprintTargetMs = ms;
      todo.sprintStartedAt = Date.now(); // visible clock restarts from 0
      sprintChimed = false; // fresh sprint may chime when it finishes
    }
    await dbPut(todo);
    updateFocusUI();
  });
});

/**
 * Highlights the currently active filter buttons based on filter state.
 * @returns {void}
 */
function updateFilterButtons() {
  const btns = document.querySelectorAll('.filter-btn');
  btns.forEach(btn => {
    const filter = btn.dataset.filter;
    const ifilter = btn.dataset.ifilter;
    const dfilter = btn.dataset.dfilter;
    const ufilter = btn.dataset.ufilter;

    if (filter !== undefined) btn.classList.toggle('active', filter === statusFilter);
    if (ifilter !== undefined) btn.classList.toggle('active', ifilter === importanceFilter);
    if (dfilter !== undefined) btn.classList.toggle('active', dfilter === deadlineFilter);
    if (ufilter !== undefined) btn.classList.toggle('active', ufilter === urgencyFilter);
  });
}

// ── By-deadline repeat ─────────────────────────────────────────

/**
 * Frozen repeat interval (ms) captured when "By deadline" is chosen while
 * a future deadline is set: deadline − now. Re-captured whenever the
 * deadline changes; cleared on dialog close and whenever the repeat
 * selection changes away from by-deadline.
 * @type {number | null}
 */
let pendingByDeadlineMs = null;

/** Last value of the repeat select, used to bounce invalid selections. */
let lastRepeatValue = '';

/** Sets the hint line next to the repeat select (empty string clears it).
 *  The hint span keeps its space reserved (see .repeat-row in styles.css),
 *  so selecting "By deadline" never shifts the dialog layout. */
function setRepeatHint(text) {
  repeatHint.textContent = text || '';
}

/** Human label for the repeat badge: fixed values as-is, by-deadline as its interval. */
function repeatBadgeText(todo) {
  if (todo.repeat === 'by-deadline' && todo.repeatIntervalMs > 0) {
    return `every ${formatInterval(todo.repeatIntervalMs)}`;
  }
  return todo.repeat;
}

/** Removes the dynamically-added custom repeat option (edit dialogs only). */
function clearCustomRepeatOption() {
  document.getElementById('repeat-custom-option')?.remove();
}

// "By deadline" keeps the deadline field live: the deadline−now diff is
// captured as the repeat interval, and both the interval and the hint
// refresh whenever the deadline changes (fires on blur / picker
// confirmation). Without a usable future deadline the hint says
// "No deadline set".
function captureDeadlineInterval() {
  const deadlineMs = deadlineInput.value ? new Date(deadlineInput.value).getTime() : NaN;
  if (Number.isFinite(deadlineMs) && deadlineMs > Date.now()) {
    pendingByDeadlineMs = deadlineMs - Date.now();
    setRepeatHint(`Every ${formatInterval(pendingByDeadlineMs)}`);
  } else {
    pendingByDeadlineMs = null;
    setRepeatHint('No deadline set');
  }
}

repeatSelect.addEventListener('change', () => {
  if (repeatSelect.value === 'by-deadline') {
    captureDeadlineInterval();
  } else {
    pendingByDeadlineMs = null;
    setRepeatHint('');
  }
  lastRepeatValue = repeatSelect.value;
});

// The deadline field stays available under "By deadline": any change
// re-captures the interval and updates the hint.
deadlineInput.addEventListener('change', () => {
  if (repeatSelect.value === 'by-deadline') {
    captureDeadlineInterval();
  }
});

// ── Dialog Reset ───────────────────────────────────────────────

/** Resets the dialog to its default "add" state. */
/** Generates a unique-enough id without requiring a secure context. */
function newId() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// ── Dialog subtasks ────────────────────────────────────────────

/**
 * Rebuilds the dialog's subtask list from dialogSubtasks.
 */
function renderDialogSubtasks() {
  subtaskList.innerHTML = '';
  for (const st of dialogSubtasks) {
    const li = document.createElement('li');
    li.className = 'subtask-item';

    const label = document.createElement('label');
    label.className = 'subtask-label';

    const textEl = document.createElement('span');
    textEl.className = `subtask-text${st.done ? ' done' : ''}`;
    textEl.textContent = st.text;

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'subtask-check';
    check.checked = st.done;
    check.addEventListener('change', () => {
      st.done = check.checked;
      textEl.classList.toggle('done', st.done);
    });

    label.append(check, textEl);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'subtask-delete';
    delBtn.textContent = '✕';
    delBtn.title = 'Remove subtask';
    delBtn.addEventListener('click', () => {
      dialogSubtasks = dialogSubtasks.filter(s => s.id !== st.id);
      renderDialogSubtasks();
    });

    li.append(label, delBtn);
    subtaskList.appendChild(li);
  }
}

/**
 * Adds the subtask typed in subtaskInput to the dialog's working list.
 */
function addDialogSubtask() {
  const text = subtaskInput.value.trim();
  if (!text) return;
  dialogSubtasks.push({ id: newId(), text, done: false });
  subtaskInput.value = '';
  renderDialogSubtasks();
  subtaskInput.focus();
}

subtaskAddBtn.addEventListener('click', addDialogSubtask);
subtaskInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    addDialogSubtask();
  }
});

// ── Dialog attachments ─────────────────────────────────────────

/**
 * Formats a byte count as a short human-readable string.
 * @param {number} n
 * @returns {string}
 */
function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

/**
 * Triggers a browser download of a blob under the given filename.
 * Revoke is deferred so the download has started in every browser.
 */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Revokes all thumbnail object URLs (called before re-render and on close).
 */
function clearAttachmentThumbs() {
  for (const url of attachmentThumbUrls) URL.revokeObjectURL(url);
  attachmentThumbUrls = [];
}

/**
 * Rebuilds the dialog's attachment list from dialogAttachments, then the
 * image gallery. The gallery handles previews; list rows manage (download
 * / remove) all attachments.
 */
function renderDialogAttachments() {
  clearAttachmentThumbs();
  attachmentList.innerHTML = '';
  for (const att of dialogAttachments) {
    const li = document.createElement('li');
    li.className = 'attachment-item';

    const nameEl = document.createElement('span');
    nameEl.className = 'attachment-name';
    nameEl.textContent = att.name;
    nameEl.title = 'Download';
    nameEl.addEventListener('click', () => downloadBlob(att.blob, att.name));

    const sizeEl = document.createElement('span');
    sizeEl.className = 'attachment-size';
    sizeEl.textContent = formatBytes(att.size);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'subtask-delete';
    delBtn.textContent = '✕';
    delBtn.title = 'Remove attachment';
    delBtn.addEventListener('click', () => {
      dialogAttachments = dialogAttachments.filter(a => a.id !== att.id);
      renderDialogAttachments();
    });

    li.append(nameEl, sizeEl, delBtn);
    attachmentList.appendChild(li);
  }
  renderGallery();
}

// Must match the .gallery-track gap in styles.css.
const GALLERY_GAP = 8;

/**
 * Rebuilds the swipeable image gallery from dialogAttachments. Non-image
 * attachments are skipped; the gallery is hidden entirely when there are
 * no images. The scroll position is preserved across re-renders so adding
 * or removing an attachment doesn't yank the user back to slide one.
 */
function renderGallery() {
  const images = dialogAttachments.filter(a => a.type && a.type.startsWith('image/'));
  if (images.length === 0) {
    attachmentGallery.hidden = true;
    galleryTrack.innerHTML = '';
    return;
  }
  const savedScroll = galleryTrack.scrollLeft;
  galleryTrack.innerHTML = '';
  for (const att of images) {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(att.blob);
    img.alt = att.name;
    attachmentThumbUrls.push(img.src);
    galleryTrack.appendChild(img);
  }
  attachmentGallery.hidden = false;
  galleryTrack.scrollLeft = savedScroll;
  updateGalleryState();
}

/**
 * Syncs the gallery counter and prev/next visibility with the current
 * scroll position. Runs on scroll (native swipe / trackpad / keyboard)
 * and after each re-render.
 */
function updateGalleryState() {
  const n = galleryTrack.children.length;
  if (n === 0) return;
  const step = galleryTrack.clientWidth + GALLERY_GAP;
  const i = Math.min(n - 1, Math.max(0, Math.round(galleryTrack.scrollLeft / step)));
  galleryCounter.textContent = `${i + 1} / ${n}`;
  galleryPrev.hidden = i === 0;
  galleryNext.hidden = i === n - 1;
}

// Gallery navigation: the arrows step exactly one slide. Native swipe
// (mobile), trackpad/shift+scroll (desktop) and keyboard (the track is
// focusable) all work directly on the track; the scroll listener keeps
// the counter and arrows in sync with any of them.
galleryTrack.addEventListener('scroll', updateGalleryState, { passive: true });
function scrollGallery(dir) {
  const reduceMotion = document.documentElement.classList.contains('reduce-motion');
  galleryTrack.scrollBy({
    left: dir * (galleryTrack.clientWidth + GALLERY_GAP),
    behavior: reduceMotion ? 'auto' : 'smooth'
  });
}
galleryPrev.addEventListener('click', () => scrollGallery(-1));
galleryNext.addEventListener('click', () => scrollGallery(1));

attachmentInput.addEventListener('change', () => {
  for (const file of attachmentInput.files) {
    dialogAttachments.push({
      id: newId(),
      name: file.name,
      type: file.type,
      size: file.size,
      blob: file
    });
  }
  attachmentInput.value = '';
  renderDialogAttachments();
});

// Clear the working lists whenever the dialog closes (cancel, submit, ESC, backdrop)
// so state never leaks into the next open. renderDialogAttachments() also
// revokes any thumbnail object URLs.
dialog.addEventListener('close', () => {
  dialogSubtasks = [];
  dialogAttachments = [];
  clearCustomRepeatOption();
  pendingByDeadlineMs = null;
  lastRepeatValue = '';
  setRepeatHint('');
  renderDialogSubtasks();
  renderDialogAttachments();
});

function resetDialog() {
  editingTodoId = null;
  dialogSubmit.textContent = 'Add';
  dialogDelete.style.display = 'none';
  todoForm.reset();
  deadlineInput.value = '';
  durationSelect.value = '5';
  notesInput.value = '';
}

// ── Actions ────────────────────────────────────────────────────

/**
 * Opens the dialog in edit mode, pre-filling fields with the task's values.
 * @param {Todo} todo - The task to edit.
 */
function openEditDialog(todo) {
  editingTodoId = todo.id;

  clearCustomRepeatOption();
  pendingByDeadlineMs = null;

  todoInput.value = todo.text;
  if (todo.repeat === 'by-deadline' && todo.repeatIntervalMs > 0) {
    // Frozen interval: shown as a distinct, off-colour custom option.
    // Plain "By deadline" stays available to remake the interval from a
    // freshly entered deadline instead.
    const opt = document.createElement('option');
    opt.id = 'repeat-custom-option';
    opt.value = 'by-deadline-custom';
    opt.textContent = `Every ${formatInterval(todo.repeatIntervalMs)}`;
    opt.style.color = 'var(--color-text-muted)';
    repeatSelect.appendChild(opt);
    repeatSelect.value = 'by-deadline-custom';
    setRepeatHint('');
  } else {
    repeatSelect.value = todo.repeat || '';
    setRepeatHint('');
  }
  lastRepeatValue = repeatSelect.value;
  importanceSelect.value = todo.importance;
  durationSelect.value = todo.duration || '5';
  deadlineInput.value = todo.deadline ? msToDatetimeLocal(todo.deadline) : '';
  notesInput.value = todo.notes || '';
  dialogSubtasks = (todo.subtasks || []).map(s => ({ ...s }));
  renderDialogSubtasks();
  dialogAttachments = (todo.attachments || []).map(a => ({ ...a }));
  renderDialogAttachments();

  dialogSubmit.textContent = 'Save';
  dialogDelete.style.display = 'inline-block';

  dialog.showModal();
  todoInput.focus();
}

/**
 * Converts a millisecond timestamp to datetime-local string.
 * @param {number} timestamp
 * @returns {string}
 */
function msToDatetimeLocal(timestamp) {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${mo}-${da}T${h}:${mi}`;
}

/**
 * Adds a new todo, saves it to IndexedDB, and re-renders.
 * @param {string} text
 * @param {string} repeat
 * @param {'high' | 'medium' | 'low'} importance
 * @param {string | null} deadlineStr - datetime-local string
 * @param {string} duration
 * @param {number} [repeatIntervalMs] - Frozen interval for by-deadline repeats
 * @returns {Promise<void>}
 */
async function addTodo(text, repeat, importance, deadlineStr, duration, notes, subtasks, attachments, repeatIntervalMs) {
  const now = Date.now();
  const deadlineMs = deadlineStr ? new Date(deadlineStr.replace(' ', 'T')).getTime() : null;
  const todo = {
    text,
    createdAt: now,
    repeat,
    importance,
    deadline: deadlineMs,
    duration,
    notes,
    subtasks: (subtasks || []).map(s => ({ ...s })),
    attachments: (attachments || []).map(a => ({ ...a })),
    completed: 0,
    completedAt: null,
    deleted: 0,
    deletedAt: null,
    profileId: currentProfileId
  };
  // By-deadline repeats carry a frozen interval captured from the deadline
  // at creation; the deadline field itself stays empty.
  if (repeat === 'by-deadline' && repeatIntervalMs > 0) todo.repeatIntervalMs = repeatIntervalMs;
  syncNextRepeatDate(todo);
  const id = await dbAdd(todo);
  todo.id = id;
  active.unshift(todo);
  const item = buildItem(todo, 'active');
  activeListEl.prepend(item);
  const emptyMsg = activeListEl.querySelector('.empty-state');
  if (emptyMsg) emptyMsg.remove();
  updateFooter();
  updateFilterButtons();
}

/**
 * Updates an existing task with new values, persists to IndexedDB, and updates the DOM element in place.
 * @param {number} id - Todo ID to update.
 * @param {string} text - New task description.
 * @param {string} repeat - New repeat schedule.
 * @param {'high' | 'medium' | 'low'} importance - New priority level.
 * @param {string | null} deadlineStr - New datetime-local string.
 * @param {string} duration - New duration string.
 * @param {number} [repeatIntervalMs] - Frozen interval for by-deadline repeats;
 *   when omitted, an existing by-deadline task keeps its stored interval.
 * @returns {Promise<void>}
 */
async function updateTodo(id, text, repeat, importance, deadlineStr, duration, notes, subtasks, attachments, repeatIntervalMs) {
  // Search in active first, then completed
  const todo = active.find(t => t.id === id) || completed.find(t => t.id === id);
  if (!todo) return;

  todo.text = text;
  const prevRepeat = todo.repeat;
  todo.repeat = repeat || null;
  // By-deadline tasks carry a frozen interval; any other repeat doesn't.
  // Editing a by-deadline task via its custom option passes no interval,
  // so the stored one is kept.
  if (todo.repeat === 'by-deadline') {
    if (repeatIntervalMs > 0) todo.repeatIntervalMs = repeatIntervalMs;
  } else {
    delete todo.repeatIntervalMs;
  }
  // Keep the next cycle in sync with the (possibly changed) repeat.
  // Completed tasks anchor to completedAt; active tasks keep a still-future
  // date unless the repeat changed or the date already passed.
  if (todo.completed === 1) {
    syncNextRepeatDate(todo, todo.completedAt || Date.now());
  } else if (prevRepeat !== todo.repeat || !todo.nextRepeatDate || todo.nextRepeatDate <= Date.now()) {
    syncNextRepeatDate(todo);
  }
  todo.importance = importance;
  todo.duration = duration;
  todo.deadline = deadlineStr ? new Date(deadlineStr.replace(' ', 'T')).getTime() : null;
  todo.notes = notes;
  todo.subtasks = (subtasks || []).map(s => ({ ...s }));
  todo.attachments = (attachments || []).map(a => ({ ...a }));

  await dbPut(todo);
  updateTodoInDOM(todo);
  updateFooter();
  updateFilterButtons();
}

/**
 * Toggles a subtask's done state from the details panel.
 * Persists the todo and updates the panel item, heading, and N/M badge in place
 * (a full item rebuild would collapse the open panel).
 * @param {number} todoId
 * @param {string} subtaskId
 * @returns {Promise<void>}
 */
async function toggleSubtask(todoId, subtaskId) {
  const todo = active.find(t => t.id === todoId) || completed.find(t => t.id === todoId);
  if (!todo || !todo.subtasks) return;
  const subtask = todo.subtasks.find(s => s.id === subtaskId);
  if (!subtask) return;

  subtask.done = !subtask.done;
  await dbPut(todo);

  const doneCount = todo.subtasks.filter(s => s.done).length;
  const el = document.querySelector(`li[data-id="${todoId}"]`);
  if (!el) return;

  const stItem = el.querySelector(`.subtask-item[data-subtask-id="${subtaskId}"]`);
  if (stItem) {
    stItem.classList.toggle('done', subtask.done);
    stItem.title = subtask.done ? 'Mark as not done' : 'Mark as done';
    const stCheck = stItem.querySelector('.subtask-check');
    if (stCheck) stCheck.textContent = subtask.done ? '✓' : '○';
  }

  const stHeading = el.querySelector('.subtasks-section .extras-heading');
  if (stHeading) stHeading.textContent = `Subtasks (${doneCount}/${todo.subtasks.length})`;

  const stBadge = el.querySelector('.badge.subtasks');
  if (stBadge) {
    stBadge.textContent = `${doneCount}/${todo.subtasks.length}`;
    stBadge.title = `${doneCount} of ${todo.subtasks.length} subtasks done`;
  }
}

/**
 * Toggles a todo's completion status. Sets completed flag and completedAt timestamp.
 * @param {number} id - Todo ID
 * @returns {Promise<void>}
 */
async function toggleTodo(id) {
  // Search in active first, then completed
  const todo = active.find(t => t.id === id) || completed.find(t => t.id === id);
  if (!todo) return;

  if (todo.completed === 0) {
    // Complete: active → completed (any stacked cycles are consumed)
    playSfx('complete');
    todo.completed = 1;
    todo.completedAt = Date.now();
    syncNextRepeatDate(todo);
    todo.repeatStack = 0;
    // Focus timer: bank any running session, then clear the cycle counter.
    // The session log survives — it is this task's permanent history.
    bankRunningSession(todo);
    todo.timeSpentMs = 0;
    if (focusTodoId === todo.id) closeFocusView();
    syncFocusTick();
    updateTimerButtons();
    const idx = active.indexOf(todo);
    if (idx > -1) active.splice(idx, 1);
    binaryInsert(completed, todo, (a, b) => b.completedAt - a.completedAt);
    removeTodoFromDOM(todo.id);
  } else {
    // Decomplete: completed → active (fresh schedule from now)
    todo.completed = 0;
    todo.completedAt = null;
    syncNextRepeatDate(todo);
    todo.repeatStack = 0;
    const idx = completed.indexOf(todo);
    if (idx > -1) completed.splice(idx, 1);
    binaryInsert(active, todo, (a, b) => b.createdAt - a.createdAt);
    removeTodoFromDOM(todo.id);
  }

  await dbPut(todo);
  completedPage = 1;
  updateFooter();
  updateFilterButtons();
}

/**
 * Deletes a todo after user confirmation. Sets deleted flag and deletedAt timestamp.
 * @param {number} id - Todo ID to delete.
 * @returns {Promise<void>}
 */
async function deleteTodo(id) {
  // Search in active first, then completed
  const activeIdx = active.findIndex(t => t.id === id);
  const completedIdx = completed.findIndex(t => t.id === id);
  const todo = activeIdx !== -1 ? active[activeIdx] : completedIdx !== -1 ? completed[completedIdx] : null;
  if (!todo) return;

  todo.deleted = 1;
  todo.deletedAt = Date.now();
  // A trashed task's timer shouldn't keep running invisibly — bank it.
  bankRunningSession(todo);
  if (focusTodoId === todo.id) closeFocusView();
  syncFocusTick();
  updateTimerButtons();

  if (activeIdx !== -1) {
    active.splice(activeIdx, 1);
  } else {
    completed.splice(completedIdx, 1);
  }
  deleted.push(todo);

  removeTodoFromDOM(todo.id);
  await dbPut(todo);
  trashPage = 1;
  updateFooter();
  updateFilterButtons();
  if (activeSettingsTab === 'trash') renderSettingsTrash();
}

/**
 * Restores a deleted todo back to active status.
 * @param {number} id - Todo ID to restore.
 * @returns {Promise<void>}
 */
async function restoreTrash(id) {
  const idx = deleted.findIndex(t => t.id === id);
  const todo = idx !== -1 ? deleted[idx] : null;
  if (!todo) return;

  const wasCompleted = todo.completed === 1;
  todo.deleted = 0;
  todo.deletedAt = null;
  // Restored active repeatables get a fresh next cycle from now.
  if (!wasCompleted) syncNextRepeatDate(todo);

  deleted.splice(idx, 1);
  if (wasCompleted) {
    binaryInsert(completed, todo, (a, b) => b.completedAt - a.completedAt);
  } else {
    active.push(todo);
  }

  removeTodoFromDOM(todo.id);
  await dbPut(todo);
  trashPage = 1;
  render();
}

/**
 * Permanently deletes a todo from the store.
 * @param {number} id - Todo ID to permanently delete.
 * @returns {Promise<void>}
 */
async function permanentDeleteTrash(id) {
  if (!(await showConfirm('Permanently delete this task? This cannot be undone.', true))) return;

  const idx = deleted.findIndex(t => t.id === id);
  if (idx === -1) return;
  deleted.splice(idx, 1);
  await dbDelete(id);

  // Pull the first item from the next page down to fill the gap.
  const trashItem = settingsDeletedList.querySelector(`li[data-id="${id}"]`);
  if (trashItem) {
    // Calculate which item to promote from the next page
    // Would be top of next page but delete 1 that's why minus 1
    const start = (trashPage) * PAGE_SIZE - 1;
    let replacementEl = null;
    if (start < deleted.length) {
      replacementEl = buildItem(deleted[start], 'deleted');
    }

    if (replacementEl) {
      settingsDeletedList.appendChild(replacementEl);
    }

    revokeTodoUrls(trashItem);
    trashItem.remove();
  }

  // Clamp trashPage to the new page count
  trashPage = Math.min(trashPage, Math.max(1, Math.ceil(deleted.length / PAGE_SIZE)));
  updateFooter();
  updateFilterButtons();

  // Always update the trash list UI — we're always in the trash context
  const trashPages = Math.max(1, Math.ceil(deleted.length / PAGE_SIZE));
  if (trashPages <= 1) {
    settingsPagination.innerHTML = '';
  } else {
    renderPagination(deleted.length, trashPages, trashPage, 'trash');
  }
  if (deleted.length === 0) {
    const emptyMsg = document.createElement('li');
    emptyMsg.className = 'empty-state';
    emptyMsg.textContent = 'Trash is empty.';
    settingsDeletedList.appendChild(emptyMsg);
  }
}

// ── Filter state ───────────────────────────────────────────────

/** @type {'active' | 'completed'} */
let statusFilter = 'active';

/** Maps status filter values to CSS view classes. */
const VIEW_CLASS_MAP = { active: 'view-active', completed: 'view-completed' };

/** @type {'all' | 'high' | 'medium' | 'low'} */
let importanceFilter = 'all';

/** @type {'all' | 'overdue' | 'today' | 'week'} */
let deadlineFilter = 'all';

/** @type {'all' | 'stressy' | 'balanced' | 'lax'} */
let urgencyFilter = 'all';

// ── Events ─────────────────────────────────────────────────────

// Open dialog
addBtn.addEventListener('click', () => {
  dialog.showModal();
  todoInput.focus();
});

// Cancel button
dialogCancel.addEventListener('click', () => {
  resetDialog();
  dialog.close();
});

// Delete button
dialogDelete.addEventListener('click', () => {
  if (editingTodoId !== null) {
    deleteTodo(editingTodoId);
  }
  resetDialog();
  dialog.close();
});

// Handle form submission
todoForm.addEventListener('submit', async e => {
  e.preventDefault();
  const text = todoInput.value.trim();
  if (!text) return;

  // Resolve the repeat selection: the custom option maps back to
  // 'by-deadline' with the task's frozen interval; a fresh "By deadline"
  // pick uses the interval captured from the deadline field.
  const repeatSel = repeatSelect.value;
  const repeatValue = repeatSel === 'by-deadline-custom' ? 'by-deadline' : repeatSel;
  let repeatIntervalMs;
  if (repeatSel === 'by-deadline') {
    // Re-capture from the live deadline field in case it changed without a
    // firing change event.
    captureDeadlineInterval();
    repeatIntervalMs = pendingByDeadlineMs;
    if (!(repeatIntervalMs > 0)) return;
  } else {
    repeatIntervalMs = undefined;
  }

  dialogSubmit.disabled = true;

  try {
    if (editingTodoId !== null) {
      await updateTodo(
        editingTodoId,
        text,
        repeatValue,
        importanceSelect.value,
        deadlineInput.value,
        durationSelect.value,
        notesInput.value.trim(),
        dialogSubtasks,
        dialogAttachments,
        repeatIntervalMs
      );
      resetDialog();
      dialog.close();
    } else {
      await addTodo(
        text,
        repeatValue,
        importanceSelect.value,
        deadlineInput.value,
        durationSelect.value,
        notesInput.value.trim(),
        dialogSubtasks,
        dialogAttachments,
        repeatIntervalMs
      );
      todoInput.value = '';
      notesInput.value = '';
      dialog.close();
    }
  } finally {
    dialogSubmit.disabled = false;
  }
});

// Status buttons
const statusBtns = document.querySelectorAll('.status-btn');
statusBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    statusFilter = btn.dataset.filter;
    todoList.className = VIEW_CLASS_MAP[statusFilter] || '';
    // Reset pagination when switching views
    if (statusFilter === 'completed') completedPage = 1;
    statusBtns.forEach(b => b.classList.toggle('active', b === btn));
    render();
  });
});

// Settings button
const settingsBtn = document.getElementById('settings-btn');
settingsBtn.addEventListener('click', () => {
  settingsDialog.showModal();
  switchSettingsTab(activeSettingsTab);
});

// Settings close button
settingsClose.addEventListener('click', () => {
  settingsDialog.close();
});

// Settings tabs
const settingsTabs = document.querySelectorAll('.settings-tab');
settingsTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    switchSettingsTab(tab.dataset.tab);
  });
});

function switchSettingsTab(tabName) {
  activeSettingsTab = tabName;
  settingsTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === tabName));
  document.querySelectorAll('.settings-tab-content').forEach(p => p.classList.remove('active'));
  const panel = document.getElementById(`settings-${tabName}`);
  if (panel) panel.classList.add('active');
  settingsPagination.parentElement.classList.toggle('hidden', tabName !== 'trash');
  if (tabName === 'trash') renderSettingsTrash();
  if (tabName === 'profiles') renderProfiles();
  if (tabName === 'notifications') renderNotifHistory();
}

// Extra filter buttons
const filterBtns = document.querySelectorAll('.filter-btn');
filterBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    if (btn.dataset.ifilter !== undefined) importanceFilter = btn.dataset.ifilter;
    if (btn.dataset.dfilter !== undefined) deadlineFilter = btn.dataset.dfilter;
    if (btn.dataset.ufilter !== undefined) urgencyFilter = btn.dataset.ufilter;
    render();
  });
});

// Filter toggle
filterToggle.addEventListener('click', () => {
  const isExpanded = filtersPanel.classList.toggle('expanded');
  filterToggle.classList.toggle('active', isExpanded);
});

// Event delegation for todo list items (works with section-based DOM)
todoList.addEventListener('click', (e) => {
  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  const id = Number(actionEl.dataset.id);

  switch (action) {
    case 'toggle':
      toggleTodo(id);
      break;
    case 'edit': {
      const editTodo = active.find(t => t.id === id) || completed.find(t => t.id === id);
      if (editTodo) openEditDialog(editTodo);
      break;
    }
    case 'expand-extras': {
      const item = actionEl.closest('.todo-item');
      if (item) {
        const expanded = item.classList.toggle('expanded');
        item.querySelectorAll('.expand-btn').forEach(btn => btn.setAttribute('aria-expanded', String(expanded)));
      }
      break;
    }
    case 'timer-toggle':
      toggleFocusTimer(id);
      break;
    case 'timer-open': {
      const timerTodo = active.find(t => t.id === id) || completed.find(t => t.id === id);
      if (timerTodo && timerTodo.timerStartedAt) openFocusView(timerTodo);
      break;
    }
    case 'toggle-subtask':
      // Subtask ids are string UUIDs (newId()), not numbers
      toggleSubtask(id, actionEl.dataset.subtaskId);
      break;
    case 'restore':
      restoreTrash(id);
      break;
    case 'perm-delete':
      permanentDeleteTrash(id);
      break;
  }
});

// Event delegation for settings trash list
settingsDeletedList.addEventListener('click', (e) => {
  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  const id = Number(actionEl.dataset.id);

  switch (action) {
    case 'restore':
      restoreTrash(id);
      break;
    case 'perm-delete':
      permanentDeleteTrash(id);
      break;
  }
});

// ── Settings Panel Handlers ────────────────────────────────────

/**
 * Encodes an ArrayBuffer as base64 in chunks (avoids call-stack limits on large files).
 * @param {ArrayBuffer} buf
 * @returns {string}
 */
function bufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/**
 * Converts a todo's attachments (Blobs) into JSON-safe base64 data URLs.
 * @param {Object[]} attachments
 * @returns {Promise<Object[]>}
 */
async function serializeAttachments(attachments) {
  const out = [];
  for (const att of attachments || []) {
    if (!att || !att.blob) continue;
    const buf = await att.blob.arrayBuffer();
    out.push({
      id: att.id,
      name: att.name,
      type: att.type,
      size: att.size,
      data: `data:${att.type || 'application/octet-stream'};base64,${bufferToBase64(buf)}`
    });
  }
  return out;
}

/**
 * Restores base64 data-URL attachments back into Blob objects.
 * @param {Object[]} attachments
 * @returns {Promise<Object[]>}
 */
/** Drops the autoincrement id and revives attachments, ready for a store write.
 *  @param {Object} todo - Todo as read from a backup.
 *  @param {Object} [extra] - Extra fields to set (e.g. profileId).
 *  @returns {Promise<Object>} */
async function prepareTodoForWrite(todo, extra = null) {
  const { id, ...rest } = todo;
  return { ...rest, ...(extra || {}), attachments: await deserializeAttachments(todo.attachments) };
}

async function deserializeAttachments(attachments) {
  const out = [];
  for (const att of attachments || []) {
    if (!att || typeof att.data !== 'string') continue;
    try {
      const blob = await fetch(att.data).then(r => r.blob());
      out.push({
        id: att.id || newId(),
        name: att.name,
        type: att.type || blob.type,
        size: blob.size,
        blob
      });
    } catch (err) {
      console.warn('Failed to restore attachment:', att.name, err);
    }
  }
  return out;
}

/**
 * Maps a todo array to export-safe copies with serialized attachments.
 * @param {Object[]} todos
 * @returns {Promise<Object[]>}
 */
async function prepareExportTodos(todos) {
  return Promise.all((todos || []).map(async todo => ({
    ...todo,
    attachments: await serializeAttachments(todo.attachments)
  })));
}

async function exportData() {
  try {
    const profiles = await dbGetProfiles();
    const allTodos = await dbGetAllTodos();
    const data = {
      version: 1,
      type: 'all',
      exportedAt: new Date().toISOString(),
      profiles,
      todos: await prepareExportTodos(allTodos)
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `todo-app-export-${new Date().toISOString().slice(0, 10)}.json`);
  } catch (err) {
    console.error('Export failed:', err);
    alert('Failed to export data.');
  }
}

/**
 * Exports a single profile with all of its tasks as a profile file.
 * @param {number} id
 */
async function exportProfile(id) {
  try {
    const profiles = await dbGetProfiles();
    const profile = profiles.find(p => p.id === id);
    if (!profile) return;
    const { active, completed, deleted } = await dbGet(id);
    const data = {
      version: 1,
      type: 'profile',
      exportedAt: new Date().toISOString(),
      profile: { name: profile.name },
      todos: await prepareExportTodos([...active, ...completed, ...deleted])
    };
    const slug = profile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `todo-app-profile-${slug || 'profile'}-${new Date().toISOString().slice(0, 10)}.json`);
  } catch (err) {
    console.error('Profile export failed:', err);
    alert('Failed to export profile.');
  }
}

/**
 * Reads a file as JSON. Resolves null (with an alert) on read or parse failure.
 * @param {File} file
 * @returns {Promise<Object|null>}
 */
function readJsonFile(file) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onerror = () => {
      alert('Failed to read the file.');
      resolve(null);
    };
    reader.onload = (ev) => {
      try {
        resolve(JSON.parse(ev.target.result));
      } catch {
        alert('Invalid JSON file.');
        resolve(null);
      }
    };
    reader.readAsText(file);
  });
}

/**
 * Full import: dispatches on the file's format. "all" files restore
 * everything, "profile" files add a profile, legacy files overwrite
 * the current profile.
 */
async function importData(e) {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = '';
  const data = await readJsonFile(file);
  if (data === null) return;
  if (data.version === 1 && data.type === 'profile') await importProfileFile(data);
  else if (data.version === 1 && data.type === 'all') await restoreAllData(data);
  else if (data.active || data.completed || data.deleted) await importLegacyData(data);
  else alert('Invalid data file — no tasks found.');
}

/**
 * Profile import: only accepts profile files — adds a new profile,
 * never overwrites anything.
 */
async function importProfileData(e) {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = '';
  const data = await readJsonFile(file);
  if (data === null) return;
  if (data.version === 1 && data.type === 'profile') {
    await importProfileFile(data);
  } else {
    alert('Not a profile file. Use Import Data for full backups.');
  }
}

/**
 * Adds the file's profile as a new profile (name from the file) with its
 * tasks. Existing profiles and tasks are untouched.
 */
async function importProfileFile(data) {
  const name = (data.profile && data.profile.name) || 'Imported';
  const todoCount = Array.isArray(data.todos) ? data.todos.length : 0;
  if (!(await showConfirm(`Add a new profile "${name}" with ${todoCount} ${todoCount === 1 ? 'task' : 'tasks'}? Existing data is not modified.`))) return;
  try {
    const prepared = [];
    for (const todo of data.todos || []) {
      prepared.push(await prepareTodoForWrite(todo));
    }
    // Profile + tasks in one transaction so a failed import rolls back cleanly
    await new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_NAME, PROFILES_STORE_NAME], 'readwrite');
      const profileReq = tx.objectStore(PROFILES_STORE_NAME).add({ name });
      profileReq.onsuccess = () => {
        const newProfileId = profileReq.result;
        for (const todo of prepared) {
          const req = tx.objectStore(STORE_NAME).add({ ...todo, profileId: newProfileId });
          req.onerror = () => console.warn('Failed to import todo:', req.error);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
      profileReq.onerror = () => reject(profileReq.error);
    });
    renderProfiles();
    alert(`Profile "${name}" imported.`);
  } catch (err) {
    console.error('Profile import failed:', err);
    alert('Failed to import profile.');
  }
}

/**
 * Restores a full backup: replaces all profiles and tasks.
 */
async function restoreAllData(data) {
  if (!(await showConfirm('Importing will replace ALL profiles and tasks. Continue?', true))) return;
  // Validate BEFORE wiping: a backup with no profiles would destroy
  // everything and leave nothing to restore.
  const profilesIn = (Array.isArray(data.profiles) ? data.profiles : []).filter(p => p && p.id != null);
  if (profilesIn.length === 0) {
    alert('Invalid backup — it contained no profiles. Nothing was changed.');
    return;
  }
  try {
    const knownIds = new Set(profilesIn.map(p => p.id));
    const prepared = [];
    let orphans = 0;
    for (const todo of data.todos || []) {
      // Tasks whose profile isn't in the backup would be invisible orphans.
      if (!knownIds.has(todo.profileId)) { orphans++; continue; }
      prepared.push(await prepareTodoForWrite(todo));
    }
    // Wipe + write in one transaction; profile ids are kept so the
    // tasks' profileId references stay valid.
    const tx = db.transaction([STORE_NAME, PROFILES_STORE_NAME], 'readwrite');
    const todosStore = tx.objectStore(STORE_NAME);
    const profilesStore = tx.objectStore(PROFILES_STORE_NAME);
    todosStore.clear();
    profilesStore.clear();
    for (const profile of profilesIn) {
      profilesStore.put({ id: profile.id, name: profile.name });
    }
    for (const todo of prepared) {
      const req = todosStore.add(todo);
      req.onerror = () => console.warn('Failed to import todo:', req.error);
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const profiles = await dbGetProfiles();
    const next = profiles.find(p => p.id === currentProfileId) || profiles[0];
    if (!next) {
      // Unreachable after the pre-wipe guard; kept as a safety net.
      alert('The backup contained no profiles.');
      return;
    }
    await activateProfile(next.id);
    alert(`Data imported successfully!${orphans ? ` (${orphans} task(s) skipped — unknown profile)` : ''}`);
  } catch (err) {
    console.error('Import failed:', err);
    alert('Failed to import data.');
  }
}

/**
 * Legacy format ({active, completed, deleted}): overwrites the current profile.
 */
async function importLegacyData(data) {
  if (!(await showConfirm('Importing will overwrite all tasks in the current profile. Continue?', true))) return;
  try {
    // Restore attachments to Blobs before writing (async, so outside the transaction)
    const prepared = [];
    for (const arr of [data.active, data.completed, data.deleted]) {
      if (Array.isArray(arr)) {
        for (const todo of arr) {
          prepared.push(await prepareTodoForWrite(todo, { profileId: currentProfileId }));
        }
      }
    }

    // Wipe + write in one transaction so a failed import can't leave the
    // profile empty (a rejected tx rolls back both the deletes and the adds).
    const existingKeys = await new Promise((resolve, reject) => {
      const readTx = db.transaction(STORE_NAME, 'readonly');
      const req = readTx.objectStore(STORE_NAME).index('profileId').getAllKeys(IDBKeyRange.only(currentProfileId));
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    existingKeys.forEach(key => store.delete(key));
    const importCounts = prepared.map(todo => {
      const req = store.add(todo);
      req.onerror = () => console.warn('Failed to import todo:', req.error);
      return req;
    });
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const failedCount = importCounts.filter(r => r.error).length;
    const totalCount = data.active?.length + data.completed?.length + data.deleted?.length || 0;
    console.log(`Imported ${totalCount - failedCount} todos`);

    // Refresh JS state
    const { active: activeArr, completed: completedArr, deleted: deletedArr } = await dbGet(currentProfileId);
    active = activeArr;
    completed = completedArr;
    deleted = deletedArr;
    render();
    // Imported todos get fresh ids, so any open focus view is stale — close
    // it and resume the 1s tick if the imported data has a running session.
    closeFocusView();
    syncFocusTick();
    alert('Data imported successfully!');
  } catch (err) {
    console.error('Import failed:', err);
    alert('Failed to import data.');
  }
}

/**
 * Permanently deletes trashed tasks older than 30 days, across all profiles.
 * Syncs the current profile's in-memory trash list afterwards.
 * @returns {Promise<void>}
 */
async function purgeAllTrash() {
  if (!(await showConfirm('Permanently delete trashed tasks older than 30 days, across all profiles? This cannot be undone.', true))) return;
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);
  const request = store.index('deleted').getAll(1);
  request.onsuccess = () => {
    request.result
      .filter(t => t.deletedAt && t.deletedAt < cutoff)
      .forEach(t => store.delete(t.id));
  };
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  const before = deleted.length;
  deleted = deleted.filter(t => !(t.deletedAt && t.deletedAt < cutoff));
  if (before !== deleted.length) {
    render();
    console.log(`Trash purge: ${before - deleted.length} item(s) purged`);
  }
}

async function clearAllData() {
  if (!(await showConfirm('Are you sure you want to clear ALL data? This cannot be undone.', true))) return;
  active = [];
  completed = [];
  deleted = [];
  const tx = db.transaction(STORE_NAME, 'readwrite');
  tx.objectStore(STORE_NAME).clear();
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  render();
  settingsDialog.close();
}

function toggleNotifications(e) {
  const enabled = e.target.checked;
  localStorage.setItem('notifEnabled', JSON.stringify(enabled));
  if (enabled && 'Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

function toggleMotion(e) {
  document.documentElement.classList.toggle('reduce-motion', e.target.checked);
}

function toggleSfx(e) {
  localStorage.setItem('sfxEnabled', JSON.stringify(e.target.checked));
}

// ── Service Worker Registration ────────────────────────────────

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js');
      console.log('Service Worker registered:', registration.scope);

      // Ask for notification permission
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission();
      }

    } catch (err) {
      console.error('Service Worker registration failed:', err);
    }
  });
}

// ── Init ───────────────────────────────────────────────────────

/**
 * Ensures the 'todos' object store exists. If missing (e.g. after manual DB deletion),
 * closes the current connection, deletes the DB, and reopens fresh.
 * @returns {Promise<void>}
 */
async function ensureStore() {
  const hasTodos = db.objectStoreNames.contains('todos');
  const hasProfiles = db.objectStoreNames.contains(PROFILES_STORE_NAME);
  if (hasTodos && hasProfiles) return;
  console.warn('Missing stores — recreating database');
  db.close();
  db = null;
  return new Promise((resolve, reject) => {
    const deleteReq = indexedDB.deleteDatabase('TodoAppDB');
    deleteReq.onsuccess = () => {
      // Now open fresh — onupgradeneeded will fire for a brand-new DB
      const openReq = indexedDB.open('TodoAppDB', DB_VERSION);
      openReq.onupgradeneeded = onUpgradeNeeded;
      openReq.onsuccess = () => {
        db = openReq.result;
        resolve();
      };
      openReq.onerror = () => reject(openReq.error);
    };
    deleteReq.onerror = () => reject(deleteReq.error);
  });
}

/**
 * Determines which profile to load: the saved one if it still exists,
 * otherwise the first profile in the store. Persists the choice.
 * @returns {Promise<number | null>}
 */
async function resolveCurrentProfile() {
  const profiles = await dbGetProfiles();
  if (profiles.length === 0) return null;
  const savedId = Number(localStorage.getItem('activeProfile')) || null;
  const current = profiles.some(p => p.id === savedId) ? savedId : profiles[0].id;
  localStorage.setItem('activeProfile', String(current));
  return current;
}

/**
 * Initializes the application: opens DB, loads todos, starts background checkers, and renders.
 * @returns {Promise<void>}
 */
async function init() {
  await openDB();
  await ensureStore();
  await initSfxPlayers();
  currentProfileId = await resolveCurrentProfile();
  const reemergeResult = await runScheduledReemergence();
  ({ active, completed, deleted } = await dbGet(currentProfileId));
  active.sort((a, b) => b.createdAt - a.createdAt);
  completed.sort((t1,t2)=>t2.completedAt - t1.completedAt);
  active.forEach(todo => {
    lastUrgencyMap.set(todo.id, calculateUrgency(todo.deadline, todo.duration));
  });
  checkTasks();
  notifyLoadEvents(reemergeResult);
  // Live deadline countdowns / urgency badges, refreshed in place every
  // minute (no DOM rebuild). Urgency *changes* are detected less often —
  // each one triggers a re-render plus a grouped notification.
  setInterval(updateTimers, 60 * 1000);
  setInterval(checkTasks, 5 * 60 * 1000);
  render();
  // Resume a persisted focus session if one was running (one timer app-wide).
  if (findRunningTimer()) syncFocusTick();
  // Setup settings panel event listeners
  document.getElementById('export-data')?.addEventListener('click', exportData);
  document.getElementById('import-data-btn')?.addEventListener('click', () => document.getElementById('import-data')?.click());
  document.getElementById('import-data')?.addEventListener('change', importData);
  document.getElementById('import-profile-btn')?.addEventListener('click', () => document.getElementById('import-profile')?.click());
  document.getElementById('import-profile')?.addEventListener('change', importProfileData);
  document.getElementById('purge-trash')?.addEventListener('click', purgeAllTrash);
  document.getElementById('clear-data')?.addEventListener('click', clearAllData);
  document.getElementById('notif-toggle')?.addEventListener('change', toggleNotifications);
  if (document.getElementById('notif-toggle')) document.getElementById('notif-toggle').checked = notificationsEnabled();
  document.getElementById('sfx-toggle')?.addEventListener('change', toggleSfx);
  if (document.getElementById('sfx-toggle')) document.getElementById('sfx-toggle').checked = sfxEnabled();
  document.getElementById('sfx-test')?.addEventListener('click', previewSfx);
  document.querySelectorAll('[data-sfx-play]').forEach(btn => {
    btn.addEventListener('click', () => { stopAllSfx(); playEventSound(btn.dataset.sfxPlay); });
  });
  document.querySelectorAll('[data-sfx-upload]').forEach(btn => {
    btn.addEventListener('click', () => document.querySelector(`[data-sfx-input="${btn.dataset.sfxUpload}"]`)?.click());
  });
  document.querySelectorAll('[data-sfx-input]').forEach(input => {
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (file) setCustomSfx(input.dataset.sfxInput, file);
      input.value = '';
    });
  });
  document.querySelectorAll('[data-sfx-clear]').forEach(btn => {
    btn.addEventListener('click', () => clearCustomSfx(btn.dataset.sfxClear));
  });
  // Per-event volume + cut-off tuning
  SFX_EVENTS.forEach(({ id }) => {
    const vol = document.getElementById(`sfx-vol-${id}`);
    const volVal = document.getElementById(`sfx-volval-${id}`);
    const dur = document.getElementById(`sfx-dur-${id}`);
    vol?.addEventListener('input', () => {
      setSfxPref(id, { vol: Number(vol.value) });
      if (volVal) volVal.textContent = `${vol.value}%`;
      if (sfxPlayers[id]) sfxPlayers[id].volume = Number(vol.value) / 100;
    });
    vol?.addEventListener('change', () => playEventSound(id)); // audition on release
    dur?.addEventListener('change', () => {
      const v = Math.max(0, Number(dur.value) || 0);
      dur.value = v;
      setSfxPref(id, { dur: v });
    });
  });
  document.getElementById('clear-notif-history')?.addEventListener('click', () => {
    localStorage.removeItem(NOTIF_HISTORY_KEY);
    renderNotifHistory();
  });
  document.getElementById('motion-toggle')?.addEventListener('change', toggleMotion);

  // Theme buttons
  const savedTheme = localStorage.getItem('theme') || 'styles';
  applyTheme(savedTheme);
  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      applyTheme(btn.dataset.theme);
    });
  });

  // Row style (even rows): none / lines / dots
  const savedRowStyle = localStorage.getItem('rowStyle') || 'dots';
  applyRowStyle(savedRowStyle);
  document.querySelectorAll('input[name="row-style"]').forEach(radio => {
    radio.checked = radio.value === savedRowStyle;
    radio.addEventListener('change', () => applyRowStyle(radio.value));
  });

  // Profile dialog
  const profileDialog = document.getElementById('profile-dialog');
  document.getElementById('profile-add-btn')?.addEventListener('click', () => openProfileDialog(null));
  document.getElementById('profile-save-btn')?.addEventListener('click', saveProfile);
  document.getElementById('profile-cancel-btn')?.addEventListener('click', () => profileDialog.close());
  profileDialog?.addEventListener('close', () => {
    editingProfileId = null;
    document.getElementById('profile-name-input').value = '';
  });

  // Event delegation for profiles list
  const profilesList = document.getElementById('settings-profiles-list');
  profilesList?.addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    const id = Number(actionEl.dataset.id);
    if (action === 'load') loadProfile(id);
    if (action === 'export') exportProfile(id);
    if (action === 'edit') openProfileDialog(id);
    if (action === 'delete') deleteProfile(id);
  });

//   // Notification: list active tasks every 300s
//   setInterval(() => {
//     sendForegroundNotification();
//   }, 300_000);
}

/**
 * Applies a theme by swapping the main stylesheet.
 * @param {string} theme - 'classic' or 'girly'
 */
function applyTheme(theme) {
  localStorage.setItem('theme', theme);
  document.querySelectorAll('[id^="theme-"]').forEach(link => link.disabled = true);
  if (theme !== 'styles') {
    const themeLink = document.getElementById(`theme-${theme}`);
    if (themeLink) themeLink.disabled = false;
  }
  const colorMap = { styles: '#3498db', girly: '#ff69b4', suave: '#0f3460', gothic: '#8b0000', farm: '#6b8e23' };
  document.querySelector('meta[name="theme-color"]').content = colorMap[theme] || '#3498db';
  document.querySelectorAll('.theme-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.theme === theme));
}

/**
 * Applies the even-row style via a class on <html>; no class = plain rows.
 * @param {string} style - 'none', 'lines', or 'dots'
 */
function applyRowStyle(style) {
  localStorage.setItem('rowStyle', style);
  document.documentElement.classList.toggle('row-dots', style === 'dots');
  document.documentElement.classList.toggle('row-lines', style === 'lines');
}

init().catch(err => {
  console.error('Failed to initialize app:', err);
  alert('Failed to start the app. Check the console for details.');
});
