chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request?.type === 'SCRAPE_TSCHOOLKIT_SCHEDULE') {
    sendResponse(collectVisibleSchedule());
    return false;
  }
  if (request?.type === 'SCRAPE_TSCHOOLKIT_FUTURE_SCHEDULE') {
    collectFutureSchedule(request.startDate, request.endDate)
      .then(sendResponse)
      .catch((error) => sendResponse({ error: `讀取未來課表失敗：${error.message}` }));
    return true;
  }
  return false;
});

function collectVisibleSchedule(options = {}) {
  const pageText = normalizeText(document.body?.innerText || '');
  const weekStart = inferWeekStart(pageText);
  if (!weekStart) {
    return { error: '找不到目前週次的日期。請切換到 tSchoolKit 的週課表畫面後再試。' };
  }

  const dayColumns = collectDayColumns(weekStart);
  if (!dayColumns.length) {
    return { error: '找不到週課表的星期欄位。請確認目前開啟的是 tSchoolKit 課程日誌的週課表。' };
  }

  const periodRows = collectPeriodRows(dayColumns);
  if (!periodRows.length) {
    return { error: '找不到課表上的節次起始時間。請確認週課表已完整載入。' };
  }

  const periodDuration = inferPeriodDuration(periodRows);
  const entries = collectCourseCards(dayColumns, periodRows)
    .map((card) => scheduleEntryFromCard(card, dayColumns, periodRows, weekStart, periodDuration))
    .filter(Boolean);
  const uniqueEntries = new Map();
  entries.forEach((entry) => uniqueEntries.set(
    `${entry.date}|${entry.startTime}|${entry.endTime}|${entry.title}`,
    entry
  ));

  if (!uniqueEntries.size && !options.allowEmpty) {
    return {
      error: '課表已開啟，但沒有辨識到同時包含課程名稱與節次的課程格。請確認週課表已完整載入。'
    };
  }

  const weekEnd = addDaysToDate(weekStart, 4);
  return {
    entries: [...uniqueEntries.values()].sort((first, second) =>
      `${first.date}T${first.startTime}`.localeCompare(`${second.date}T${second.startTime}`)),
    weekStart,
    weekLabel: `${weekStart} 至 ${weekEnd}`,
    pageUrl: window.location.href
  };
}

async function collectFutureSchedule(startDate, endDate) {
  if (!isValidDateString(startDate) || !isValidDateString(endDate) || endDate < startDate) {
    return { error: '截止日期無效，請回到課務日曆重新選擇日期。' };
  }

  const originalWeek = inferWeekStart(normalizeText(document.body?.innerText || ''));
  if (!originalWeek) return { error: '找不到 tSchoolKit 目前週次，請確認週課表已載入。' };

  const firstWeek = mondayOfDate(startDate);
  const entries = [];
  let currentWeek = originalWeek;
  let weeksScanned = 0;
  let warning = '';

  try {
    if (currentWeek !== firstWeek) {
      if (!await navigateToWeek(firstWeek)) {
        return { error: '無法切換到今天所在的週次。請確認 tSchoolKit 日期欄和週次按鈕可正常操作。' };
      }
      currentWeek = firstWeek;
    }

    while (currentWeek <= endDate && weeksScanned < 53) {
      const week = collectVisibleSchedule({ allowEmpty: true });
      if (week.error) return { error: week.error };
      if (week.weekStart !== currentWeek) {
        return { error: 'tSchoolKit 週次切換後資料尚未更新。請再試一次。' };
      }

      entries.push(...week.entries.filter((entry) => entry.date >= startDate && entry.date <= endDate));
      weeksScanned += 1;
      if (addDaysToDate(currentWeek, 6) >= endDate) break;

      const nextWeek = addDaysToDate(currentWeek, 7);
      if (!await navigateToWeek(nextWeek)) {
        warning = `只讀取到 ${weeksScanned} 週。tSchoolKit 沒有切換到下一週，請核對已讀取範圍。`;
        break;
      }
      currentWeek = nextWeek;
    }

    if (weeksScanned >= 53 && addDaysToDate(currentWeek, 6) < endDate) {
      warning = `已達一年掃描上限，只讀取到 ${weeksScanned} 週。請縮短截止日期。`;
    }
  } finally {
    await navigateToWeek(originalWeek);
  }

  const uniqueEntries = new Map();
  entries.forEach((entry) => uniqueEntries.set(
    `${entry.date}|${entry.title}|${entry.periods.join(',')}`,
    entry
  ));
  return {
    entries: [...uniqueEntries.values()].sort((first, second) =>
      `${first.date}T${first.startTime}`.localeCompare(`${second.date}T${second.startTime}`)),
    weekLabel: `${startDate} 至 ${endDate}`,
    weeksScanned,
    warning,
    pageUrl: window.location.href
  };
}

async function navigateToWeek(targetWeek) {
  let currentWeek = inferWeekStart(normalizeText(document.body?.innerText || ''));
  if (!currentWeek) return false;
  if (currentWeek === targetWeek) return true;

  const dateInput = findWeekDateInput();
  if (dateInput) {
    setWeekDateInput(dateInput, targetWeek);
    if (await waitForWeekStart(targetWeek)) return true;
    currentWeek = inferWeekStart(normalizeText(document.body?.innerText || ''));
    if (!currentWeek) return false;
  }

  for (let attempt = 0; attempt < 53 && currentWeek !== targetWeek; attempt += 1) {
    const direction = currentWeek < targetWeek ? 'next' : 'previous';
    const button = findWeekNavigationButton(direction);
    if (!button) return false;
    button.click();
    const nextWeek = addDaysToDate(currentWeek, direction === 'next' ? 7 : -7);
    if (!await waitForWeekStart(nextWeek)) return false;
    currentWeek = nextWeek;
  }
  return currentWeek === targetWeek;
}

function findWeekDateInput() {
  return [...document.querySelectorAll('input')]
    .filter(isVisible)
    .find((input) => input.type === 'date'
      || /20\d{2}[./-]\d{1,2}[./-]\d{1,2}/.test(input.value || '')) || null;
}

function setWeekDateInput(input, weekStart) {
  const value = input.type === 'date' ? weekStart : weekStart.replace(/-/g, '/');
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set;
  if (setter) setter.call(input, value);
  else input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function findWeekNavigationButton(direction) {
  const dateInput = findWeekDateInput();
  const inputBounds = dateInput?.getBoundingClientRect();
  const expectedText = direction === 'next' ? /next|下一|下週|後一週/i : /previous|prev|上一|前一週/i;
  const buttons = [...document.querySelectorAll('button,[role="button"]')]
    .filter((button) => isVisible(button) && !button.disabled)
    .map((button) => ({
      button,
      bounds: button.getBoundingClientRect(),
      label: `${button.getAttribute('aria-label') || ''} ${button.getAttribute('title') || ''} ${button.innerText || ''}`
    }));
  const labelled = buttons.find((item) => expectedText.test(item.label));
  if (labelled) return labelled.button;
  if (!inputBounds) return null;

  const nearby = buttons.filter(({ bounds }) => {
    const centerY = bounds.top + bounds.height / 2;
    const inputCenterY = inputBounds.top + inputBounds.height / 2;
    const gap = direction === 'next' ? bounds.left - inputBounds.right : inputBounds.left - bounds.right;
    return Math.abs(centerY - inputCenterY) <= 28 && gap >= -4 && gap <= 55;
  }).sort((first, second) => {
    const firstGap = direction === 'next'
      ? first.bounds.left - inputBounds.right
      : inputBounds.left - first.bounds.right;
    const secondGap = direction === 'next'
      ? second.bounds.left - inputBounds.right
      : inputBounds.left - second.bounds.right;
    return firstGap - secondGap;
  });
  return nearby[0]?.button || null;
}

async function waitForWeekStart(expectedWeek) {
  const deadline = Date.now() + 7000;
  let previousText = '';
  let stableChecks = 0;
  while (Date.now() < deadline) {
    const pageText = normalizeText(document.body?.innerText || '');
    if (inferWeekStart(pageText) === expectedWeek) {
      stableChecks = pageText === previousText ? stableChecks + 1 : 0;
      if (stableChecks >= 2) return true;
    } else {
      stableChecks = 0;
    }
    previousText = pageText;
    await wait(200);
  }
  return false;
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function isValidDateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function inferWeekStart(pageText) {
  const dateRange = pageText.match(/(20\d{2}[./-]\d{1,2}[./-]\d{1,2})\s*(?:至|~|～|—|–)\s*(?:20\d{2}[./-])?\d{1,2}[./-]\d{1,2}/);
  const explicitDate = dateRange?.[1]
    || pageText.match(/20\d{2}[./-]\d{1,2}[./-]\d{1,2}/)?.[0];
  if (explicitDate) return mondayOfDate(parseFullDate(explicitDate));

  const shortDate = pageText.match(/(?:^|\s)(\d{1,2})\s*[./月]\s*(\d{1,2})\s*日?/);
  if (!shortDate) return '';
  const currentYear = new Date().getFullYear();
  return mondayOfDate(`${currentYear}-${padNumber(shortDate[1])}-${padNumber(shortDate[2])}`);
}

function parseFullDate(value) {
  const match = String(value).match(/(20\d{2})[./-](\d{1,2})[./-](\d{1,2})/);
  return match ? `${match[1]}-${padNumber(match[2])}-${padNumber(match[3])}` : '';
}

function mondayOfDate(dateValue) {
  if (!dateValue) return '';
  const [year, month, day] = dateValue.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const daysFromMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - daysFromMonday);
  return `${date.getUTCFullYear()}-${padNumber(date.getUTCMonth() + 1)}-${padNumber(date.getUTCDate())}`;
}

function collectDayColumns(weekStart) {
  const weekdayNames = ['一', '二', '三', '四', '五', '六', '日'];
  const labels = [...document.querySelectorAll('th,td,[role="columnheader"],div,span')]
    .filter(isVisible)
    .map((element) => ({
      element,
      text: normalizeText(element.innerText || element.textContent || ''),
      bounds: element.getBoundingClientRect()
    }))
    .filter(({ text, bounds }) => text.length <= 40 && bounds.width > 20 && bounds.top >= 0)
    .flatMap((item) => {
      const matches = [...item.text.matchAll(/週([一二三四五六日])/g)];
      return matches.length === 1 ? [{ ...item, weekday: matches[0][1] }] : [];
    });

  return weekdayNames.flatMap((weekday, index) => {
    const candidates = labels
      .filter((item) => item.weekday === weekday)
      .sort((first, second) => first.bounds.top - second.bounds.top
        || first.text.length - second.text.length
        || first.bounds.width * first.bounds.height - second.bounds.width * second.bounds.height);
    const header = candidates[0];
    if (!header) return [];
    return [{
      weekday,
      dayOffset: index,
      x: header.bounds.left + header.bounds.width / 2,
      bottom: header.bounds.bottom,
      date: addDaysToDate(weekStart, index)
    }];
  });
}

function collectPeriodRows(dayColumns) {
  const firstDayX = Math.min(...dayColumns.map((day) => day.x));
  const headerBottom = Math.max(...dayColumns.map((day) => day.bottom));
  const candidates = [...document.querySelectorAll('th,td,[role="rowheader"],div,span')]
    .filter(isVisible)
    .map((element) => ({
      element,
      text: normalizeText(element.innerText || element.textContent || ''),
      bounds: element.getBoundingClientRect()
    }))
    .filter(({ text, bounds }) => text.length <= 70
      && bounds.left + bounds.width / 2 < firstDayX
      && bounds.bottom > headerBottom
      && /第\s*\d{1,2}\s*節/.test(text)
      && /(?:[01]?\d|2[0-3]):[0-5]\d/.test(text))
    .map((item) => {
      const period = Number(item.text.match(/第\s*(\d{1,2})\s*節/)[1]);
      const time = item.text.match(/((?:[01]?\d|2[0-3])):([0-5]\d)/);
      return { ...item, period, time: `${padNumber(time[1])}:${time[2]}`, y: item.bounds.top + item.bounds.height / 2 };
    })
    .sort((first, second) => first.text.length - second.text.length
      || first.bounds.width * first.bounds.height - second.bounds.width * second.bounds.height);

  const rows = [];
  candidates.forEach((candidate) => {
    if (!rows.some((row) => row.period === candidate.period && Math.abs(row.y - candidate.y) < 8)) {
      rows.push(candidate);
    }
  });
  return rows.sort((first, second) => first.period - second.period || first.y - second.y);
}

function collectCourseCards(dayColumns, periodRows) {
  const firstDayX = Math.min(...dayColumns.map((day) => day.x));
  const headerBottom = Math.max(...dayColumns.map((day) => day.bottom));
  const candidates = [...document.querySelectorAll('td,[role="gridcell"],article,li,div,span')]
    .filter(isVisible)
    .map((element) => ({
      element,
      text: normalizeText(element.innerText || element.textContent || ''),
      bounds: element.getBoundingClientRect()
    }))
    .filter(({ text, bounds }) => text.length >= 5 && text.length <= 350
      && bounds.width >= 70 && bounds.height >= 24
      && bounds.left + bounds.width / 2 >= firstDayX
      && bounds.top >= headerBottom - 1
      && extractPeriodNumbers(text).length > 0)
    .map((card) => ({ ...card, segments: extractCourseSegments(card.text) }))
    .filter((card) => card.segments.length);

  candidates.sort((first, second) => first.bounds.width * first.bounds.height - second.bounds.width * second.bounds.height
    || first.text.length - second.text.length);
  const cards = [];
  candidates.forEach((candidate) => {
    candidate.segments.forEach((segment) => {
      const alreadyRepresented = cards.some((card) => card.title === segment.title
        && samePeriods(card.periods, segment.periods)
        && (candidate.element.contains(card.element) || card.element.contains(candidate.element)));
      if (!alreadyRepresented) {
        cards.push({
          element: candidate.element,
          bounds: candidate.bounds,
          title: segment.title,
          periods: segment.periods,
          text: candidate.text
        });
      }
    });
  });
  return cards;
}

function scheduleEntryFromCard(card, dayColumns, periodRows, weekStart, periodDuration) {
  const cardCenter = card.bounds.left + card.bounds.width / 2;
  const day = [...dayColumns].sort((first, second) =>
    Math.abs(first.x - cardCenter) - Math.abs(second.x - cardCenter))[0];
  const periods = card.periods;
  const visiblePeriods = periodRows
    .filter((row) => row.y >= card.bounds.top - 3 && row.y <= card.bounds.bottom + 3)
    .map((row) => row.period);
  const firstPeriod = Math.min(...(periods.length ? periods : visiblePeriods));
  const lastPeriod = Math.max(...(periods.length ? periods : visiblePeriods));
  const startRow = periodRows.find((row) => row.period === firstPeriod);
  const endRow = periodRows.find((row) => row.period === lastPeriod);
  if (!day || !Number.isFinite(firstPeriod) || !Number.isFinite(lastPeriod) || !startRow || !endRow) return null;

  const startMinutes = minutesFromTime(startRow.time);
  const endMinutes = minutesFromTime(endRow.time) + periodDuration;
  if (endMinutes <= startMinutes) return null;
  return {
    title: card.title,
    date: day.date,
    periods: periods.length ? periods : visiblePeriods,
    startTime: timeFromMinutes(startMinutes),
    endTime: timeFromMinutes(endMinutes)
  };
}

function extractCourseSegments(text) {
  const lines = normalizeText(text).split('\n').map((line) => line.trim()).filter(Boolean);
  const segments = [];
  let previousPeriodLine = -1;

  lines.forEach((line, index) => {
    const periods = extractPeriodNumbers(line);
    if (!periods.length) return;

    let title = extractCourseTitle(line);
    for (let titleIndex = index - 1; !title && titleIndex > previousPeriodLine; titleIndex -= 1) {
      title = extractCourseTitle(lines[titleIndex]);
    }
    if (title) segments.push({ title, periods });
    previousPeriodLine = index;
  });

  return segments;
}

function samePeriods(first, second) {
  return first.length === second.length && first.every((period, index) => period === second[index]);
}

function extractPeriodNumbers(text) {
  const periods = new Set();
  const patterns = [
    /第\s*(\d+)\s*[-~～至]\s*(\d+)\s*節/g,
    /第\s*(\d+(?:\s*[、,，/]\s*\d+)+)\s*節/g,
    /第\s*(\d+)\s*節/g
  ];
  patterns.forEach((pattern, patternIndex) => {
    for (const match of text.matchAll(pattern)) {
      if (patternIndex === 0) {
        const start = Number(match[1]);
        const end = Number(match[2]);
        if (end >= start && end - start <= 12) {
          for (let period = start; period <= end; period += 1) periods.add(period);
        }
      } else if (patternIndex === 1) {
        match[1].match(/\d+/g).forEach((number) => periods.add(Number(number)));
      } else {
        periods.add(Number(match[1]));
      }
    }
  });
  return [...periods].filter((period) => period > 0 && period < 20).sort((first, second) => first - second);
}

function extractCourseTitle(text) {
  const lines = normalizeText(text).split('\n')
    .map((line) => line.replace(/第\s*\d+[^\n]{0,30}節/g, '').trim())
    .filter(Boolean);
  const candidate = lines.find((line) => !/第\s*\d+.*節/.test(line)
    && !/(?:已填寫|未填寫|已完成|未完成|未繳交|已繳交|已簽到|未簽到|進入課程|查看課程)/.test(line)
    && !/^(?:更多|查看|作業|測驗|課程日誌|課程列表)$/i.test(line));
  if (!candidate) return '';
  return candidate
    .replace(/\d{1,2}:\d{2}/g, '')
    .replace(/^(?:課程|科目)\s*[:：]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function inferPeriodDuration(periodRows) {
  const times = [...new Map(periodRows.map((row) => [row.period, minutesFromTime(row.time)]))]
    .sort((first, second) => first[0] - second[0])
    .map(([, minutes]) => minutes);
  const gaps = times.slice(1).map((time, index) => time - times[index]).filter((gap) => gap >= 40 && gap <= 60);
  if (!gaps.length) return 45;
  const shortestGap = Math.min(...gaps);
  return Math.max(45, Math.min(50, shortestGap - 5));
}

function minutesFromTime(value) {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function timeFromMinutes(value) {
  return `${padNumber(Math.floor(value / 60))}:${padNumber(value % 60)}`;
}

function addDaysToDate(dateValue, offset) {
  const [year, month, day] = dateValue.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + offset));
  return `${date.getUTCFullYear()}-${padNumber(date.getUTCMonth() + 1)}-${padNumber(date.getUTCDate())}`;
}

function padNumber(value) {
  return String(value).padStart(2, '0');
}

function normalizeText(value) {
  return String(value).replace(/\u00a0/g, ' ').replace(/[\t\r]+/g, ' ').replace(/\n\s+/g, '\n').replace(/\n{2,}/g, '\n').trim();
}

function isVisible(element) {
  const style = window.getComputedStyle(element);
  const bounds = element.getBoundingClientRect();
  return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0
    && bounds.width > 0 && bounds.height > 0;
}
