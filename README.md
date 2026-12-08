# 教授正在輸入… · Professor Is Typing

《教授正在輸入…》是 FAI Homework 5 Lab 2.2 的原創劇情遊戲。Core Gameplay MVP 1.6.4 從建立研究生角色開始。完成配點及背景後，可閱讀徐教授的人物介紹，再和他對話。

作業繳交用的獨立程式、資料、操作說明、完整對局與報告位於 [submission/README.md](submission/README.md)。Google Drive 可上傳根目錄的 `Professor_Is_Typing_Submission.zip`；GitHub 可提供包含 `submission/` 的 repository 連結。

## Windows 安裝與啟動

在專案根目錄使用 Windows PowerShell。需要 Node.js 24.15 以上及 npm。

```powershell
npm.cmd ci
npm.cmd run dev
```

開啟 [遊戲首頁](http://127.0.0.1:3000)。`npm.cmd run dev` 和 `npm.cmd start` 的角色背景與正式對局預設使用真實 OpenAI API，讀取既有的 `.env` 模型及憑證。背景會生成、擷取資料並審查。若生成失敗，角色設定會保留，可返回能力分配重試。開啟新局顯示固定開場，送出遊戲訊息才觸發聊天室請求。使用 Ctrl+C 停止服務。

若聊天室請求失敗，玩家會看到「聊天連線問題，請再試一次。」；未成功送出的文字會留在輸入框。已結算回合若使用合法備援台詞或回顧，正式聊天畫面不顯示模型診斷。開發者除錯面板仍保留詳細原因與來源。Real 模式不會因錯誤改用 Mock。

點「開始新遊戲」，填寫姓名、自由文字學系，以及選填的性別、年齡和暱稱。學術能力、背景資源、抗壓能力及師生交情都從 1 點開始，每項最高 10 點，總和最多 22 點。可以保留未用點數。背景完成後，可閱讀徐教授的人物資料並按「開始對話」。

開啟首頁時先顯示「開始新遊戲」。要續局，請在「讀取存檔」選擇「繼續上次對局」，或開啟同一台主機的角色檔案與該角色在目前模型模式下最新的徐教授對局。

在聊天室使用 Enter 送出，Shift+Enter 換行。右上角「匯出對話」可下載目前已顯示的玩家與教授訊息純文字檔，不含數值、模型原稿或隱藏劇情資料。「角色入口」可回到背景頁，再由左上角回首頁。重新整理角色對局的網址可繼續聊天；「重新開始」沿用同一角色開新局，舊局仍保存在 SQLite。勝敗由後端判定，結局會顯示遊戲回顧。聊天室的玩家訊息使用綠色氣泡，徐教授使用灰色氣泡。

角色能力會影響新局的心理數值及能承受的怒氣。教授依情緒及對話調整語氣。若在態度問題卡住，教授會逐漸說清楚在意的事；成功處理一項事件後，教授會承接下一個話題。

1.6.3 新局可在較高怒氣下處理會議道歉與合理遲交原因，但最後仍需確認已接受的期限並緩和教授情緒。認真道歉可能得到額外的怒氣緩和；正式介面不顯示評分或數值公式。新建角色背景改為資源背景、選擇徐教授的原因，以及既有師生關係三段。

1.6.4 補充徐教授的人工智慧及電腦科學理論研究背景，公開資料可在教授入口閱讀，也供角色序章使用。道歉對象會依玩家當前文字及回合開始前已顯示的對話判斷；普通道歉不會因尚未揭露的會議事件被算成會議道歉。局部台詞修復會把話題轉承放在新問題之前。此版不修改 1.6.3 數值門檻。

若角色背景顯示「達到模型的輸出上限」，角色資料與配點仍保存在本機。更新並重新啟動主機後，可在原角色檔案按「重新生成」。背景生成階段已提高輸出上限；每次重試仍會經過原有真實 API 預算守衛，並可能產生少量費用。

可以提早提供遲交理由與交件承諾。教授會記得你提供過的內容，根據信任程度及實際對話回應。原報告期限正式接受後，教授會留一回合等你確認承諾。

1.7.1 的新正式角色局採用核准的挑釁設定：原本基礎怒氣 +5 的階段改為 +8，交期協商階段 N3 仍為 +10。連續挑釁與離題仍共用原有倍率，但離題及直接辱罵的效果不變。設定隨新局保存；既有對局沿用原設定，重新挑戰才套用新版。

如果不確定教授在說哪件事，可以直接問。相關的詢問會保留在對話裡，教授也可以說清楚目前在意的事。單純詢問不改變心理數值。

在 1.6.2 新局中，模型分類內容無法驗證時，回合會記為零效果的澄清，不會因此增加怒氣。教授的特殊事件可由人物或可疑住宿地點的線索進入，具體結局仍由伺服器判定。

在徐教授名字旁選擇心理回饋模式，任何回合都可切換。**沉浸模式**為預設，只看對話。**感知模式**在各回合後補充模糊的心理變化。**輔助模式**也標示已完成的會議事件及確實已接受的期限。偏好儲存在本機，切換後會依該回合原有紀錄呈現，遊戲狀態與模型呼叫相同。

## 除錯、存檔與匯出

啟動前設定 `CORE_MVP_DEBUG=1`。點右上角「除錯」後，面板在聊天室下方。可查看模型、計分及回覆資料。台詞標記為 `model`、`repaired`、`fallback` 或 `fixed`，並記錄原稿、顯示稿、原稿與顯示則數、每句來源、問題索引、修復變更及整段複驗結果。按「匯出完整紀錄」下載該局 JSON。這些紀錄可能包含角色背景及劇透。需要跳過角色建立時，可在除錯模式下用 [直入測試入口](http://127.0.0.1:3000/?core-test=1)；自動化用 Mock。

Core MVP 1.0 與 1.1 存檔以唯讀方式開啟。其他既有局依原規則續玩及匯出。按「重新開始」建立新的角色局時，會使用 1.6.3 規則。舊局沒有角色時會回到角色入口，直入測試仍採 1.5 基礎規則。

本機 SQLite 預設位於 `data/games.sqlite`。另設 `GAME_DB_PATH` 可隔離測試存檔。舊序章、實驗室與聊天室的既有存檔可透過 [舊版入口](http://127.0.0.1:3000/?legacy=1) 或原存檔連結開啟，舊版入口使用 Mock。舊版匯出仍可使用 `npm.cmd run export -- <遊戲 UUID> --developer`。

## 真實 OpenAI 模式

一般測試使用 Mock。真實模式需要當次付費授權，以及目前可使用且已驗證計費的模型。環境名稱如下。

| 環境變數 | 用途 |
|---|---|
| `CORE_MVP_REAL` | 可省略。明確選擇 Mock 時設為 `0`，明確選擇 Real 時設為 `1` |
| `LLM_PROVIDER` | 可省略。未設定 `CORE_MVP_REAL` 時，`mock` 明確選擇 Mock |
| `OPENAI_API_KEY` | 既有 API 憑證，存放在被 Git 忽略的 `.env` |
| `OPENAI_MODEL` | 已驗證價格且專案有權存取的模型 |
| `LLM_TIMEOUT` | 單一請求的逾時毫秒 |
| `CORE_MVP_DEBUG` | 啟用本機除錯及完整匯出 |

帳本第一次使用前，可執行 `npm.cmd run core:ledger -- init`；本工作目錄已完成這一步。成本及保留金以 `npm.cmd run core:ledger -- report` 查詢。保留 `runs/core-mvp-budget.sqlite` 與同名 `.id` 檔，所有真實測試和本機真實遊玩共用這一份帳本。若檔案遺失或損毀，真實模式會停止，應先恢復及核對帳本。應用程式的 USD 0.80 操作上限包含保留金，總授權 USD 1.00，其中 USD 0.20 為安全緩衝。

已獲當次授權並設定模型與憑證後，可選擇在不啟動開發伺服器的情況下執行真實驗收。

```powershell
npm.cmd run test:core-run -- --flex-acceptance --real --allow-paid
npm.cmd run core:ledger -- report
```

這組 1.5 歷史驗收含正常確認、提前資訊、複合行為、離題與中性回合、完整勝敗及回顧。部分案例使用獨立測試存檔設定初始狀態，紀錄存入 `runs/core-mvp/`。1.6 驗收使用 Mock，保留原帳本及 1.5 的模型驗收限制。

使用 `node tests/evaluation/core-human-1.5.ts` 免費唯讀重播三場人工對局，輸出分開標記歷史紀錄與新版的反事實推演。用 `npm.cmd run test:core-run -- --flex-acceptance` 執行 Mock 驗收。

使用 `node tests/evaluation/core-human-1.6.2.ts` 唯讀取得四場歷史對局並執行新版確定性反事實。使用 `node tests/evaluation/core-1.6.2.mjs` 執行 1.6.2 Mock 驗收。具有當次付費授權時，可加上 `--real --allow-paid` 並用 Node 的 `--env-file-if-exists=.env` 載入設定。真實驗收由原帳本追蹤本版 USD 0.02 子上限。

若要用 Mock 操作 UI，在 PowerShell 明確指定 Mock。之後清除覆寫即可恢復 `.env` 與啟動預設。

```powershell
$env:CORE_MVP_REAL = '0'
npm.cmd run dev
# 停止服務後清除目前 PowerShell 的覆寫
Remove-Item Env:CORE_MVP_REAL
```

真實驗收使用現有憑證能存取的 `gpt-5-nano`。OpenAI 公告該模型於 2026-12-11 停用。後續真實測試需要先確認模型存取權與最新價格。[OpenAI 型號停用公告](https://developers.openai.com/api/docs/deprecations)

## 測試與正式建置

```powershell
npm.cmd run test:unit
npm.cmd run test:integration
npm.cmd run test:core-sim
node tests/evaluation/core-flex-sim.ts
npm.cmd run test:core-run -- --flex-acceptance
$env:PW_BROWSER_CHANNEL = 'chrome'
npm.cmd run test:e2e -- --workers=2
npm.cmd run build
npm.cmd run test:e2e:production
npm.cmd start
```

Playwright 使用隔離的 Mock 存檔，並在測試開始前確認目標伺服器為 Mock，包括重用既有伺服器時。`test:e2e:production` 在建置後使用正式產物，並在測試程序內管理本機伺服器。若無 Chrome，可以執行 `npm.cmd exec -- playwright install chromium` 並移除 `PW_BROWSER_CHANNEL`。正式啟動前先停止占用相同連接埠的服務。`/api/core/status` 回報 Core 規則版本和目前模型模式。

| 項目 | 位置 |
|---|---|
| 關卡數值、劇情與合約 | [specs/core_mvp/INDEX.md](specs/core_mvp/INDEX.md) |
| 確定性引擎、流程與預算 | `backend/core/` |
| 分類、台詞與回顧提示 | `prompts/core/` |
| 聊天室及共用型別 | `frontend/core.tsx`、`shared/core.ts` |
| 1.2 測試結果與限制 | [CORE_MVP_1_2_REPORT.md](dev-records/CORE_MVP_1_2_REPORT.md) |
| 1.3 角色扮演實驗 | [CORE_MVP_1_3_REPORT.md](dev-records/CORE_MVP_1_3_REPORT.md) |
| 1.3.1 局部台詞修復 | [CORE_MVP_1_3_1_REPORT.md](dev-records/CORE_MVP_1_3_1_REPORT.md) |
| 1.4 劇情引導與玩家回饋 | [CORE_MVP_1_4_REPORT.md](dev-records/CORE_MVP_1_4_REPORT.md) |
| 1.5 語意、劇情推進與結局 | [CORE_MVP_1_5_REPORT.md](dev-records/CORE_MVP_1_5_REPORT.md) |
| 1.6 角色、背景及徐教授入口 | [CORE_MVP_1_6_REPORT.md](dev-records/CORE_MVP_1_6_REPORT.md) |
| 1.6.1 角色能力、教授介紹、背景與特殊回顧 | [CORE_MVP_1_6_1_REPORT.md](dev-records/CORE_MVP_1_6_1_REPORT.md) |
| 1.6.2 上下文分類與中性詢問 | [CORE_MVP_1_6_2_REPORT.md](dev-records/CORE_MVP_1_6_2_REPORT.md) |
| 1.1 歷史報告 | [CORE_MVP_1_1_REPORT.md](dev-records/CORE_MVP_1_1_REPORT.md) |
| 1.0 歷史報告 | [CORE_MVP_REPORT.md](dev-records/CORE_MVP_REPORT.md) |
| 開發進度 | [PROGRESS.md](PROGRESS.md) |

版本報告與歷史開發日誌集中於本機 `dev-records/`，由 `.gitignore` 排除；上表的版本報告連結供保留這些紀錄的工作目錄使用。
