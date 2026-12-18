const APP_ORIGIN = window.location.origin;
const CLIENT_ID_KEY = 'studyFlow.googleClientId';
const SETTINGS_KEY = 'studyFlow.preferences';
const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.me.readonly',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events'
].join(' ');

const state = {
  accessToken: null,
  expiresAt: 0,
  tokenClient: null,
  tasks: [],
  calendars: [],
  scheduleEntries: [],
  scheduleSourceUrl: '',
  scheduleAddNote: '',
  scheduleRequestedRange: null,
  selectedIds: new Set(),
  toastTimer: null,
  importTimer: null,
  scheduleImportTimer: null
};

const elements = {};

document.addEventListener('DOMContentLoaded', initializeApp);

function initializeApp() {
  [
    'weekRange', 'googleStatus', 'onoStatus', 'googleConnectButton', 'refreshClassroomButton',
    'signOutButton', 'clientIdInput', 'saveClientIdButton', 'importOnoButton', 'taskCount',
    'upcomingCount', 'selectedCount', 'syncHint', 'selectAllButton', 'clearTasksButton',
    'taskList', 'emptyState', 'studyTimeInput', 'sessionLengthInput', 'daysAheadInput',
    'reminderInput', 'calendarSelect', 'makeStudyEvents', 'makeDeadlineEvents',
    'createEventsButton', 'calendarNote', 'toast', 'openScheduleImportButton',
    'closeScheduleImportButton', 'scheduleImportPanel', 'readScheduleButton', 'scheduleUntilInput',
    'scheduleStatus', 'schedulePreview', 'scheduleWeekLabel', 'scheduleEntryList',
    'scheduleCalendarSelect', 'scheduleCalendarNote', 'addScheduleButton'
  ].forEach((id) => { elements[id] = document.getElementById(id); });

  elements.weekRange.textContent = getWeekRangeLabel(new Date());
  const today = new Date();
  elements.scheduleUntilInput.value = localDateKey(addMonths(today, 6));
  elements.scheduleUntilInput.max = localDateKey(addMonths(today, 12));
  elements.clientIdInput.value = localStorage.getItem(CLIENT_ID_KEY) || '';
  loadPreferences();
  bindEvents();
  renderTasks();
  updateGoogleUi();
}

function bindEvents() {
  elements.saveClientIdButton.addEventListener('click', saveClientId);
  elements.googleConnectButton.addEventListener('click', connectGoogle);
  elements.refreshClassroomButton.addEventListener('click', refreshClassroom);
  elements.signOutButton.addEventListener('click', disconnectGoogle);
  elements.importOnoButton.addEventListener('click', requestOnoImport);
  elements.openScheduleImportButton.addEventListener('click', toggleScheduleImportPanel);
  elements.closeScheduleImportButton.addEventListener('click', toggleScheduleImportPanel);
  elements.readScheduleButton.addEventListener('click', requestScheduleImport);
  elements.addScheduleButton.addEventListener('click', addScheduleToCalendar);
  elements.selectAllButton.addEventListener('click', toggleAllTasks);
  elements.clearTasksButton.addEventListener('click', clearImportedTasks);
  elements.createEventsButton.addEventListener('click', addSelectedEventsToCalendar);

  [elements.studyTimeInput, elements.sessionLengthInput, elements.daysAheadInput,
    elements.reminderInput, elements.makeStudyEvents, elements.makeDeadlineEvents]
    .forEach((control) => control.addEventListener('change', () => {
      savePreferences();
      assignPlanTimes();
      renderTasks();
      updateActionState();
    }));

  elements.calendarSelect.addEventListener('change', () => {
    elements.scheduleCalendarSelect.value = elements.calendarSelect.value;
    savePreferences();
  });
  elements.scheduleCalendarSelect.addEventListener('change', () => {
    elements.calendarSelect.value = elements.scheduleCalendarSelect.value;
    savePreferences();
  });
  elements.taskList.addEventListener('change', handleTaskListChange);

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== APP_ORIGIN) return;
    if (event.data?.source !== 'study-calendar-extension') return;
    if (event.data.type === 'ONO_IMPORT_RESULT') handleOnoImportResult(event.data);
    if (event.data.type === 'TSCHOOLKIT_IMPORT_RESULT') handleScheduleImportResult(event.data);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateGoogleUi();
  });
}

function loadPreferences() {
  let preferences = {};
  try {
    preferences = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
  } catch {
    preferences = {};
  }

  if (preferences.studyTime) elements.studyTimeInput.value = preferences.studyTime;
  if (preferences.sessionLength) elements.sessionLengthInput.value = preferences.sessionLength;
  if (preferences.daysAhead) elements.daysAheadInput.value = preferences.daysAhead;
  if (preferences.reminderMinutes) elements.reminderInput.value = preferences.reminderMinutes;
  if (typeof preferences.makeStudyEvents === 'boolean') elements.makeStudyEvents.checked = preferences.makeStudyEvents;
  if (typeof preferences.makeDeadlineEvents === 'boolean') elements.makeDeadlineEvents.checked = preferences.makeDeadlineEvents;
}

function savePreferences() {
  const preferences = {
    studyTime: elements.studyTimeInput.value,
    sessionLength: elements.sessionLengthInput.value,
    daysAhead: elements.daysAheadInput.value,
    reminderMinutes: elements.reminderInput.value,
    makeStudyEvents: elements.makeStudyEvents.checked,
    makeDeadlineEvents: elements.makeDeadlineEvents.checked,
    calendarId: elements.calendarSelect.value || elements.scheduleCalendarSelect.value || 'primary'
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(preferences));
}

function saveClientId() {
  const clientId = elements.clientIdInput.value.trim();
  if (!clientId || !clientId.endsWith('.apps.googleusercontent.com')) {
    showToast('請填入有效的 Google OAuth 用戶端 ID。', true);
    return;
  }
  localStorage.setItem(CLIENT_ID_KEY, clientId);
  showToast('Google Client ID 已儲存在這台裝置。');
}

function connectGoogle() {
  const clientId = elements.clientIdInput.value.trim() || localStorage.getItem(CLIENT_ID_KEY);
  if (!clientId) {
    document.querySelector('.setup-details').open = true;
    elements.clientIdInput.focus();
    showToast('先設定自己的 Google OAuth Client ID。', true);
    return;
  }
  if (!window.google?.accounts?.oauth2) {
    showToast('Google 登入元件尚未載入，請檢查網路後重試。', true);
    return;
  }

  localStorage.setItem(CLIENT_ID_KEY, clientId);
  elements.clientIdInput.value = clientId;
  state.tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: GOOGLE_SCOPES,
    callback: handleGoogleToken,
    error_callback: (error) => showToast(`Google 授權未完成：${error.message || error.type}`, true)
  });
  elements.googleStatus.textContent = '等待授權';
  elements.googleStatus.classList.add('is-warning');
  state.tokenClient.requestAccessToken({ prompt: 'select_account' });
}

async function handleGoogleToken(response) {
  if (response.error) {
    showToast(`Google 授權失敗：${response.error_description || response.error}`, true);
    updateGoogleUi();
    return;
  }
  state.accessToken = response.access_token;
  state.expiresAt = Date.now() + Number(response.expires_in || 3600) * 1000;
  elements.googleStatus.textContent = '已連線';
  elements.googleStatus.classList.remove('is-warning');
  elements.googleStatus.classList.add('is-connected');
  elements.googleConnectButton.textContent = '重新授權';
  elements.refreshClassroomButton.disabled = false;
  elements.signOutButton.hidden = false;
  elements.calendarNote.textContent = 'Google 已連線。選取課務並檢查讀書時段後，即可建立日曆事件。';

  try {
    const [classroomLoaded] = await Promise.all([refreshClassroom(), loadCalendars()]);
    if (classroomLoaded) showToast('Google Classroom 課務與可編輯日曆已同步。');
  } catch (error) {
    showToast(error.message, true);
  }
  updateActionState();
  updateScheduleActionState();
}

async function refreshClassroom() {
  if (!hasLiveToken()) {
    showToast('Google 授權已到期，請重新連接。', true);
    updateGoogleUi();
    return false;
  }

  setButtonLoading(elements.refreshClassroomButton, true, '同步中');
  try {
    const courses = await fetchAllPages('/classroom/v1/courses', 'courses', {
      courseStates: 'ACTIVE',
      pageSize: '100',
      fields: 'courses(id,name,section),nextPageToken'
    });
    const workItems = [];
    for (let index = 0; index < courses.length; index += 5) {
      const group = courses.slice(index, index + 5);
      const results = await Promise.all(group.map(async (course) => {
        const coursework = await fetchAllPages(`/classroom/v1/courses/${encodeURIComponent(course.id)}/courseWork`, 'courseWork', {
          pageSize: '100',
          orderBy: 'dueDate asc',
          fields: 'courseWork(id,title,description,state,dueDate,dueTime,alternateLink,workType),nextPageToken'
        });
        const notExpired = coursework.filter((work) => {
          const due = normalizeGoogleDue(work.dueDate, work.dueTime);
          return !due.value || !isOverdue({ dueAt: due.value, dueDateOnly: due.dateOnly });
        });
        const activeTasks = [];
        for (let workIndex = 0; workIndex < notExpired.length; workIndex += 5) {
          const workGroup = notExpired.slice(workIndex, workIndex + 5);
          const states = await Promise.all(workGroup.map((work) => getStudentSubmissionState(course, work)));
          workGroup.forEach((work, stateIndex) => {
            if (!['TURNED_IN', 'RETURNED'].includes(states[stateIndex])) {
              activeTasks.push(normalizeClassroomTask(course, work, states[stateIndex]));
            }
          });
        }
        return activeTasks;
      }));
      results.forEach((items) => workItems.push(...items));
    }
    replaceSourceTasks('classroom', workItems);
    if (!courses.length) {
      elements.syncHint.textContent = 'Classroom 沒有回傳課程。請確認連線時選的是有加入課程的 Google 帳號，再重新授權。';
    } else if (!workItems.length) {
      elements.syncHint.textContent = `已讀取 ${courses.length} 門課程，但沒有未繳交且未過期的課務。`;
    } else {
      elements.syncHint.textContent = `${courses.length} 門課程 · ${workItems.length} 項 Classroom 課務`;
    }
    elements.googleStatus.textContent = '已連線';
    elements.googleStatus.classList.remove('is-warning');
    elements.googleStatus.classList.add('is-connected');
    return true;
  } catch (error) {
    elements.syncHint.textContent = `Classroom 同步失敗：${error.message}`;
    showToast(error.message, true);
    return false;
  } finally {
    setButtonLoading(elements.refreshClassroomButton, false, '重新同步');
  }
}

async function loadCalendars() {
  if (!hasLiveToken()) return;
  const calendars = await fetchAllPages('/calendar/v3/users/me/calendarList', 'items', {
    minAccessRole: 'writer',
    maxResults: '250',
    fields: 'items(id,summary,primary,accessRole),nextPageToken'
  });
  state.calendars = calendars;
  const savedCalendarId = readPreferences().calendarId || 'primary';
  const writableCalendars = calendars.filter((calendar) => ['owner', 'writer'].includes(calendar.accessRole));
  if (!writableCalendars.length) writableCalendars.push({ id: 'primary', summary: '主要日曆', primary: true, accessRole: 'writer' });
  const selectedCalendarId = writableCalendars.some((calendar) => calendar.id === savedCalendarId)
    ? savedCalendarId
    : (writableCalendars.find((calendar) => calendar.primary)?.id || writableCalendars[0].id);
  [elements.calendarSelect, elements.scheduleCalendarSelect].forEach((selector) => {
    selector.replaceChildren();
    writableCalendars.forEach((calendar) => {
      const option = document.createElement('option');
      option.value = calendar.id;
      option.textContent = calendar.primary ? `${calendar.summary || '主要日曆'}（主要）` : calendar.summary || '未命名日曆';
      selector.append(option);
    });
    selector.value = selectedCalendarId;
    selector.disabled = false;
  });
  savePreferences();
}

async function fetchAllPages(path, collectionName, parameters) {
  const results = [];
  let pageToken = '';
  let pageCount = 0;
  do {
    const url = getGoogleApiUrl(path);
    Object.entries(parameters).forEach(([key, value]) => url.searchParams.set(key, value));
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const page = await googleRequest(url.toString());
    results.push(...(page[collectionName] || []));
    pageToken = page.nextPageToken || '';
    pageCount += 1;
  } while (pageToken && pageCount < 20);
  return results;
}

async function getStudentSubmissionState(course, work) {
  try {
    const submissions = await fetchAllPages(
      `/classroom/v1/courses/${encodeURIComponent(course.id)}/courseWork/${encodeURIComponent(work.id)}/studentSubmissions`,
      'studentSubmissions',
      {
        userId: 'me',
        pageSize: '10',
        fields: 'studentSubmissions(state),nextPageToken'
      }
    );
    return submissions[0]?.state || 'UNKNOWN';
  } catch (error) {
    if (error.status === 404) return 'UNKNOWN';
    throw error;
  }
}

function getGoogleApiUrl(path) {
  if (path.startsWith('/classroom/')) {
    return new URL(`https://classroom.googleapis.com${path.slice('/classroom'.length)}`);
  }
  return new URL(`https://www.googleapis.com${path}`);
}

function normalizeClassroomTask(course, work, submissionState = 'UNKNOWN') {
  const due = normalizeGoogleDue(work.dueDate, work.dueTime);
  return {
    id: `classroom:${course.id}:${work.id}`,
    source: 'Classroom',
    sourceKey: 'classroom',
    title: work.title || '未命名課務',
    courseName: course.name || '未命名課程',
    description: work.description || '',
    dueAt: due.value,
    dueDateOnly: due.dateOnly,
    submissionState,
    dueUnknown: !due.value,
    url: work.alternateLink || `https://classroom.google.com/c/${encodeURIComponent(course.id)}/a/${encodeURIComponent(work.id)}/details`,
    selected: false,
    planAt: '',
    planManual: false
  };
}

function normalizeGoogleDue(date, time) {
  if (!date?.year || !date?.month || !date?.day) return { value: null, dateOnly: false };
  const hours = Number(time?.hours || 0);
  const minutes = Number(time?.minutes || 0);
  const dueDate = new Date(date.year, date.month - 1, date.day, hours, minutes, Number(time?.seconds || 0));
  return { value: dueDate.toISOString(), dateOnly: !time };
}

function requestOnoImport() {
  elements.onoStatus.textContent = '尋找 OnO 分頁';
  elements.onoStatus.classList.add('is-warning');
  setButtonLoading(elements.importOnoButton, true, '讀取中');
  window.postMessage({ source: 'study-calendar-page', type: 'ONO_IMPORT_REQUEST' }, APP_ORIGIN);
  window.clearTimeout(state.importTimer);
  state.importTimer = window.setTimeout(() => {
    setButtonLoading(elements.importOnoButton, false, '從 OnO 匯入');
    elements.onoStatus.textContent = '需要擴充功能';
    elements.onoStatus.classList.remove('is-warning');
    showToast('尚未收到 OnO 資料。請依 README 載入本機擴充功能，並重新整理 OnO 分頁。', true);
  }, 2200);
}

function handleOnoImportResult(result) {
  window.clearTimeout(state.importTimer);
  setButtonLoading(elements.importOnoButton, false, '從 OnO 匯入');
  elements.onoStatus.classList.remove('is-warning');

  if (result.error) {
    elements.onoStatus.textContent = '無法匯入';
    showToast(result.error, true);
    return;
  }
  const importedTasks = (result.tasks || []).map(normalizeOnoTask).filter(Boolean);
  if (!importedTasks.length) {
    const { removedCount } = mergeOnoTasks([], new Set());
    elements.onoStatus.textContent = '未找到課務';
    if (removedCount) {
      showToast(`這次沒有讀到作業，已從清單移除過期的 ${removedCount} 項 OnO 課務。`);
      return;
    }
    showToast(result.message || '頁面上沒有讀到作業。請開啟 OnO 某一門課的作業或測驗清單後再試。', true);
    return;
  }
  const staleIds = new Set(importedTasks
    .filter((task) => task.completed || task.expired || isOverdue(task))
    .map((task) => task.id));
  const tasks = importedTasks.filter((task) => !task.completed && !task.expired && !isOverdue(task));
  const { addedCount, removedCount } = mergeOnoTasks(tasks, staleIds);
  const totalOnoTasks = state.tasks.filter((task) => task.sourceKey === 'ono').length;
  elements.onoStatus.textContent = `累計 ${totalOnoTasks} 項`;
  elements.onoStatus.classList.add('is-connected');
  elements.syncHint.textContent = `OnO 共 ${totalOnoTasks} 項課務`;
  if (!tasks.length) {
    showToast(`本頁讀取到 ${importedTasks.length} 項，全部已繳交或過期。${removedCount ? `已從清單移除 ${removedCount} 項。` : ''}`);
    return;
  }
  const removedMessage = removedCount ? `，移除已繳交或過期 ${removedCount} 項` : '';
  showToast(`本次讀取 ${tasks.length} 項，新增 ${addedCount} 項${removedMessage}，OnO 累計 ${totalOnoTasks} 項。`);
}

function toggleScheduleImportPanel() {
  const opening = elements.scheduleImportPanel.hidden;
  elements.scheduleImportPanel.hidden = !opening;
  elements.openScheduleImportButton.textContent = opening ? '收起課表匯入' : '匯入課表';
  if (opening) elements.scheduleImportPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function requestScheduleImport() {
  const startDate = localDateKey(new Date());
  const endDate = elements.scheduleUntilInput.value;
  if (!isValidScheduleDate(endDate) || endDate < startDate) {
    showToast('截止日期請選今天或之後的日期。', true);
    elements.scheduleUntilInput.focus();
    return;
  }
  state.scheduleRequestedRange = { startDate, endDate };

  state.scheduleEntries = [];
  state.scheduleSourceUrl = '';
  state.scheduleAddNote = '';
  elements.schedulePreview.hidden = true;
  elements.scheduleEntryList.replaceChildren();
  elements.scheduleStatus.textContent = '逐週讀取中';
  elements.scheduleStatus.classList.add('is-warning');
  elements.scheduleStatus.classList.remove('is-connected');
  setButtonLoading(elements.readScheduleButton, true, '逐週讀取中');
  updateScheduleActionState();
  window.postMessage({
    source: 'study-calendar-page',
    type: 'TSCHOOLKIT_IMPORT_REQUEST',
    startDate,
    endDate
  }, APP_ORIGIN);
  window.clearTimeout(state.scheduleImportTimer);
  state.scheduleImportTimer = window.setTimeout(() => {
    setButtonLoading(elements.readScheduleButton, false, '讀取未來課程');
    elements.scheduleStatus.textContent = '需重新載入';
    elements.scheduleStatus.classList.remove('is-warning');
    showToast('沒有收到課表資料。請確認擴充功能已重新載入，並重新整理 tSchoolKit 和課務日曆分頁。', true);
  }, 120000);
}

function handleScheduleImportResult(result) {
  window.clearTimeout(state.scheduleImportTimer);
  setButtonLoading(elements.readScheduleButton, false, '讀取未來課程');
  elements.scheduleStatus.classList.remove('is-warning');

  if (result.error) {
    elements.scheduleStatus.textContent = '無法讀取';
    showToast(result.error, true);
    updateScheduleActionState();
    return;
  }

  const requestedRange = state.scheduleRequestedRange;
  const expectedRangeLabel = requestedRange
    ? `${requestedRange.startDate} 至 ${requestedRange.endDate}`
    : '';
  if (!Number.isInteger(result.weeksScanned) || result.weeksScanned < 1
    || result.weekLabel !== expectedRangeLabel) {
    elements.scheduleStatus.textContent = '擴充功能需更新';
    showToast('收到的仍是單週版擴充功能回覆。請移除舊版，改載入新版 ZIP 裡的 browser-extension 資料夾，再重新整理課務日曆。', true);
    updateScheduleActionState();
    return;
  }
  if (result.warning) {
    elements.scheduleStatus.textContent = '讀取未完成';
    elements.scheduleCalendarNote.textContent = result.warning;
    showToast(result.warning, true);
    return;
  }

  const entries = (result.entries || []).map(normalizeScheduleEntry).filter(Boolean);
  if (!entries.length) {
    elements.scheduleStatus.textContent = '未找到課程';
    showToast(result.message || '所選日期範圍內沒有讀到課程。請確認 tSchoolKit 課表有資料，或延長截止日期。', true);
    updateScheduleActionState();
    return;
  }

  state.scheduleEntries = entries.sort((first, second) => first.startAt - second.startAt);
  state.scheduleSourceUrl = safeWebUrl(result.pageUrl, 'https://tschoolkit.web.app/');
  elements.scheduleWeekLabel.textContent = result.weekLabel
    ? `${result.weekLabel} · 掃描 ${result.weeksScanned || 1} 週 · ${entries.length} 堂課`
    : `讀取到 ${entries.length} 堂課`;
  renderScheduleEntries();
  elements.schedulePreview.hidden = false;
  elements.scheduleStatus.textContent = `${entries.length} 堂課`;
  elements.scheduleStatus.classList.add('is-connected');
  updateScheduleActionState();
  showToast(result.warning || `讀取完成，共 ${entries.length} 堂課。請核對時間後加入日曆。`, Boolean(result.warning));
}

function normalizeScheduleEntry(rawEntry) {
  const title = String(rawEntry.title || '').trim();
  const date = String(rawEntry.date || '');
  const startTime = String(rawEntry.startTime || '');
  const endTime = String(rawEntry.endTime || '');
  if (!title || !isValidScheduleDate(date)
    || !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)
    || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)) return null;

  const startAt = new Date(`${date}T${startTime}:00+08:00`);
  const endAt = new Date(`${date}T${endTime}:00+08:00`);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt <= startAt) return null;
  const courseName = String(rawEntry.courseName || '').trim();
  const periods = Array.isArray(rawEntry.periods)
    ? rawEntry.periods.map(Number).filter((period) => Number.isInteger(period) && period > 0)
    : [];
  const identity = `${date}|${title}|${periods.join(',') || startTime}`;
  return {
    id: `tschoolkit:${simpleHash(identity)}`,
    title,
    courseName,
    date,
    periods,
    startTime,
    endTime,
    startAt,
    endAt
  };
}

function isValidScheduleDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function renderScheduleEntries() {
  elements.scheduleEntryList.replaceChildren();
  state.scheduleEntries.forEach((entry) => {
    const row = document.createElement('article');
    row.className = 'schedule-entry';
    const main = document.createElement('div');
    main.className = 'schedule-entry-main';
    const title = document.createElement('span');
    title.className = 'schedule-entry-title';
    title.textContent = entry.title;
    const date = document.createElement('span');
    date.className = 'schedule-entry-date';
    date.textContent = formatScheduleDate(entry.date);
    main.append(title, date);
    const time = document.createElement('span');
    time.className = 'schedule-entry-time';
    time.textContent = `${entry.startTime}–${entry.endTime}`;
    row.append(main, time);
    elements.scheduleEntryList.append(row);
  });
}

function formatScheduleDate(dateValue) {
  const date = new Date(`${dateValue}T12:00:00+08:00`);
  return new Intl.DateTimeFormat('zh-TW', {
    month: 'numeric', day: 'numeric', weekday: 'short', timeZone: 'Asia/Taipei'
  }).format(date);
}

function updateScheduleActionState() {
  const connected = hasLiveToken();
  const hasEntries = state.scheduleEntries.length > 0;
  elements.addScheduleButton.disabled = !connected || !hasEntries;
  if (!connected) {
    elements.scheduleCalendarNote.textContent = '先連接 Google，再確認課程與時間後新增。';
  } else if (!hasEntries) {
    elements.scheduleCalendarNote.textContent = '先讀取從今天起的課表。';
  } else if (state.scheduleAddNote) {
    elements.scheduleCalendarNote.textContent = state.scheduleAddNote;
  } else {
    elements.scheduleCalendarNote.textContent = `將 ${state.scheduleEntries.length} 堂課加入所選日曆，使用下方「日曆提醒」設定通知。`;
  }
}

function normalizeOnoTask(rawTask) {
  const title = String(rawTask.title || '').trim();
  if (!title) return null;
  const due = parseOnoDue(rawTask.dueAt || rawTask.due || rawTask.dueText || '');
  const identity = rawTask.id || `${title}|${due.value || ''}|${rawTask.url || ''}`;
  return {
    id: `ono:${simpleHash(identity)}`,
    source: 'OnO',
    sourceKey: 'ono',
    title,
    courseName: String(rawTask.courseName || rawTask.course || '酷課 OnO').trim(),
    description: String(rawTask.description || '').trim(),
    dueAt: due.value,
    dueDateOnly: typeof rawTask.dueDateOnly === 'boolean' ? rawTask.dueDateOnly : due.dateOnly,
    dueUnknown: !due.value,
    completed: Boolean(rawTask.completed),
    expired: Boolean(rawTask.expired),
    url: safeWebUrl(rawTask.url, 'https://ono.tp.edu.tw/'),
    selected: false,
    planAt: '',
    planManual: false
  };
}

function parseOnoDue(value) {
  if (!value) return { value: null, dateOnly: false };
  const text = String(value).trim();
  if (/^20\d{2}-\d{2}-\d{2}T/.test(text)) {
    const timestamp = new Date(text);
    if (!Number.isNaN(timestamp.getTime())) return { value: timestamp.toISOString(), dateOnly: false };
  }

  const now = new Date();
  let year = now.getFullYear();
  let month;
  let day;
  let hour = 23;
  let minute = 59;
  let hasExplicitYear = false;
  let isRelativeDate = false;

  const relative = text.match(/大後天|後天|今天|今日|明天|明日/);
  const weekday = text.match(/(?:本週|本周|下週|下周)\s*([一二三四五六日天])/);
  const full = text.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日)?/);
  const roc = !full && text.match(/(?:民國\s*)?(1\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日)?/);
  const chinese = !full && !roc && text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  const short = !full && !roc && !chinese && text.match(/(?<!\d)(\d{1,2})[./-](\d{1,2})/);

  if (relative) {
    const offset = /大後天/.test(text) ? 3 : /後天/.test(text) ? 2 : /明天|明日/.test(text) ? 1 : 0;
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    year = date.getFullYear();
    month = date.getMonth() + 1;
    day = date.getDate();
    isRelativeDate = true;
  } else if (weekday) {
    const weekdayName = weekday[1] === '天' ? '日' : weekday[1];
    const targetOffset = ['一', '二', '三', '四', '五', '六', '日'].indexOf(weekdayName);
    const currentOffset = (now.getDay() + 6) % 7;
    const daysToAdd = (/下週|下周/.test(text) ? 7 : 0) + targetOffset - currentOffset;
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysToAdd);
    year = date.getFullYear();
    month = date.getMonth() + 1;
    day = date.getDate();
    isRelativeDate = true;
  } else if (full || roc || chinese || short) {
    const match = full || roc || chinese || short;
    const fields = full || roc ? [Number(match[1]), Number(match[2]), Number(match[3])]
      : [year, Number(match[1]), Number(match[2])];
    year = full ? fields[0] : roc ? fields[0] + 1911 : fields[0];
    month = fields[1];
    day = fields[2];
    hasExplicitYear = Boolean(full || roc);
  } else {
    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) {
      return { value: parsed.toISOString(), dateOnly: !/\d{1,2}:\d{2}/.test(text) };
    }
    return { value: null, dateOnly: false };
  }

  const time = text.match(/(上午|下午)?\s*(\d{1,2}):(\d{2})/);
  if (time) {
    hour = Number(time[2]);
    minute = Number(time[3]);
    if (time[1] === '下午' && hour < 12) hour += 12;
    if (time[1] === '上午' && hour === 12) hour = 0;
  }

  if (!hasExplicitYear && !isRelativeDate) {
    const thisYear = new Date(year, month - 1, day, hour, minute);
    const nextYear = new Date(year + 1, month - 1, day, hour, minute);
    const nextYearDaysAway = (nextYear.getTime() - now.getTime()) / 86400000;
    const thisYearDaysAway = (thisYear.getTime() - now.getTime()) / 86400000;
    if (thisYear < now && now.getMonth() >= 10 && month <= 2 && nextYearDaysAway <= 120) year += 1;
    else if (thisYear > now && now.getMonth() <= 1 && month >= 11 && thisYearDaysAway > 300) year -= 1;
  }

  const dueDate = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (dueDate.getFullYear() !== year || dueDate.getMonth() !== month - 1 || dueDate.getDate() !== day) {
    return { value: null, dateOnly: false };
  }
  return { value: dueDate.toISOString(), dateOnly: !time };
}

function replaceSourceTasks(sourceKey, newTasks) {
  const previousTasks = new Map(state.tasks.map((task) => [task.id, task]));
  const selectedBefore = new Set(state.selectedIds);
  const retainedTasks = state.tasks.filter((task) => task.sourceKey !== sourceKey);
  const updatedTasks = newTasks.map((task) => {
    const previous = previousTasks.get(task.id);
    return {
      ...task,
      selected: selectedBefore.has(task.id),
      planAt: previous?.planAt || '',
      planManual: previous?.planManual || false
    };
  });
  state.tasks = retainedTasks.concat(updatedTasks);
  state.selectedIds = new Set(state.tasks.filter((task) => task.selected).map((task) => task.id));
  assignPlanTimes();
  renderTasks();
}

function mergeOnoTasks(newTasks, staleIds = new Set()) {
  const selectedBefore = new Set(state.selectedIds);
  const previousOnoTasks = new Map(
    state.tasks
      .filter((task) => task.sourceKey === 'ono')
      .map((task) => [task.id, task])
  );
  const idsToRemove = new Set(staleIds);
  state.tasks
    .filter((task) => task.sourceKey === 'ono' && isOverdue(task))
    .forEach((task) => idsToRemove.add(task.id));
  const keptOnoTasks = [...previousOnoTasks.values()].filter((task) => !idsToRemove.has(task.id));
  const mergedOnoTasks = new Map(keptOnoTasks.map((task) => [task.id, task]));
  const otherTasks = state.tasks.filter((task) => task.sourceKey !== 'ono');
  const removedCount = previousOnoTasks.size - keptOnoTasks.length;
  let addedCount = 0;

  newTasks.forEach((task) => {
    const previous = previousOnoTasks.get(task.id);
    if (previous) {
      mergedOnoTasks.set(task.id, {
        ...task,
        selected: selectedBefore.has(task.id),
        planAt: previous.planAt,
        planManual: previous.planManual
      });
    } else {
      mergedOnoTasks.set(task.id, task);
      addedCount += 1;
    }
  });

  state.tasks = otherTasks.concat([...mergedOnoTasks.values()]);
  state.selectedIds = new Set(state.tasks.filter((task) => selectedBefore.has(task.id)).map((task) => task.id));
  state.tasks.forEach((task) => { task.selected = state.selectedIds.has(task.id); });
  assignPlanTimes();
  renderTasks();
  return { addedCount, removedCount };
}

function renderTasks() {
  elements.taskList.replaceChildren();
  if (!state.tasks.length) {
    elements.taskList.append(elements.emptyState);
    elements.emptyState.hidden = false;
    elements.selectAllButton.hidden = true;
    elements.clearTasksButton.hidden = true;
    updateSummary();
    updateActionState();
    return;
  }

  elements.emptyState.hidden = true;
  elements.selectAllButton.hidden = false;
  elements.clearTasksButton.hidden = false;
  const sortedTasks = [...state.tasks].sort(compareTasksByDue);
  sortedTasks.forEach((task) => elements.taskList.append(createTaskRow(task)));
  updateSummary();
  updateActionState();
}

function createTaskRow(task) {
  const row = document.createElement('article');
  row.className = 'task-row';
  row.dataset.taskId = task.id;

  const checkbox = document.createElement('input');
  checkbox.className = 'task-select';
  checkbox.type = 'checkbox';
  checkbox.checked = state.selectedIds.has(task.id);
  checkbox.setAttribute('aria-label', `選取${task.title}`);

  const main = document.createElement('div');
  main.className = 'task-main';
  const title = document.createElement('span');
  title.className = 'task-name';
  title.textContent = task.title;
  main.append(title);

  const meta = document.createElement('div');
  meta.className = 'task-meta';
  const source = document.createElement('span');
  source.className = `source-pill${task.sourceKey === 'ono' ? ' ono' : ''}`;
  source.textContent = task.source;
  meta.append(source);
  if (task.courseName) {
    const course = document.createElement('span');
    course.textContent = task.courseName;
    meta.append(course);
  }
  if (task.url) {
    const link = document.createElement('a');
    link.className = 'task-link';
    link.href = task.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = '開啟';
    meta.append(link);
  }
  main.append(meta);

  const due = document.createElement('div');
  due.className = `task-due${isOverdue(task) ? ' overdue' : ''}`;
  const dueLabel = document.createElement('span');
  dueLabel.textContent = task.dueAt ? `期限 ${formatDue(task)}` : '未讀到期限';
  due.append(dueLabel);

  const planWrap = document.createElement('div');
  planWrap.className = 'plan-time-wrap';
  const planLabel = document.createElement('label');
  planLabel.className = 'plan-time-label';
  planLabel.textContent = '讀書時段';
  const planInput = document.createElement('input');
  planInput.className = 'plan-time';
  planInput.type = 'datetime-local';
  planInput.value = task.planAt || '';
  planInput.setAttribute('aria-label', `${task.title}讀書時段`);
  if (task.planAt && !getTaskStudyStart(task)) {
    planInput.classList.add('invalid');
    planInput.title = '讀書時段需保留完整時間並安排在期限前';
  }
  planLabel.htmlFor = `plan-${simpleHash(task.id)}`;
  planInput.id = planLabel.htmlFor;
  planWrap.append(planLabel, planInput);
  due.append(planWrap);

  row.append(checkbox, main, due);
  return row;
}

function handleTaskListChange(event) {
  const row = event.target.closest('.task-row');
  if (!row) return;
  const task = state.tasks.find((item) => item.id === row.dataset.taskId);
  if (!task) return;

  if (event.target.matches('.task-select')) {
    if (event.target.checked) state.selectedIds.add(task.id);
    else state.selectedIds.delete(task.id);
  }
  if (event.target.matches('.plan-time')) {
    task.planAt = event.target.value;
    task.planManual = true;
    assignPlanTimes();
    renderTasks();
    return;
  }
  updateSummary();
  updateActionState();
}

function toggleAllTasks() {
  const allSelected = state.tasks.length > 0 && state.selectedIds.size === state.tasks.length;
  state.selectedIds = allSelected ? new Set() : new Set(state.tasks.map((task) => task.id));
  renderTasks();
}

function clearImportedTasks() {
  state.tasks = [];
  state.selectedIds.clear();
  elements.onoStatus.textContent = '等待匯入';
  elements.onoStatus.classList.remove('is-connected', 'is-warning');
  elements.syncHint.textContent = '連接來源後，課務會出現在這裡。';
  renderTasks();
  showToast('已清除本次工作階段匯入的課務。');
}

function updateSummary() {
  elements.taskCount.textContent = String(state.tasks.length);
  elements.upcomingCount.textContent = String(state.tasks.filter((task) => task.dueAt && !isOverdue(task)).length);
  elements.selectedCount.textContent = String(state.selectedIds.size);
  elements.selectAllButton.textContent = state.selectedIds.size === state.tasks.length && state.tasks.length ? '取消全選' : '全選';
}

function updateActionState() {
  const hasSelected = state.selectedIds.size > 0;
  const selectedTasks = state.tasks.filter((task) => state.selectedIds.has(task.id));
  const hasEligibleEvent = selectedTasks.some((task) =>
    elements.makeStudyEvents.checked && getTaskStudyStart(task)
    || elements.makeDeadlineEvents.checked && task.dueAt && !isOverdue(task));
  elements.createEventsButton.disabled = !hasLiveToken() || !hasSelected || !hasEligibleEvent;
  if (!hasLiveToken()) {
    elements.calendarNote.textContent = '先連接 Google，再確認預覽後建立日曆事件。';
  } else if (!hasSelected) {
    elements.calendarNote.textContent = '選取要安排的課務。沒有期限的項目仍可手動設定讀書時段。';
  } else if (!hasEligibleEvent) {
    elements.calendarNote.textContent = '選取項目沒有可建立的未來時段。請調整讀書時間或核對期限。';
  } else {
    elements.calendarNote.textContent = `已選取 ${state.selectedIds.size} 項。建立前請確認每一列的讀書時間與期限。`;
  }
}

function updateGoogleUi() {
  const connected = hasLiveToken();
  if (!connected && state.accessToken) {
    state.accessToken = null;
    state.expiresAt = 0;
  }
  if (connected) {
    elements.googleStatus.textContent = '已連線';
    elements.googleStatus.classList.add('is-connected');
    elements.googleStatus.classList.remove('is-warning');
    elements.googleConnectButton.textContent = '重新授權';
    elements.refreshClassroomButton.disabled = false;
    elements.signOutButton.hidden = false;
  } else {
    elements.googleStatus.textContent = localStorage.getItem(CLIENT_ID_KEY) ? '尚未連線' : '待設定';
    elements.googleStatus.classList.remove('is-connected', 'is-warning');
    elements.googleConnectButton.textContent = '連接 Google';
    elements.refreshClassroomButton.disabled = true;
    elements.signOutButton.hidden = true;
  }
  updateActionState();
  updateScheduleActionState();
}

function disconnectGoogle() {
  if (state.accessToken && window.google?.accounts?.oauth2) {
    window.google.accounts.oauth2.revoke(state.accessToken, () => {});
  }
  state.accessToken = null;
  state.expiresAt = 0;
  state.tokenClient = null;
  state.calendars = [];
  elements.calendarSelect.replaceChildren(new Option('重新連接 Google 後載入', 'primary'));
  elements.scheduleCalendarSelect.replaceChildren(new Option('重新連接 Google 後載入', 'primary'));
  elements.calendarSelect.disabled = true;
  elements.scheduleCalendarSelect.disabled = true;
  updateGoogleUi();
  showToast('已中斷 Google 授權。');
}

async function addSelectedEventsToCalendar() {
  if (!hasLiveToken()) {
    updateGoogleUi();
    showToast('Google 授權已到期，請重新連接。', true);
    return;
  }
  const selectedTasks = state.tasks.filter((task) => state.selectedIds.has(task.id));
  if (!selectedTasks.length) return;

  setButtonLoading(elements.createEventsButton, true, '建立中');
  const calendarId = elements.calendarSelect.value || 'primary';
  const reminderMinutes = Number(elements.reminderInput.value);
  const studyDuration = Number(elements.sessionLengthInput.value);
  const operations = [];
  let invalidStudyTimeCount = 0;
  selectedTasks.forEach((task) => {
    if (elements.makeStudyEvents.checked) {
      const start = getTaskStudyStart(task);
      if (start) operations.push(createCalendarEvent(calendarId, task, 'study', start, studyDuration, reminderMinutes));
      else invalidStudyTimeCount += 1;
    }
    if (elements.makeDeadlineEvents.checked && task.dueAt && !isOverdue(task)) {
      operations.push(createCalendarEvent(calendarId, task, 'deadline', new Date(task.dueAt), 15, reminderMinutes));
    }
  });
  const results = await Promise.allSettled(operations);
  setButtonLoading(elements.createEventsButton, false, '新增選取項目到 Google 日曆');

  const added = results.filter((result) => result.status === 'fulfilled' && result.value === 'created').length;
  const existing = results.filter((result) => result.status === 'fulfilled' && result.value === 'exists').length;
  const failed = results.filter((result) => result.status === 'rejected');
  if (failed.length) {
    const firstError = failed[0].reason?.message || '未知錯誤';
    elements.calendarNote.textContent = `新增 ${added} 個，已有 ${existing} 個，失敗 ${failed.length} 個。${firstError}`;
    showToast(`部分事件未建立。新增 ${added} 個，失敗 ${failed.length} 個。`, true);
  } else {
    const skippedMessage = invalidStudyTimeCount ? `略過 ${invalidStudyTimeCount} 個未安排或晚於期限的讀書時段。` : '';
    elements.calendarNote.textContent = `完成。新增 ${added} 個，已有 ${existing} 個日曆事件。${skippedMessage}`;
    showToast(`日曆更新完成，新增 ${added} 個，略過重複 ${existing} 個。${skippedMessage}`);
  }
}

async function addScheduleToCalendar() {
  if (!hasLiveToken()) {
    updateGoogleUi();
    showToast('Google 授權已到期，請重新連接。', true);
    return;
  }
  if (!state.scheduleEntries.length) return;

  setButtonLoading(elements.addScheduleButton, true, '新增中');
  const calendarId = elements.scheduleCalendarSelect.value || 'primary';
  const reminderMinutes = Number(elements.reminderInput.value);
  try {
    const results = [];
    for (let index = 0; index < state.scheduleEntries.length; index += 1) {
      try {
        const value = await createScheduleCalendarEventWithRetry(
          calendarId,
          state.scheduleEntries[index],
          reminderMinutes
        );
        results.push({ status: 'fulfilled', value });
      } catch (reason) {
        results.push({ status: 'rejected', reason });
      }
      elements.addScheduleButton.textContent = `新增中 ${index + 1}/${state.scheduleEntries.length}`;
      if (index < state.scheduleEntries.length - 1) await waitForMilliseconds(400);
    }
    const added = results.filter((result) => result.status === 'fulfilled' && result.value === 'created').length;
    const existing = results.filter((result) => result.status === 'fulfilled' && result.value === 'exists').length;
    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length) {
      const firstError = failed[0].reason?.message || '未知錯誤';
      state.scheduleAddNote = `新增 ${added} 堂，已有 ${existing} 堂，失敗 ${failed.length} 堂。${firstError}`;
      elements.scheduleCalendarNote.textContent = state.scheduleAddNote;
      const retryHint = failed.some((result) => isCalendarRateLimitError(result.reason))
        ? '稍後可再按一次，已新增的課程會略過。'
        : '';
      showToast(`課表部分新增失敗。新增 ${added} 堂，失敗 ${failed.length} 堂。${retryHint}`, true);
    } else {
      state.scheduleAddNote = `完成。新增 ${added} 堂，已有 ${existing} 堂日曆事件。`;
      elements.scheduleCalendarNote.textContent = state.scheduleAddNote;
      showToast(`課表已加入日曆，新增 ${added} 堂，略過重複 ${existing} 堂。`);
    }
  } finally {
    setButtonLoading(elements.addScheduleButton, false, '全部加入 Google 日曆');
    updateScheduleActionState();
  }
}

async function createScheduleCalendarEventWithRetry(calendarId, entry, reminderMinutes) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await createScheduleCalendarEvent(calendarId, entry, reminderMinutes);
    } catch (error) {
      if (!isCalendarRetryableError(error) || attempt === 4) throw error;
      const backoff = Math.min(1000 * (2 ** attempt), 16000);
      const serverDelay = Math.min(Number(error.retryAfterMs || 0), 60000);
      const jitter = Math.floor(Math.random() * 250);
      await waitForMilliseconds(Math.max(backoff, serverDelay) + jitter);
    }
  }
  throw new Error('Google Calendar 暫時無法新增事件。');
}

function isCalendarRetryableError(error) {
  if (error.status === 429 || error.status >= 500 && error.status < 600) return true;
  const reason = `${error.reason || ''} ${error.message || ''}`;
  return error.status === 403 && /rate.?limit|user.?rate.?limit/i.test(reason);
}

function isCalendarRateLimitError(error) {
  const reason = `${error.reason || ''} ${error.message || ''}`;
  return error.status === 429 || /rate.?limit|user.?rate.?limit/i.test(reason);
}

function waitForMilliseconds(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

async function createScheduleCalendarEvent(calendarId, entry, reminderMinutes) {
  if (!hasLiveToken()) throw new Error('Google 授權已到期，請重新連接。');
  const event = {
    id: await deterministicEventId(entry.id, 'class'),
    summary: `課程｜${entry.title}`,
    description: [
      '來源：tSchoolKit 課表',
      entry.courseName ? `課程：${entry.courseName}` : '',
      state.scheduleSourceUrl ? `課表連結：${state.scheduleSourceUrl}` : '',
      '',
      '由課務日曆建立。'
    ].filter(Boolean).join('\n'),
    start: { dateTime: entry.startAt.toISOString(), timeZone: 'Asia/Taipei' },
    end: { dateTime: entry.endAt.toISOString(), timeZone: 'Asia/Taipei' },
    reminders: {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: reminderMinutes }]
    },
    extendedProperties: {
      private: { studyFlowScheduleId: entry.id, studyFlowEventType: 'class' }
    }
  };

  try {
    await googleRequest(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?sendUpdates=none`, {
      method: 'POST',
      body: JSON.stringify(event)
    });
    return 'created';
  } catch (error) {
    if (error.status === 409) return 'exists';
    throw error;
  }
}

async function createCalendarEvent(calendarId, task, eventType, start, durationMinutes, reminderMinutes) {
  if (!hasLiveToken()) throw new Error('Google 授權已到期，請重新連接。');
  if (eventType === 'study' && start.getTime() <= Date.now()) throw new Error(`${task.title} 的讀書時段已過，請調整日期。`);

  const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
  const suffix = eventType === 'study' ? '讀書時段' : '截止提醒';
  const event = {
    id: await deterministicEventId(task.id, eventType),
    summary: `${eventType === 'study' ? '準備' : '截止'}｜${task.title}`,
    description: buildEventDescription(task, suffix),
    reminders: {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: reminderMinutes }]
    },
    extendedProperties: {
      private: { studyFlowTaskId: task.id, studyFlowEventType: eventType }
    }
  };

  if (eventType === 'deadline' && task.dueDateOnly) {
    const dueDate = new Date(task.dueAt);
    event.start = { date: localDateKey(dueDate) };
    event.end = { date: localDateKey(addCalendarDays(dueDate, 1)) };
  } else {
    event.start = { dateTime: start.toISOString(), timeZone: 'Asia/Taipei' };
    event.end = { dateTime: end.toISOString(), timeZone: 'Asia/Taipei' };
  }

  try {
    await googleRequest(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?sendUpdates=none`, {
      method: 'POST',
      body: JSON.stringify(event)
    });
    return 'created';
  } catch (error) {
    if (error.status === 409) return 'exists';
    throw error;
  }
}

function buildEventDescription(task, eventType) {
  const lines = [
    `來源：${task.source}`,
    `課程：${task.courseName || '未提供'}`,
    `項目：${eventType}`
  ];
  if (task.description) lines.push('', task.description);
  if (task.url) lines.push('', `課務連結：${task.url}`);
  lines.push('', '由課務日曆建立。');
  return lines.join('\n');
}

async function deterministicEventId(taskId, eventType) {
  const bytes = new TextEncoder().encode(`${taskId}:${eventType}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
  return `sf${hex.slice(0, 40)}`;
}

function getTaskStudyStart(task) {
  if (!task.planAt) return null;
  const date = new Date(task.planAt);
  if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) return null;
  const sessionEnd = new Date(date.getTime() + Number(elements.sessionLengthInput.value) * 60 * 1000);
  if (task.dueAt && sessionEnd.getTime() > new Date(task.dueAt).getTime()) return null;
  return date;
}

function assignPlanTimes() {
  const occupied = [];
  const automaticTasks = state.tasks.filter((task) => !task.planManual).sort(compareTasksByDue);

  state.tasks.filter((task) => task.planManual && task.planAt).forEach((task) => {
    const start = new Date(task.planAt);
    if (!Number.isNaN(start.getTime()) && start.getTime() > Date.now()
      && (!task.dueAt || start.getTime() < new Date(task.dueAt).getTime())) {
      addOccupiedSlot(occupied, start, task);
    }
  });

  automaticTasks.forEach((task) => {
    const start = findAvailablePlanTime(task, occupied);
    task.planAt = start ? localDateTimeInputValue(start) : '';
    if (start) addOccupiedSlot(occupied, start, task);
  });
}

function findAvailablePlanTime(task, occupied) {
  const [hours, minutes] = (elements.studyTimeInput.value || '19:30').split(':').map(Number);
  const now = new Date();
  const preferredHour = hours || 19;
  const preferredMinute = minutes || 0;
  const latestAllowed = task.dueAt ? new Date(task.dueAt) : null;
  const daysBefore = Number(elements.daysAheadInput.value || 2);
  const firstCandidate = latestAllowed ? new Date(latestAllowed) : new Date(now);
  firstCandidate.setDate(firstCandidate.getDate() - (latestAllowed ? daysBefore : -2));
  if (latestAllowed && firstCandidate < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
    firstCandidate.setTime(now.getTime());
  }

  for (let offset = 0; offset <= 30; offset += 1) {
    const candidate = new Date(firstCandidate);
    candidate.setDate(candidate.getDate() + (latestAllowed ? -offset : offset));
    candidate.setHours(preferredHour, preferredMinute, 0, 0);
    if (sameCalendarDay(candidate, now) && candidate.getTime() <= now.getTime()) {
      candidate.setTime(now.getTime() + 15 * 60 * 1000);
      candidate.setSeconds(0, 0);
      const minuteRemainder = candidate.getMinutes() % 15;
      if (minuteRemainder) candidate.setMinutes(candidate.getMinutes() + 15 - minuteRemainder);
    }

    let slot = candidate;
    while (slot.getHours() < 22) {
      const end = new Date(slot.getTime() + Number(elements.sessionLengthInput.value) * 60 * 1000);
      const cutoff = new Date(slot);
      cutoff.setHours(22, 0, 0, 0);
      if (end > cutoff || !sameCalendarDay(end, slot)) break;
      if (slot.getTime() <= now.getTime() || latestAllowed && slot.getTime() >= latestAllowed.getTime()) break;
      if (latestAllowed && end.getTime() > latestAllowed.getTime()) break;
      const conflict = occupied.find((item) => slot < item.end && end > item.start);
      if (!conflict) return slot;
      slot = new Date(conflict.end.getTime() + 15 * 60 * 1000);
    }
  }

  return null;
}

function addOccupiedSlot(occupied, start, task) {
  occupied.push({
    taskId: task.id,
    start,
    end: new Date(start.getTime() + Number(elements.sessionLengthInput.value) * 60 * 1000)
  });
  occupied.sort((first, second) => first.start - second.start);
}

function sameCalendarDay(first, second) {
  return first.getFullYear() === second.getFullYear()
    && first.getMonth() === second.getMonth()
    && first.getDate() === second.getDate();
}

function getWeekRangeLabel(date) {
  const monday = new Date(date);
  const day = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - day);
  const sunday = new Date(monday);
  sunday.setDate(sunday.getDate() + 6);
  return `${formatShortDate(monday)} – ${formatShortDate(sunday)}`;
}

function compareTasksByDue(first, second) {
  if (!first.dueAt && !second.dueAt) return first.title.localeCompare(second.title, 'zh-Hant');
  if (!first.dueAt) return 1;
  if (!second.dueAt) return -1;
  return new Date(first.dueAt) - new Date(second.dueAt);
}

function formatDue(task) {
  const date = new Date(task.dueAt);
  return new Intl.DateTimeFormat('zh-TW', task.dueDateOnly
    ? { month: 'numeric', day: 'numeric', weekday: 'short' }
    : { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

function formatShortDate(date) {
  return new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric' }).format(date);
}

function isOverdue(task) {
  if (!task.dueAt) return false;
  const dueDate = new Date(task.dueAt);
  if (task.dueDateOnly) return localDateKey(dueDate) < localDateKey(new Date());
  return dueDate.getTime() < Date.now();
}

function localDateTimeInputValue(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addMonths(date, amount) {
  const result = new Date(date);
  const originalDay = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + amount);
  const finalDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(originalDay, finalDay));
  return result;
}

function addCalendarDays(date, amount) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function simpleHash(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function safeWebUrl(value, fallback) {
  try {
    const parsed = new URL(value || fallback, fallback);
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : fallback;
  } catch {
    return fallback;
  }
}

function hasLiveToken() {
  return Boolean(state.accessToken && state.expiresAt > Date.now() + 5000);
}

async function googleRequest(url, options = {}) {
  if (!hasLiveToken()) throw new Error('Google 授權已到期，請重新連接。');
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${state.accessToken}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    }
  });
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    let reason = '';
    try {
      const body = await response.json();
      message = body.error?.message || message;
      reason = body.error?.errors?.[0]?.reason || body.error?.status || '';
    } catch {
      // Keep the status text when the response has no JSON body.
    }
    const error = new Error(`Google API 錯誤：${message}`);
    error.status = response.status;
    error.reason = reason;
    const retryAfter = response.headers.get('Retry-After');
    if (retryAfter && /^\d+(?:\.\d+)?$/.test(retryAfter)) {
      error.retryAfterMs = Number(retryAfter) * 1000;
    }
    throw error;
  }
  if (response.status === 204) return {};
  return response.json();
}

function readPreferences() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); }
  catch { return {}; }
}

function setButtonLoading(button, loading, label) {
  button.disabled = loading || button.id === 'createEventsButton' && (!hasLiveToken() || state.selectedIds.size === 0);
  button.textContent = loading ? `${label}…` : label;
  if (button.id === 'createEventsButton' && !loading) updateActionState();
}

function showToast(message, isError = false) {
  window.clearTimeout(state.toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.toggle('error', isError);
  elements.toast.classList.add('show');
  state.toastTimer = window.setTimeout(() => elements.toast.classList.remove('show'), 5200);
}
