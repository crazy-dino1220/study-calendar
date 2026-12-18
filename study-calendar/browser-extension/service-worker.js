chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request?.type === 'TSCHOOLKIT_IMPORT_ACTIVE_TAB') {
    chrome.tabs.query({ url: 'https://tschoolkit.web.app/*' }, (tabs) => {
      if (!tabs.length) {
        sendResponse({ error: '找不到已開啟的 tSchoolKit 分頁。請先打開週課表，再按「讀取未來課程」。' });
        return;
      }

      const candidates = [...tabs].sort((first, second) =>
        (second.lastAccessed || 0) - (first.lastAccessed || 0));
      let emptyPageResponse = null;

      function tryNextPage(index) {
        if (index >= candidates.length) {
          sendResponse(emptyPageResponse || {
            error: 'tSchoolKit 分頁尚未載入匯入器。請重新載入「課務日曆 OnO 匯入器」，再重新整理 tSchoolKit 和課務日曆分頁。'
          });
          return;
        }

        readTschoolKitTab(candidates[index].id, request, (response) => {
          if (response.entries?.length) {
            sendResponse(response);
            return;
          }
          emptyPageResponse ||= response;
          tryNextPage(index + 1);
        });
      }

      tryNextPage(0);
    });
    return true;
  }

  if (request?.type !== 'ONO_IMPORT_ACTIVE_TAB') return false;

  chrome.tabs.query({ url: 'https://ono.tp.edu.tw/*' }, (tabs) => {
    if (!tabs.length) {
      sendResponse({ error: '找不到已開啟的 OnO 分頁。請先在同一個 Chrome 登入 OnO。' });
      return;
    }

    const candidates = [...tabs].sort((first, second) =>
      (second.lastAccessed || 0) - (first.lastAccessed || 0));
    let emptyPageResponse = null;

    function tryNextPage(index) {
      if (index >= candidates.length) {
        sendResponse(emptyPageResponse || {
          error: 'OnO 分頁還沒有載入匯入器。請到 chrome://extensions 重新載入「課務日曆 OnO 匯入器」，再重新整理 OnO 和課務日曆分頁。'
        });
        return;
      }

      chrome.tabs.sendMessage(candidates[index].id, { type: 'SCRAPE_VISIBLE_ONO_TASKS' }, (response) => {
        if (chrome.runtime.lastError || !response) {
          tryNextPage(index + 1);
          return;
        }
        if (response.tasks?.length) {
          sendResponse(response);
          return;
        }
        emptyPageResponse ||= response;
        tryNextPage(index + 1);
      });
    }

    tryNextPage(0);
  });
  return true;
});

function readTschoolKitTab(tabId, request, callback) {
  const scrapeRequest = request.endDate
    ? { type: 'SCRAPE_TSCHOOLKIT_FUTURE_SCHEDULE', startDate: request.startDate, endDate: request.endDate }
    : { type: 'SCRAPE_TSCHOOLKIT_SCHEDULE' };
  chrome.tabs.sendMessage(tabId, scrapeRequest, (response) => {
    if (!chrome.runtime.lastError && response) {
      callback(response);
      return;
    }

    chrome.scripting.executeScript({
      target: { tabId },
      files: ['tschoolkit-content.js']
    }, () => {
      if (chrome.runtime.lastError) {
        callback({ error: '瀏覽器目前不允許課務日曆讀取 tSchoolKit。請在擴充功能的「網站存取權」允許 tschoolkit.web.app，再重試。' });
        return;
      }

      chrome.tabs.sendMessage(tabId, scrapeRequest, (injectedResponse) => {
        if (chrome.runtime.lastError || !injectedResponse) {
          callback({ error: '無法啟動 tSchoolKit 匯入器。請重新整理課表分頁後再試。' });
          return;
        }
        callback(injectedResponse);
      });
    });
  });
}
