chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request?.type !== 'SCRAPE_VISIBLE_ONO_TASKS') return false;
  sendResponse({ tasks: collectVisibleTasks() });
  return false;
});

function collectVisibleTasks() {
  const selectors = [
    'tr', '[role="row"]', 'article', 'li',
    '[class*="assignment" i]', '[class*="activity" i]', '[class*="assessment" i]',
    '[class*="task" i]', '[class*="coursework" i]', '[class*="item" i]'
  ];
  const tasks = [...document.querySelectorAll(selectors.join(','))]
    .filter(isVisible)
    .map((element) => ({ element, text: normalizeText(element.innerText || element.textContent || '') }))
    .filter(({ text }) => text.length >= 8 && text.length <= 650
      && (containsDeadline(text) || containsTaskStatus(text)))
    .sort((first, second) => first.text.length - second.text.length)
    .map(({ element, text }) => taskFromElement(element, text))
    .filter(Boolean);
  const unique = new Map();
  [...tasks, ...fallbackVisibleLines()].forEach((task) => {
    const key = `${normalizeIdentity(task.title)}|${task.dueAt || task.dueText || ''}`;
    const previous = unique.get(key);
    unique.set(key, previous ? {
      ...previous,
      completed: previous.completed || task.completed,
      expired: previous.expired || task.expired,
      dueAt: previous.dueAt || task.dueAt,
      dueDateOnly: previous.dueAt ? previous.dueDateOnly : task.dueDateOnly,
      dueText: previous.dueText || task.dueText
    } : task);
  });
  return [...unique.values()];
}

function taskFromElement(element, text) {
  const due = extractDeadline(text);
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const completed = lines.some(isCompletedStatus);
  const expired = lines.some(isExpiredStatus);
  const pending = lines.some(isPendingStatus);
  if (!due && !completed && !expired && !pending) return null;
  const title = lines.find((line) => !containsDeadline(line)
    && !isInterfaceLabel(line)
    && !isTaskStatusLine(line));
  if (!title) return null;
  const anchor = element.querySelector('a[href]');
  const cleanLines = lines.filter((line) => !containsDeadline(line) && !isTaskStatusLine(line));
  return {
    id: anchor?.href || `${title}|${due?.value || text}`,
    title: cleanTitle(title),
    courseName: courseNameFor(element),
    description: cleanLines.slice(1).join(' · ').slice(0, 500),
    dueAt: due?.value || null,
    dueDateOnly: Boolean(due && !/\d{1,2}:\d{2}/.test(due.raw)),
    completed,
    expired,
    dueText: due?.raw || '',
    url: anchor?.href || window.location.href,
    sourcePage: window.location.href
  };
}

function fallbackVisibleLines() {
  const lines = normalizeText(document.body?.innerText || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const tasks = [];
  let previousDeadlineIndex = -1;

  for (let index = 0; index < lines.length; index += 1) {
    if (!containsDeadline(lines[index])) continue;
    const contextStart = Math.max(0, index - 2);
    const contextEnd = Math.min(lines.length, index + 2);
    const due = extractDeadline(lines.slice(contextStart, contextEnd).join('\n'));
    let title = '';
    for (let titleIndex = index - 1; titleIndex > previousDeadlineIndex; titleIndex -= 1) {
      const candidate = cleanTitle(lines[titleIndex]);
      if (!candidate || containsDeadline(candidate) || isInterfaceLabel(candidate)
        || isTaskStatusLine(candidate) || isDateMetadataLine(candidate)) continue;
      title = candidate;
      break;
    }
    if (!title || !due) {
      previousDeadlineIndex = index;
      continue;
    }
    const statusLines = [lines[index - 1] || '', lines[index] || '', lines[index + 1] || ''];
    tasks.push({
      id: `${title}|${due.value || lines[index]}`,
      title,
      courseName: document.title || '酷課 OnO',
      description: lines.slice(Math.max(contextStart, index - 1), contextEnd).join(' · ').slice(0, 300),
      dueAt: due.value,
      dueDateOnly: !/\d{1,2}:\d{2}/.test(due.raw),
      completed: statusLines.some(isCompletedStatus),
      expired: statusLines.some(isExpiredStatus),
      dueText: due.raw,
      url: window.location.href,
      sourcePage: window.location.href
    });
    previousDeadlineIndex = index;
  }
  return tasks;
}

function extractDeadline(text) {
  const lines = normalizeText(text).split('\n').map((line) => line.trim()).filter(Boolean);
  const dueLabel = /繳交期限|截止日期|截止時間|繳交日期|繳交時間|到期日期|到期時間|期限|截止|deadline|due\s*(?:date|time)?/i;

  for (let index = 0; index < lines.length; index += 1) {
    if (!dueLabel.test(lines[index])) continue;
    for (let offset = 0; offset <= 2 && index + offset < lines.length; offset += 1) {
      const candidateLine = lines[index + offset];
      if (isDateMetadataLine(candidateLine)) continue;
      const raw = findDeadlineDate(candidateLine);
      if (raw) return { raw, value: parseLocalDate(raw) };
    }
  }

  const fallbackLines = lines.filter((line) => findDeadlineDate(line) && !isDateMetadataLine(line));
  if (!fallbackLines.length) return null;
  const fallbackLine = [...fallbackLines].reverse().find((line) => /\d{1,2}:\d{2}/.test(line))
    || fallbackLines[fallbackLines.length - 1];
  const raw = findDeadlineDate(fallbackLine);
  return { raw, value: parseLocalDate(raw) };
}

function findDeadlineDate(text) {
  const patterns = [
    /20\d{2}\s*[./年-]\s*\d{1,2}\s*[./月-]\s*\d{1,2}\s*日?(?:[T\s]+(?:上午|下午)?\s*\d{1,2}:\d{2}(?::\d{2})?)?/,
    /(?<!\d)(?:民國\s*)?1\d{2}\s*[./年-]\s*\d{1,2}\s*[./月-]\s*\d{1,2}\s*日?(?:[T\s]+(?:上午|下午)?\s*\d{1,2}:\d{2}(?::\d{2})?)?/,
    /\d{1,2}\s*月\s*\d{1,2}\s*日(?:\s*(?:上午|下午)?\s*\d{1,2}:\d{2})?/,
    /(?<!\d)\d{1,2}[./-]\d{1,2}(?:\s*(?:上午|下午)?\s*\d{1,2}:\d{2})?/,
    /(?:大後天|後天|今天|今日|明天|明日)(?:\s*(?:上午|下午)?\s*\d{1,2}:\d{2})?/,
    /(?:本週|本周|下週|下周)\s*[一二三四五六日天](?:\s*(?:上午|下午)?\s*\d{1,2}:\d{2})?/
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[0];
  }
  return '';
}

function parseLocalDate(rawValue) {
  const text = rawValue.trim();
  const now = new Date();
  let year = now.getFullYear();
  let month;
  let day;
  let hour = 23;
  let minute = 59;

  if (/今天|今日|明天|明日|後天|大後天/.test(text)) {
    const offset = /大後天/.test(text) ? 3 : /後天/.test(text) ? 2 : /明天|明日/.test(text) ? 1 : 0;
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    year = date.getFullYear();
    month = date.getMonth() + 1;
    day = date.getDate();
  } else if (/本週|本周|下週|下周/.test(text)) {
    const weekday = text.match(/[一二三四五六日天]/)?.[0];
    if (!weekday) return null;
    const weekdayOffset = ['一', '二', '三', '四', '五', '六', '日'].indexOf(weekday === '天' ? '日' : weekday);
    const todayOffset = (now.getDay() + 6) % 7;
    const weekOffset = /下週|下周/.test(text) ? 7 : 0;
    const dayOffset = weekOffset + weekdayOffset - todayOffset;
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
    year = date.getFullYear();
    month = date.getMonth() + 1;
    day = date.getDate();
  } else {
    const full = text.match(/(20\d{2})\s*[./年-]\s*(\d{1,2})\s*[./月-]\s*(\d{1,2})/);
    const roc = !full && text.match(/(?:民國\s*)?(1\d{2})\s*[./年-]\s*(\d{1,2})\s*[./月-]\s*(\d{1,2})/);
    const chinese = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    const short = !full && !roc && !chinese ? text.match(/(?<!\d)(\d{1,2})[./-](\d{1,2})/) : null;
    if (full) {
      year = Number(full[1]);
      month = Number(full[2]);
      day = Number(full[3]);
    } else if (roc) {
      year = Number(roc[1]) + 1911;
      month = Number(roc[2]);
      day = Number(roc[3]);
    } else if (chinese) {
      month = Number(chinese[1]);
      day = Number(chinese[2]);
    } else if (short) {
      month = Number(short[1]);
      day = Number(short[2]);
    } else {
      return null;
    }
  }

  const time = text.match(/(上午|下午)?\s*(\d{1,2}):(\d{2})/);
  if (time) {
    hour = Number(time[2]);
    minute = Number(time[3]);
    if (time[1] === '下午' && hour < 12) hour += 12;
    if (time[1] === '上午' && hour === 12) hour = 0;
  }

  const hasExplicitYear = /20\d{2}|(?:民國\s*)?1\d{2}\s*[./年-]/.test(text);
  const isRelativeDate = /今天|今日|明天|明日|後天|大後天|本週|本周|下週|下周/.test(text);
  if (!hasExplicitYear && !isRelativeDate) {
    const currentYearDate = new Date(year, month - 1, day, hour, minute);
    const nextYearDate = new Date(year + 1, month - 1, day, hour, minute);
    const daysUntilNextYearDate = (nextYearDate.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
    const daysUntilCurrentYearDate = (currentYearDate.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);

    if (currentYearDate < now && now.getMonth() >= 10 && month <= 2 && daysUntilNextYearDate <= 120) {
      year += 1;
    } else if (currentYearDate > now && now.getMonth() <= 1 && month >= 11 && daysUntilCurrentYearDate > 300) {
      year -= 1;
    }
  }
  const due = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (due.getFullYear() !== year || due.getMonth() !== month - 1 || due.getDate() !== day) return null;
  return Number.isNaN(due.getTime()) ? null : due.toISOString();
}

function containsDeadline(text) {
  return Boolean(findDeadlineDate(text));
}

function courseNameFor(element) {
  const courseElement = element.closest('[class*="course" i]');
  const heading = courseElement?.querySelector('h1,h2,h3,h4,[class*="title" i]');
  return normalizeText(heading?.innerText || '') || '酷課 OnO';
}

function cleanTitle(value) {
  return normalizeText(value)
    .replace(/^(作業|測驗|考試|活動|截止日期|截止時間|繳交期限|繳交日期|繳交時間|提交期限|到期日期|到期時間|期限)\s*[:：]?\s*/i, '')
    .slice(0, 180);
}

function isInterfaceLabel(value) {
  return /^(更多|查看|進入課程|繳交|提交|開始作答|未開始|進行中|已結束|已繳|已繳交|已提交|已完成|已評分|已批改|返回|作業|測驗|考試|課程列表|截止日期|截止時間|繳交期限|繳交日期|繳交時間|提交期限|到期日期|到期時間)$/i.test(value);
}

function isCompletedStatus(value) {
  const text = normalizeStatusLine(value);
  return /^(?:(?:作業|繳交|提交)?狀態[:：]?)?(?:作業)?(?:已繳交|已缴交|已繳|已提交|已完成|完成|已結束|已结束|已送出|已評分|已评分|已批改|已作答|已測驗|已测验)/i.test(text);
}

function isExpiredStatus(value) {
  const text = normalizeStatusLine(value);
  return /^(?:(?:作業|期限|繳交|提交)?狀態[:：]?)?(?:已逾期|逾期|已過期|已过期|過期|过期|已截止)/i.test(text);
}

function isPendingStatus(value) {
  const text = normalizeStatusLine(value);
  return /^(?:(?:作業|繳交|提交)?狀態[:：]?)?(?:未繳交|未缴交|尚未繳交|尚未缴交|待繳交|需繳交|需缴交|待繳(?!費)|尚未繳(?!交)|未交|待交|未提交|尚未提交|待提交|需提交|未完成|尚未完成|待完成|未作答|尚未作答|待作答|未開始|未开始|尚未開始|進行中|待處理)/i.test(text);
}

function isTaskStatusLine(value) {
  return isCompletedStatus(value) || isExpiredStatus(value) || isPendingStatus(value);
}

function containsTaskStatus(text) {
  return normalizeText(text).split('\n').some(isTaskStatusLine);
}

function normalizeStatusLine(value) {
  return normalizeText(value)
    .replace(/^[✓✔☑✅🟢🟡⚪●•\s]+/u, '')
    .replace(/\s+/g, '')
    .slice(0, 80);
}

function isDateMetadataLine(value) {
  return /(?:發布|發佈|公告|公布|建立|指派|開始|開放|上架|更新|編輯|修改)(?:日期|時間)?/.test(value);
}

function normalizeIdentity(value) {
  return String(value).normalize('NFKC').toLowerCase().replace(/\s+/g, '').trim();
}

function normalizeText(value) {
  return String(value).replace(/\u00a0/g, ' ').replace(/[\t\r]+/g, ' ').replace(/\n\s+/g, '\n').replace(/\n{2,}/g, '\n').trim();
}

function isVisible(element) {
  const style = window.getComputedStyle(element);
  const bounds = element.getBoundingClientRect();
  return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0 && bounds.width > 0 && bounds.height > 0;
}
