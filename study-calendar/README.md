# 課務日曆

這個本機網頁會讀取 Google Classroom 的課程作業，並透過 Chrome 或 Edge 擴充功能匯入酷課 OnO 頁面上可見的作業，以及 tSchoolKit 目前顯示的週課表。確認項目和時間後，按一下即可在 Google 日曆建立課程、準備時段與期限提醒。

資料不會送到這個專案的伺服器。Google 授權直接在瀏覽器完成，OnO 密碼不會經過本工具。

## 啟動網頁

在檔案總管打開本資料夾，雙擊 `start.bat`。黑色視窗會啟動伺服器並自動打開課務日曆。使用期間請保持視窗開啟，要停止時按 Ctrl+C。

如果新版 ZIP 解壓到另一個資料夾，先在舊版黑色視窗按 Ctrl+C，再從新版資料夾啟動 `start.bat`，避免 `localhost:4173` 仍連到舊版。

電腦需安裝 Node.js。這台電腦已找到 Node.js，通常可直接雙擊啟動。若瀏覽器沒有自動開啟，請在 Chrome 或 Edge 輸入 <http://localhost:4173>。

## 設定 Google OAuth

你已啟用 Classroom API 和 Calendar API。OAuth 是讓你本人同意這個本機網頁讀取 Classroom 課務、並把提醒寫進 Calendar 的登入授權。這裡只需建立並貼上 Client ID，不要貼 API key、Client Secret 或密碼。

### 建立 OAuth 同意畫面

1. 回到 Google Cloud Console，確認上方選的是剛才啟用 API 的同一個專案。
2. 左側選單打開「Google Auth Platform」，進入「Branding」。第一次設定時按「Get started」，填應用程式名稱，例如「課務日曆」，再填使用者支援電子郵件和開發人員聯絡電子郵件並儲存。
3. 打開「Audience」。如果這是學校管理的 Google Workspace 帳號，而且畫面提供「Internal」，選「Internal」。若沒有這個選項，選「External」，並在「Test users」加入你要登入的 Google 帳號。
4. 打開「Data Access」，按「Add or remove scopes」，加入下面四個 scope，然後儲存。

```text
https://www.googleapis.com/auth/classroom.courses.readonly
https://www.googleapis.com/auth/classroom.coursework.me.readonly
https://www.googleapis.com/auth/calendar.calendarlist.readonly
https://www.googleapis.com/auth/calendar.events
```

### 建立網頁用戶端

1. 在「Google Auth Platform」打開「Clients」，按「Create client」。
2. Application type 選「Web application」，填一個名稱，例如「課務日曆本機網頁」。
3. 在「Authorized JavaScript origins」新增 `http://localhost:4173`。
4. 不必填「Authorized redirect URIs」，這個網頁使用 Google 彈出式授權視窗。
5. 按「Create」，複製畫面上的 Client ID。它通常以 `.apps.googleusercontent.com` 結尾。

### 貼回課務日曆

1. 回到 `http://localhost:4173`，展開 Google Classroom 卡片下方的 OAuth 設定。
2. 把剛才複製的 Client ID 貼入欄位，按「儲存」，再按「連接 Google」。
3. 在 Google 授權視窗選擇剛才加入 Audience 或 Test users 的帳號，檢查權限後按允許。

這個網頁只讀取 Classroom 課程和作業，並讀取日曆清單、建立日曆事件。新增事件只會在你按下網頁上的新增按鈕後執行。若學校管理員封鎖 Classroom API 或未核准這個 OAuth 用戶端，需請學校管理員協助。

待辦清單只保留尚未繳交且未過期的 Classroom 課務。日期型期限會保留到期限當天結束。OnO 會依頁面狀態排除已繳交、已完成、已逾期或已過期項目，並略過期限已過的課務。重新匯入時，會從目前清單移除已確認完成或逾期的 OnO 項目。

## 設定酷課 OnO 匯入

本版本透過瀏覽器擴充功能讀取 OnO 頁面上可見的文字，不代替 OnO 登入，也不保存 OnO 帳密。

1. 在 Chrome 開啟 `chrome://extensions`，或在 Edge 開啟 `edge://extensions`。載入後版本應顯示 `1.7.0`。
2. 開啟「開發人員模式」，選「載入未封裝項目」，選取本資料夾中的 `browser-extension` 資料夾。
3. 在同一個 Chrome／Edge 開啟本機課務日曆 `http://localhost:4173`，按「開啟 OnO 登入」，在官方 OnO 網站登入。
4. OnO 沒有全站作業總表。請打開一門課的「作業」或「線上測驗」頁。安裝擴充功能後第一次使用，請重新整理 OnO 和課務日曆分頁。
5. 回到課務日曆按「從 OnO 匯入」。不同課程的課務會累加，重複匯入不會另建副本。
6. 換到另一門課的作業頁，再按一次「從 OnO 匯入」。匯入後逐項檢查名稱與期限。

匯入器會從最近開啟的 OnO 課程分頁可見的作業列表辨識課名、期限和狀態。重新匯入時，會從清單移除辨識為已繳交、已完成或過期的項目，其他已匯入課程會保留。若修改或重新載入擴充功能程式，請到 `chrome://extensions` 按「課務日曆 OnO 匯入器」卡片上的重新載入圖示，再重新整理課務日曆和 OnO 分頁。若日期或狀態無法辨識，該項可能漏掉或需要核對。加入日曆前請檢查來源頁面的期限和狀態。

## 匯入 tSchoolKit 課表

1. 在 Chrome 的 `chrome://extensions` 或 Edge 的 `edge://extensions` 移除舊的「課務日曆 OnO 匯入器」，再按「載入未封裝項目」，選取新版 ZIP 解壓後的 `study-calendar/browser-extension` 資料夾。載入後版本應顯示 `1.7.0`。若瀏覽器詢問是否允許讀取 tSchoolKit，請按允許。
2. 重新整理 tSchoolKit 課程日誌頁和課務日曆頁。兩個頁面要在同一個 Chrome 或 Edge 開啟。
3. 在課務日曆按最上方的「匯入課表」，選擇截止日期，再按「讀取未來課程」。擴充功能會從今天所在週開始逐週讀取，完成後會回到原本週次。
4. 核對整批預覽中的課程、日期和時間，選擇 Google 日曆，再按「全部加入 Google 日曆」。

截止日期預設為未來六個月，最多可選未來一年。課程節次的結束時間依相鄰節次時間推算，加入前請核對預覽。相同日期、課名和節次重複匯入會略過已存在的日曆事件。

日曆寫入會逐筆進行，遇到暫時限流會自動等候重試。若仍有失敗，可稍後再按「全部加入 Google 日曆」；已建立的事件會略過。

## 安排與新增日曆事件

在待辦清單選取項目。每列的讀書時間可以自行修改。期限時間不完整或未辨識時，請先核對來源頁面。可以選擇建立準備時段、期限提醒、讀書時長、預設通知時間和目標日曆，再按「新增選取項目到 Google 日曆」。

Google Classroom 只有已發布的課務會出現在學生帳號的讀取結果。未提供期限的課務可以手動安排讀書時段，但不會建立期限提醒。日期型期限會建立全天事件。新增事件只在你按下按鈕後發生。相同課務的相同事件會使用固定識別碼，以避免重複建立。

## 資料與隱私

- Google 存取權杖只保留在目前分頁記憶體，關閉或重新整理頁面後需要重新授權。
- 匯入課務只留在目前分頁記憶體，不會寫入伺服器或瀏覽器儲存空間。
- OAuth Client ID 和排程偏好會保存在本機瀏覽器的 `localStorage`。
- 本機伺服器只監聽 `127.0.0.1`，不接受區域網路或公開網際網路連線。
- 日曆事件會直接由瀏覽器送到 Google Calendar API。

## 常見狀況

- **Google 登入沒有跳出視窗**：確認 Client ID 已儲存、JavaScript 來源是 `http://localhost:4173`，並允許瀏覽器開啟 OAuth 視窗。
- **Google API 顯示未啟用或權限不足**：確認 Classroom API、Calendar API 已在同一個 Google Cloud 專案啟用，並使用被加入測試使用者的帳號。
- **OnO 找不到資料**：確認 OnO 已登入、已打開課務清單、擴充功能已啟用，而且 OnO 分頁是在安裝擴充功能後重新整理的。
- **tSchoolKit 找不到課程**：確認已切換到週課表畫面、擴充功能已重新載入，並重新整理 tSchoolKit 和課務日曆分頁。
- **tSchoolKit 顯示無法讀取**：在 Chrome 擴充功能的「網站存取權」允許 `https://tschoolkit.web.app`，重新載入擴充功能，再重試匯入。
- **課務日期不正確**：以 Classroom 或 OnO 原頁面為準，修改清單中的讀書時間，未辨識的期限需先在來源核對。
