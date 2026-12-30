# poteto/how 評估：能否取代或改善 skill-x／say-x

- 評估日期：2026-12-31
- 評估對象：<https://github.com/poteto/how>，`main` 提交 [`b1ef42969ea7a2bb50aa26c2480274828a0385e7`](https://github.com/poteto/how/commit/b1ef42969ea7a2bb50aa26c2480274828a0385e7)，`plugin.json` 版本 `0.1.0`
- 對應追蹤項：Item 198
- 範圍：唯讀研究與比較；本 PR 不改動任何現有 skill，也不新增 skill。

## 結論

**不建議用 `poteto/how` 直接取代 `say-x`，也不適合取代 `ai-x` 或 `crew-x`。** 它的「先分工探索、再綜合解說」與「先解釋、再從多個角度看架構」值得選擇性參考，但目前是 Cursor 導向的單一維護者、單一提交專案，缺少擴充性、評測證據與跨平台驗證，直接替換會失去 `say-x` 的深度模式、使用者明確呼叫政策、圖表選擇規則、來源核對要求與既有評測基礎。

**建議**：保留現有 `skill-x` 作為權威版本；若要吸收想法，先由 Owner 對以下低風險方向做決定，再另開 PR 及用既有 say-x 評測流程驗證：

1. 在 `say-x` 的程式碼解說情境補上「非顯而易見／歷史原因／易踩坑」與簡短「相關檔案位置」的提醒。
2. 針對複雜程式碼問題，評估以 `crew-x`／orchestration 做平行探索是否值得延遲與成本；不要硬編碼特定模型或平台 subagent 欄位。
3. 考慮把 `how` 的架構評論鏡頭（邊界、資料模型、演進性等）整理成 `ai-x` 的可選參考，但需先確認不與 `ai-x` 的獨立審查、影響面檢查與逐項複審協定衝突。

上述三項都是**提案**，尚未有本 repo 的實測數據，也未改動現有 skill。Open decisions 見文末。

## 查證到的事實

### 專案基本資料

以下為 2026-12-31 透過 GitHub API 與 clone 查證：

- 授權：MIT，Copyright (c) 2026 Lauren Tan（`LICENSE`）。
- `main` 只有一個提交 `b1ef429`（2026-04-14，initial commit），共 9 個路徑、438 行新增；其中 `.agents/skills` 是連到 `../skills` 的符號連結。
- 檔案僅有：`README.md`、`LICENSE`、`.cursor-plugin/plugin.json`、`skills/how/SKILL.md`，以及 `skills/how/references/` 下四份提示與 rubric（`explainer-prompt.md`、`explorer-prompt.md`、`critic-prompt.md`、`critique-rubric.md`）。
- `main` 沒有安裝腳本、測試、CI、評測、CHANGELOG 或版本標籤；README 沒有安裝章節。
- GitHub 上約 1,419 stars、102 forks、6 subscribers、3 個 open issues；唯一的合併歷史是初始提交，沒有合併過的 PR。
- PR #1（補安裝說明）已關閉未合併；PR #2（`NoctyraEngine`，2026-11-28）仍為 open，提出 68 檔變更、跨 8 種 agent host 的封裝、`verified-work` skill、`scripts/` 安裝與 validation，並稱會關閉 issue #3。這些內容**不在 `main`**，不能視為現有功能。
- Issue #3（文件缺少 Python 版本）與 issue #4（要求可從 prompt 覆寫 subagent 模型）仍為 open；PR #2 內文提到 helper scripts，但 `main` 沒有這些檔案。

這些跡象顯示：社群關注度高（stars/forks），但**成熟度與維護紀錄不足**；star 數不能當成品質或正確性證據。

### 它解決什麼問題、怎麼運作

`poteto/how` 自述是 Cursor plugin，提供 `/how` skill：問「某子系統、功能或流程如何運作」時，產生資深工程師 onboard 級的架構說明。SKILL.md 有兩種模式，依問題自動判定：

- **Explain**（預設）：輸出 Overview、Key Concepts、How It Works、Where Things Live、Gotchas；流程涉及多個元件時可用 Mermaid 或 ASCII；參考實際檔案與函式，但不大量貼程式碼。
- **Critique**：先完成 Explain，再同時啟動多個 critic 找架構問題，最後由 lead 將發現分成 Act on／Consider／Noted／Dismissed。

流程與依賴（`skills/how/SKILL.md`）：

- 先自行判斷 Simple／Complex；模糊時不詢問使用者，直接猜測範圍後探索（`:26`）。
- Simple：仍會啟動單一 Task subagent（`:66-68`），由它探索並直接寫說明。
- Complex：拆成 2–4 個平行探索角度，各啟動 explorer subagent（`:35-49`），再把結果交給單一 synthesizer（`:74-80`）。
- 所有 subagent 寫死 `subagent_type: generalPurpose`、`readonly: true` 與特定模型名：explorer 用 `gpt-5.4`，explainer／synthesizer 用 `claude-opus-4.6`，critic 用 `claude-opus-4.6`、`composer-2`、`gpt-5.4`（`:47-49`、`:66-68`、`:78-80`、`:114-123`）。
- 需要宿主提供 Cursor 式 Task／subagent 能力與上述模型；即使是 Simple 問題也先派 subagent，沒有「無法派工時由主 session 直接完成」的 fallback。
- 輸出要求具體、可核對：explorer 要回傳 components、flow、files read、boundaries、non-obvious things、open questions（`references/explorer-prompt.md`）；critic 要列 severity、finding、evidence、impact，並禁止只談 line-level code review 或空泛抽象建議（`references/critic-prompt.md`）； rubric 有六個鏡頭：Abstraction Fit、Data Model、Boundary Discipline、Evolution Readiness、Complexity vs Value、Consistency（`references/critique-rubric.md`）。
- 沒有測試、評測集、模型不可用時的降級、成本上限或多輪追蹤機制；`references/explainer-prompt.md` 只要求誠實標出 explorer 未解的問題。

### 現有 skill-x／say-x 的定位

本 repo 的 `say-x`（`skills/say-x/SKILL.md`）是使用者明確呼叫的 skill（`hide: true`、`disable-model-invocation: true`；`agents/openai.yaml` 亦設 `allow_implicit_invocation: false`），針對習慣工程式思考的讀者解釋、比較或檢視技術與非技術問題：

- 支援 `light`／`medium`／`heavy`，預設 `medium`，分別對應主線、代表用例走讀、回到來源追查例外與取捨（`:10-20`）。
- 要求找出實際入口與代表用例，依執行責任與交接物組織，並按問題類型選圖：關係圖、時序圖、ER 圖、狀態圖、決策表、比較表等（`:22-32`）。
- 首輪直接在回覆以 Mermaid 出圖，使用者指定純文字時遵循（`:34-39`）；要求關鍵論點連回來源、區分現況／提案／假設／推論／示意，未知標「未知／未顯示」（`:41-46`）。
- 有既有評測資產：`benchmarks/say-x` 的題目、rubric、校準例與 pilot/baseline 報告（例如 `docs/benchmark-reports/say-x/pilot-01.md`、`benchmarks/say-x/reports/baseline-02.md`），並保留凍結版本與離線重驗入口。

`ai-x`（`skills/ai-x/SKILL.md`）同樣是明確呼叫、唯讀 Reviewer 的跨模型審查協定：Primary 負責實作與查證，Reviewer 不得代做決策或實作；有 Light 一次審查與 Heavy 逐項複審、影響面檢查紀錄、模型家族獨立性規則與阻塞／未驗證處理。`crew-x` 是多代理工作規劃與協調，含 controller／worker 責任、工作單、額度與查驗。

## 比較

| 面向 | poteto/how | skill-x 現況 | 判斷 |
| --- | --- | --- | --- |
| 觸發 | description 廣泛且可被模型自動選用；沒有 `hide`／`disable-model-invocation` | `say-x`、`ai-x`、`grill-me` 明確呼叫且禁止模型自動叫用 | 直接引入會搶占一般「如何運作」問題，與現有觸發政策衝突 |
| 主要範圍 | 只處理程式碼庫的架構／流程解說與架構評論 | `say-x` 涵蓋技術與非技術、解釋／比較／審查／決策；`ai-x` 審查工作成果 | how 較窄，無法涵蓋 say-x 的一般問題與比較決策 |
| 深度控制 | 只有 Simple／Complex 路由與固定輸出章節；篇幅由模型自行拿捏 | light／medium／heavy 明確定義讀者產出與查證深度，並遵循使用者指定受眾、媒介、篇幅 | say-x 對深度的控制較明確，且已用多題多次驗證 |
| 探索方式 | Complex 時 2–4 個平行 explorer + synthesizer；Simple 也派單一 subagent | 單一 agent 依入口與代表用例追查；多代理由 `crew-x`／orchestration 管理 | how 對大型 codebase 的探索分工值得參考，但寫死 Cursor 欄位與模型，無成本與失敗處理 |
| 解說結構 | 固定 Overview／Key Concepts／How It Works／Where Things Live／Gotchas | 依讀者問題選呈現；有關係圖、時序圖、ER 圖、狀態圖、決策表等分流 | how 的 Gotchas 與 Where Things Live 是可直接補強的具體項目；固定章節對簡單問題可能過重 |
| 評論／審查 | Explain 後啟動三個不同模型 critic，lead 自行分類取捨 | `ai-x` 有獨立 Reviewer、角色邊界、影響面檢查、Light／Heavy 複審到關閉或風險接受 | how 不是審查協定：沒有完整原始要求／diff 交接、模型家族核對、影響面追查、逐項關閉，lead 也會自行彙整，不能取代 ai-x |
| 來源與不確定性 | explorer 要附檔案、函式、行號與 open questions；explainer 要標明缺口 | say-x 要求 `檔名:行號`／章節、區分現況／提案／假設／推論、檢查圖文一致 | 兩者都重視證據；say-x 對圖表語意、未知標示與交付核對寫得更具體 |
| 平台與模型 | SKILL.md 內文直接指定 Cursor Task 欄位、`readonly` 與具體模型名 | 以 Codex／OpenCode 共用 skills 為目標，模型政策由專案與 orchestration 決定 | portability 不足；模型名會快速過時（issue #4 亦指出不可覆寫） |
| 品質證據 | 1,419 stars；main 無測試／評測／CI；單一提交、維護回應少 | 有 promptfoo 題組、rubric、校準例、pilot 與 baseline 報告、凍結重驗；另有 frontmatter 測試 | how 缺乏可重驗的品質證據；say-x 的評測較可稽核 |

### 逐項回答：能否取代

- **取代 `say-x`：不能。** `how` 只服務程式碼架構問題，沒有 light／medium／heavy、非技術題、比較與決策、媒介／篇幅遵循、ER／狀態／決策表等規則，也不會處理使用者要求純文字或直接回覆等情境。它的自動觸發與 Cursor 模型綁定也不符合本 repo 的 explicit-only 政策與 Codex／OpenCode 目標。
- **取代 `ai-x`：不能。** `how` 的 Critique 是「解說後的架構意見」，沒有獨立 reviewer 契約、工作文件與 diff 交接、影響面搜尋、模型家族獨立性檢查、問題 ID／關閉條件或不可用時的阻塞處理。它可以作為架構角度的靈感來源，不是審查替代品。
- **取代 `crew-x`：不能。** `how` 的固定 fan-out 只是內嵌流程，沒有 controller／worker 分責、工作單、額度、隔離與查驗紀錄；本 repo 已用 `crew-x`／orchestration 處理多代理。

## 建議採用與不採用

### 值得參考（提案，尚未實作）

1. **在 `say-x` 補「非顯而易見與易踩坑」提示**：當題目是程式碼或實際系統，除了主線與必要分支，可主動檢查是否有與歷史原因、反直覺行為或常見誤解相關的內容，依模式決定是否納入。這與 `how` 的 Gotchas 重疊，但可保留 say-x 現有的深度與篇幅控制。需新增對應評測案例，不能只憑文字修改宣稱改善。
2. **在 `say-x` 的程式碼題補簡短檔案位置**：對需要接手工作的讀者，在 Medium／Heavy 以少量「從哪裡開始看」的檔案或目錄清單輔助，不複製目錄樹。這與現有「目錄樹只表達層級隸屬」互補，但需避免每題都膨脹篇幅。
3. **複雜 codebase 的平行探索試驗**：以獨立實驗比較「單一 session 走讀」與「2–4 個探索角度再綜合」的正確性、延遲與 token 成本。若要做，應透過本機實際可用的 subagent／`crew-x` 能力，將模型與平台差異留在設定層，不寫死模型名。
4. **架構評論鏡頭**：`how` 的 Abstraction Fit／Data Model／Boundary Discipline／Evolution Readiness 等 rubric 可整理成 `ai-x` 的可選參考，供架構類 Heavy 審查使用；須先確認不增加無關輸出、不與影響面檢查重複，並重新驗證。此項優先度較低。

### 不建議直接照搬

- 不建議把 `how` 整包加進公開 skills：會增加 README／安裝白名單與 frontmatter 政策負擔，且和 `say-x`／`ai-x` 觸發範圍重疊。
- 不建議在 skill 內寫死模型名與 `generalPurpose`／`readonly` 等特定宿主欄位；本 repo 已有模型政策與跨 Codex／OpenCode 的維護要求。
- 不建議把 `how` 的固定輸出章節當成所有問題的模板；對 `say-x` 的簡單題或非程式碼題會過度展開。

### 授權注意

上游為 MIT。若未來實質改寫或複製其提示、rubric 文字，依本 repo 對第三方來源的慣例（參考 `crew-x` 的 `references/LICENSE.md`），應保留原始版權與授權聲明；僅概念性參考而不複製文字時，仍建議在研究文件記錄來源 commit。

## 已驗證、提案與待決

| 類型 | 內容 |
| --- | --- |
| 已驗證事實 | 上游 `main` 只有單一提交、無測試／安裝腳本／CI；Cursor 專屬 subagent 欄位與硬編碼模型；`how` 的 Explain／Critique 流程與參考文件內容；星星與 PR／issue 狀態；本 repo `say-x`、`ai-x`、`crew-x` 的現有規則與評測資產存在 |
| 本 PR 的提案 | 不替換、不移除現有 skill；以文件記錄比較結果；上述四項選擇性改善方向列為候選 |
| 尚未驗證 | `how` 在真實大型 codebase 的輸出品質、成本與延遲；`how` 在 Codex／OpenCode 的實際可用性（未載入模型與 subagent 環境測試）；任何對 `say-x`／`ai-x` 的改動是否提升表現；PR #2 是否會被上游合併 |
| 待 Owner 決定 | 是否要對 `say-x` 做 Gotchas／檔案位置的小幅修改及是否重跑 say-x 評測；是否投入平行探索實驗；是否把架構 rubric 放進 `ai-x`；是否持續追蹤上游 PR #2／issue #4 後再評估 |

## 下一步

1. 由 Owner 決定是否要針對「Gotchas／檔案位置」做 `say-x` 候選版本；若同意，另開 PR，先在 `benchmarks/say-x` 增加案例與對照，通過既有測試後再考慮合併。
2. 若要試驗平行探索，先以 `crew-x`／本機 subagent 做有界的成本與品質對照，不在 skill 內绑定特定模型。
3. 定期（例如下一次檢視上游時）確認 `poteto/how` 是否合併跨平台封裝、補上測試或修正模型覆寫；屆時再用相同基準重評。
