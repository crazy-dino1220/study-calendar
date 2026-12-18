window.addEventListener('message', (event) => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  if (event.data?.source !== 'study-calendar-page') return;
  const requests = {
    ONO_IMPORT_REQUEST: {
      messageType: 'ONO_IMPORT_ACTIVE_TAB',
      responseType: 'ONO_IMPORT_RESULT'
    },
    TSCHOOLKIT_IMPORT_REQUEST: {
      messageType: 'TSCHOOLKIT_IMPORT_ACTIVE_TAB',
      responseType: 'TSCHOOLKIT_IMPORT_RESULT'
    }
  };
  const request = requests[event.data.type];
  if (!request) return;

  chrome.runtime.sendMessage({
    type: request.messageType,
    startDate: event.data.startDate,
    endDate: event.data.endDate
  }, (response) => {
    const extensionError = chrome.runtime.lastError;
    const result = extensionError
      ? { error: '未偵測到課務日曆匯入器。請確認擴充功能已安裝並啟用。' }
      : (response || { error: '匯入器沒有回應。請重新整理來源網頁後再試。' });

    window.postMessage({ source: 'study-calendar-extension', type: request.responseType, ...result }, window.location.origin);
  });
});
