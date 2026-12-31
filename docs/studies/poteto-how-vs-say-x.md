# `poteto/how` 評估與 `say-x` 對照研究

- **查核日期**：2026-12-31
- **上游專案**：[`poteto/how`](https://github.com/poteto/how)
- **查核上游快照**：commit `b1ef42969ea7a2bb50aa26c2480274828a0385e7`（`main` 分支，提交時間 `2026-04-14T19:19:34Z`，MIT License）
- **對照基準**：`wahengchang/skill-x` `main`（commit `fa10a6f`，涵蓋 `say-x`、`ai-x`、`crew-x`、`grill-me`、`score-x`、`zero-x` 及 `benchmarks/say-x/`）

## 摘要結論

**判定：不取代、部分借鏡（不以 `poteto/how` 取代 `say-x`，也不原樣引入為獨立 skill）。**

1. **職責不等價**：`say-x` 是面向工程式思考讀者的**通用解釋、比較與檢視技能**，涵蓋程式碼、規格文件、資料庫、狀態機、方案比較與非技術流程，具備顯式三段深度控制（`light`/`medium`/`heavy`）、多圖表／純文字適配與完整基準測試；`poteto/how` 則是專為 **Cursor** 設計的**大型程式碼庫架構導覽與可選架構批評工作流**，實質上把 `skill-x` 中分屬 `say-x`（解釋）、`ai-x`（跨模型審查）、`crew-x`（多代理平行探索）的三項職責打包成單一流程。
2. **強平台與模型耦合**：`poteto/how` 在 `SKILL.md` 硬編碼 Cursor 的 Task subagent 介面（`subagent_type: generalPurpose`、`readonly: true`）與特定模型（`gpt-5.4`、`claude-opus-4.6`、Cursor 專有模型 `composer-2`），既無法直接在 `skill-x` 鎖定的 Codex／OpenCode 運作，也違反本 repo 不硬編碼模型型號、顯式呼叫控制及無 symlink 部署等規範。
3. **值得分流吸收的高價值模式**：`poteto/how` 的真正價值在於四份 `references/*.md` 內的設計細節——包括**具體寫作反模式與探索缺口紀律**（可最小幅回饋 `say-x`）、**六大面向架構審查量尺與 Lead 四級裁決**（更適合按需納入 `ai-x`），以及**切面平行探索 + 單一綜合者**工作流（更適合納入 `crew-x` 組合配方）。

---

## 1. `poteto/how` 深度拆解

### 1.1 專案定位與檔案結構

`poteto/how` 定位為 `"How — a Cursor skill for explaining codebases"`（見上游 `README.md` 與 `.cursor-plugin/plugin.json`），目標是在資深工程師剛接手陌生子系統（onboarding）的層級，產出能建立心智模型的架構解釋，並可選擇性執行跨模型架構批評。

查核上游 commit `b1ef42969ea7a2bb50aa26c2480274828a0385e7`（全 repo 共 9 個物件、437 行純文字檔與 1 個 symlink）：

| 上游路徑 | 行數／類型 | 職責 |
| --- | ---: | --- |
| `.cursor-plugin/plugin.json` | 11 行 | Cursor plugin 清單（`name: "how"`、`version: "0.1.0"`、author `Lauren Tan`） |
| `.agents/skills` | symlink | 指向 `../skills`，提供通用 `.agents/skills/` 探索入口 |
| `skills/how/SKILL.md` | 140 行 | 核心路由邏輯（Simple／Complex、Explain／Critique）、子代理派發規格與輸出大綱 |
| `skills/how/references/explorer-prompt.md` | 52 行 | 平行探索者模板：規定查碼順序與六段結構化回傳格式 |
| `skills/how/references/explainer-prompt.md` | 55 行 | 綜合撰寫者模板：合併重疊、化解矛盾、五段輸出結構與寫作風格 |
| `skills/how/references/critic-prompt.md` | 59 行 | 架構批評者模板：三級嚴重度（`structural`/`concern`/`observation`）與防雜訊規則 |
| `skills/how/references/critique-rubric.md` | 58 行 | 六大架構評審面向（Abstraction Fit、Data Model 等） |
| `README.md`、`LICENSE` | 41 / 21 行 | 簡介與 MIT License（Copyright (c) 2026 Lauren Tan） |

全倉庫**無任何可執行腳本、自動化測試、評測集（benchmark）、CI 設定、OpenAI／Codex `agents/openai.yaml` 政策檔或 release tag**。

### 1.2 觸發方式與完整工作流

- **觸發設定**：`skills/how/SKILL.md` 的 YAML frontmatter 僅包含 `name: how` 與 `description`（L1–L4），**未宣告** `hide: true`、`disable-model-invocation: true` 或 `allow_implicit_invocation: false`。使用者可透過 `/how` 呼叫，模型亦可依描述自動隱式觸發。
- **模糊範圍處理**：Step 1 明確指示「若問題模糊，先做最佳猜測並說明詮釋後直接探索，**不要反問使用者**（Don't ask — explore and let the user redirect if you're off.）」。

```mermaid
flowchart TD
    Q["使用者提問：How does X work?"] --> M{"是否要求架構批評？"}
    M -->|否：Explain 模式| C{"Step 1：評估複雜度"}
    M -->|是：Critique 模式| C

    C -->|Simple（單模組／窄問題，預設傾向）| S2B["Step 2b：派 1 位 Explainer（claude-opus-4.6，readonly）"]
    C -->|Complex（跨檔案／跨服務子系統）| S2A["Step 2a：拆 2–4 切面平行派 Explorers（gpt-5.4，readonly）"]
    S2A --> S3["Step 3：派 1 位 Explainer 綜合並查碼化解矛盾（claude-opus-4.6，readonly）"]

    S2B --> S4["Step 4：主代理微調並呈現解釋"]
    S3 --> S4

    S4 --> CM{"Critique 模式？"}
    CM -->|否| DONE["完成交付"]
    CM -->|是| CR["Critique Step 2：平行派 3 位唯讀 Critics（claude-opus-4.6 / composer-2 / gpt-5.4）"]
    CR --> LJ["Critique Step 3：Lead Judgment 分為 Act on / Consider / Noted / Dismissed"]
    LJ --> DONE
```

1. **Explain Mode（預設）**
   - **Step 1（理解與分流）**：將問題分為 Simple（單模組、小工具、單函式）與 Complex（跨檔案／跨服務子系統、橫切流程）；不確定時偏向 Simple。
   - **Step 2a（Complex 專屬探索）**：將問題拆分為 2–4 個互不重疊的探索切面（例如資料模型、渲染管線、捲動量測），於單一訊息平行派發唯讀 `explorer` subagents（`model: gpt-5.4`），套用 `references/explorer-prompt.md`。探索順序為找入口 → 追呼叫鏈 → 映射核心抽象 → 找系統邊界 → 記錄非顯而易見處，並強制標記無法追蹤的 `Open Questions`。
   - **Step 2b（Simple 專屬直答）**：派發單一唯讀 `explainer` subagent（`model: claude-opus-4.6`），單 pass 探索並直接撰寫。
   - **Step 3（Complex 專屬綜合）**：收齊所有 explorers 結構化回報後，派發單一唯讀 `explainer` subagent（`model: claude-opus-4.6`），套用 `references/explainer-prompt.md`，負責合併重疊、**親自讀碼解決矛盾**並整合為五段式結構（Overview / Key Concepts / How It Works / Where Things Live / Gotchas）。
   - **Step 4（呈現）**：主代理僅微調清晰度或對話脈絡，不大改 explainer 文字。
2. **Critique Mode（附加模式）**
   - **Step 1**：先完整執行 Explain 流程（先理解再批評）。
   - **Step 2**：於單一訊息平行派發 3 位跨模型唯讀 Critics（`claude-opus-4.6`、`composer-2`、`gpt-5.4`），提供 Step 1 解釋、相關檔案路徑與 `references/critique-rubric.md`，要求 Critic 把解釋當作地圖但**必讀實際程式碼獨立判斷**。
   - **Step 3（Lead Judgment）**：主代理以務實技術主管視角過濾與裁決，將發現分為 **Act on / Consider / Noted / Dismissed** 四級；輸出時先放獨立可讀的解釋，再放批評裁決。

### 1.3 核心 Prompt 與規則設計亮點

1. **探索與敘事分離（Explore / Synthesize Split）**：把高雜訊的大量檔案追蹤（Explorers，追求詳實與檔案行號證據）與面向人類的敘事建構（Explainer，追求心智模型與節制篇幅）拆成兩階段，降低單一上下文視窗因讀檔過多導致的摘要失焦。
2. **高辨識度的寫作風格護欄（`references/explainer-prompt.md`）**：
   - 反對抽象套抽象：明舉正反例（`"the ComposerService calls StreamHandler.begin()" not "the service delegates to the handler"`）。
   - 解釋原因而非堆砌細節：複雜處交代「為何複雜」，簡單處不灌水，不硬湊類比。
   - 視覺化節制：Mermaid／ASCII 圖僅用於「釐清而非裝飾（clarify, not decorate）」。
   - 誠實揭露缺口：明文要求保留探索者標記的 `Open Questions`，不可粉飾。
3. **精練的架構批評量尺與防雜訊設計（`references/critique-rubric.md`、`references/critic-prompt.md`）**：
   - 六個高訊噪比維度：**Abstraction Fit、Data Model、Boundary Discipline、Evolution Readiness、Complexity vs. Value、Consistency**。
   - 嚴格區分架構問題與一般審查：明文排除行級 code review、無問題證據的重寫建議、空泛要求抽象與故意取捨，並強調「空批評是合法結果（An empty critique is a valid outcome）」。
   - 每條 finding 強制含 `Severity`（`structural`/`concern`/`observation`）、`Components`、`Finding`、`Evidence`（實碼依賴鏈）、`Impact`（具體成本）。

### 1.4 平台與工具綁定假設

| 綁定維度 | 上游實際依據 | 跨平台影響 |
| --- | --- | --- |
| Cursor 插件結構 | `.cursor-plugin/plugin.json`、`README.md` L1–L3 | 非 Codex／OpenCode 標準套件格式 |
| Task Subagent 介面 | `skills/how/SKILL.md` L51–L53、L71–L73、L82–L84、L120–L124 指定 `subagent_type: generalPurpose`、`readonly: true` | Codex／OpenCode／其他執行環境未必具備同名參數或唯讀隔離語意 |
| 硬編碼模型與專有模型 | `gpt-5.4`、`claude-opus-4.6`、**`composer-2`**（Cursor 專有模型）寫死在 `SKILL.md` | 非 Cursor 環境無法呼叫 `composer-2`；亦無讀 `AGENTS.md` 選模政策或退路機制（見上游 Issue #4） |
| 讀檔工具假設 | `Glob`、`Grep`、`Read` 工具名與「工作區必有可讀程式碼庫」假設 | 不適用純規格文本、需求討論、跨系統設計比較或無程式碼場景 |
| 符號連結目錄 | `.agents/skills -> ../skills` | `skill-x` 的 `scripts/install.sh`（`hashSkill`）與 `--copy` 模式明確拒絕 symlink／特殊檔案 |

### 1.5 專案成熟度與維護狀態

依 2026-12-31 查核 GitHub API 與完整 git 歷史：

- **提交歷史**：全 repo 僅有 1 筆 commit（`b1ef42969ea7a2bb50aa26c2480274828a0385e7`，`2026-04-14T19:19:34Z`，`initial commit`，作者 `lauren <lauren@anysphere.co>`），超過 8 個月無任何後續提交或 release。
- **社群熱度與互動**：1,467 stars、108 forks，顯示概念廣受工程師共鳴；但維護幾乎停滯——歷史共 4 筆 PR/Issue，其中 PR #1（補安裝文件）未合併即關閉，PR #2、Issue #3 與 Issue #4（要求允許由提示詞覆寫寫死模型）皆持續 open 且無維護者回應。
- **評估**：屬於「高品質的設計示範／單次公開樣板」，而非可依賴上游持續演進與跨平台相容性維護的成熟套件。

---

## 2. 與 `say-x` 及 `skill-x` 相關技能對照比較

### 2.1 職責版圖對照

關鍵結構差異在於：**`poteto/how` 把三個不同職責合併為單一技能，而 `skill-x` 依 `skills/zero-x/references/skill-design.md` 維持單一職責分離。**

| 能力構面 | `poteto/how` | `skill-x` 對應技能 | 重疊程度與關鍵差異 |
| --- | --- | --- | --- |
| 結構化解釋與溝通 | Explain Mode + `explainer-prompt.md` | `say-x`（`skills/say-x/SKILL.md`） | **部分重疊**：`say-x` 涵蓋廣義技術與非技術解釋、比較、圖表選型與三段深度控制；`how` 聚焦程式碼庫資深工程師 onboarding |
| 跨模型獨立批評 | Critique Mode + `critic-prompt.md` + `critique-rubric.md` | `ai-x`（`skills/ai-x/SKILL.md`） | **高度重疊**：`ai-x` 具備模型政策、匿名防偏誤、影響面追查與逐項關閉複審；`how` 多了一套架構專用六軸量尺與四級裁決 |
| 多代理平行探索與整合 | Step 2a（2–4 Explorers）+ Step 3（Synthesizer） | `crew-x`（`skills/crew-x/SKILL.md`、`references/templates/exp.md`、`arena.md`） | **部分重疊**：`crew-x` 具備工作單、額度、恢復協定與真實 session 驗收，但 `EXP` 不合併、不切子領域，`Arena` 為提案評選嫁接；`how` 屬輕量切面分治 + 單一綜合 |

### 2.2 `poteto/how` 與 `say-x` 逐項比較

| 比較維度 | `poteto/how`（`b1ef429`） | `skill-x` `say-x`（`fa10a6f`） | 檔案與實證依據 |
| --- | --- | --- | --- |
| **核心目標** | 回答「這個 codebase 的 X 怎麼運作」，選擇性做架構批評 | 為習慣工程式思考的讀者解釋、比較或檢視技術與非技術問題 | 上游 `skills/how/SKILL.md` L8–L15 vs `skills/say-x/SKILL.md` L5 |
| **觸發與上下文衛生** | 開放模型隱式觸發；主檔 140 行 + 4 份參考檔 224 行 | 嚴格顯式呼叫（`hide: true`、`disable-model-invocation: true`、`allow_implicit_invocation: false`）；主檔精簡 46 行 | `skills/say-x/SKILL.md` L1–L6、`skills/say-x/agents/openai.yaml`、`tests/test_skill_frontmatter.py` L127–L137 |
| **深度與篇幅控制** | 依問題複雜度自動二分為 Simple／Complex；無使用者顯式深度檔位，不支援字數／單句限制 | 明確支援 `light`、`medium`（預設）、`heavy`，對應讀者看完能做到的任務；幾句能答清楚即直答，嚴格遵循字數與純文字限制 | `skills/say-x/SKILL.md` L10–L20；`benchmarks/say-x/reports/baseline-02.md`（S01 89–95 字、S05 55–58 字、S06/S07/S08 三深度篇幅完全分離） |
| **適用場景廣度** | 限當前可讀程式碼庫的架構理解與架構批評 | 涵蓋程式碼、規格文件、資料庫（先 ER 圖）、狀態機、決策表、多方案比較、排查步驟與非技術流程 | `skills/say-x/SKILL.md` L22–L33；`benchmarks/say-x-modes/cases/dev.yaml`（OWASP 文件）、`benchmarks/say-x/cases/dev.yaml`（訂單規格） |
| **圖表與媒介適配** | 僅在 How It Works 按需使用 Mermaid 或 ASCII，未分題型選圖，未定義純文字終端或語法檢查規則 | 依任務選圖（關係／資料流／時序／ER／狀態／轉移表／決策表／趨勢圖），首輪直接於回覆出圖、保留原始碼、支援純文字與語法預覽核對 | `skills/say-x/SKILL.md` L26–L39 |
| **來源查證與邊界紀律** | 強制讀實碼、記錄 `Files Read` 與 `Open Questions`，但模糊問題不反問直接猜 | 要求連回 `檔名:行號` 或章節、區分現況／提案／假設／推論／示意、未顯示者標「未知／未顯示」；不明仍先核對，必要時詢問 | 上游 `references/explorer-prompt.md` L30–L52 vs `skills/say-x/SKILL.md` L41–L46 |
| **執行架構與成本** | 單一簡單題也要另派 1 個 subagent；複雜題 3–5 個；Critique 4–8 個 | 預設單一主會話完成，零額外多代理啟動開銷 | 上游 `skills/how/SKILL.md` L49–L85、L112–L124 |
| **可移植性** | 綁定 Cursor Task subagent 與寫死模型（含 `composer-2`），無法直接用於 Codex／OpenCode | 100% 平台與模型無關，納入 `scripts/install.sh` 雜湊驗證與雙機同步清單（`managedBySync`） | `scripts/install.sh` L12、`README.md` L17–L36 |
| **驗證與測試覆蓋** | 0 單元測試、0 benchmark、0 校準集 | 有 frontmatter 單元測試（`tests/test_skill_frontmatter.py`）、Promptfoo 試跑（`pilot-01`）、凍結版四軸盲評與 27 份校準樣本（`benchmarks/say-x/dev-v2/`、Mermaid 11.17.2 解析）及三深度評閱題庫（`benchmarks/say-x-modes/`） | `tests/test_skill_frontmatter.py`、`benchmarks/say-x/dev-v2/README.md`、`docs/benchmark-reports/say-x/pilot-01.md` |

### 2.3 雙方真實優缺點評估

- **`poteto/how` 勝過現有 `say-x` 之處**：
  1. **大型陌生程式碼庫探索策略**：`say-x` 僅要求「從命令、路由、事件或設定等來源追查」，未處理跨十數個檔案或跨服務時如何分切面向、避免 context 失焦與化解多段查碼矛盾；`how` 的「2–4 切面平行查碼 + 綜合者核對矛盾」明確解決此痛點。
  2. **Onboarding 專屬結構視角**：`Where Things Live`（精選工作起點而非完整目錄樹）與 `Gotchas`（歷史脈絡與踩雷邊界）對接手真實程式碼庫非常實用。
  3. **具體寫作反模式示範**：`explainer-prompt.md` 對「禁止抽象套抽象」「解釋為何複雜」的具體語句示範，比一般原則更容易被模型落實。
  4. **架構層級審查量尺**：`critique-rubric.md` 六大視角與「禁止行級 review、允許空批評」護欄，是 `skill-x` 目前尚未明文沉澱的優質審查資產（對應 `ai-x` 而非 `say-x`）。
- **`say-x` 勝過 `poteto/how` 之處**：
  1. **場景涵蓋與任務對齊度遠高**：能處理短答、規格書、資料庫 ER、狀態轉移、方案取捨比較、純文字終端與非技術流程。
  2. **可控性與可驗證性高**：明確的 `light`/`medium`/`heavy` 三檔輸出契約，且有可重現的凍結基準（`baseline-02.md` 保守判定 17/24 通過，已具體暴露過度展開與純文字格式等可量測弱點）。
  3. **低延遲、跨平台、上下文乾淨**：不強制起多個子代理，符合 Codex／OpenCode 部署與 `disable-model-invocation: true` 設計紀律。

---

## 3. 明確結論與後續建議

### 3.1 採用判斷

- **是否以 `poteto/how` 取代 `say-x`？** → **否（不取代）**。
  取代會直接破壞 `say-x` 的核心價值：三段深度控制、非程式碼／非技術與比較／ER／狀態機等題型、純文字／篇幅控制、低延遲單會話體驗、Codex／OpenCode 可移植性，以及已建置的 `benchmarks/say-x/` 與 `benchmarks/say-x-modes/` 評測體系。
- **是否將 `poteto/how` 作為新 skill 原樣納入 `skill-x`？** → **否（不採用原套件）**。
  上游高度綁定 Cursor 與專有模型 `composer-2`，逾 8 個月未維護，且同時跨界搶占 `say-x`、`ai-x`、`crew-x` 三者職責，違背本 repo 技能單一職責與不硬編碼模型的設計規範（`skills/zero-x/references/skill-design.md`、`skills/ai-x/SKILL.md`、`skills/crew-x/SKILL.md`）。
- **最終建議策略**：**「不取代、部分借鏡」**——維持 `say-x`、`ai-x`、`crew-x` 的既有邊界，將 `poteto/how` 經過檢視的高價值設計模式按職責分流吸收，同時排除其平台耦合與膨脹設計。

### 3.2 值得借鏡 vs 應排除項目

#### 值得吸收的設計模式（依歸屬技能分流）

| 借鏡項目 | 上游來源 | 建議歸屬 | 具體吸收方式 |
| --- | --- | --- | --- |
| 具體動詞／反抽象套抽象、解釋「為何複雜」 | `references/explainer-prompt.md` L47–L52 | `say-x` | 以 1–2 句精簡規則補進「走讀與比較」或「核對交付」，維持 `SKILL.md` 精簡不膨脹 |
| 查碼不憑檔名臆測、誠實標示無法追蹤的斷點 | `references/explorer-prompt.md` L17、L31、L50–L52 | `say-x` | 強化程式碼走讀時的來源核對紀律，與既有「未知／未顯示」規則銜接 |
| 程式碼庫走讀時按需附「工作起點檔案地圖」與「踩雷／歷史脈絡」 | `skills/how/SKILL.md` L103–L105 | `say-x` | 僅在 `medium`/`heavy` 面對實際程式碼庫且有助於讀者任務時按需補充，**不設為每題必出段落**（避免誘發 `baseline-02.md` 中 S02/S04 類的過度展開） |
| 六大架構審查面向與防雜訊護欄（排除行級 review、允許空批評） | `references/critique-rubric.md`、`references/critic-prompt.md` L40–L47 | `ai-x` | 評估在 `skills/ai-x/references/` 新增按需讀取的架構審查量尺（如改寫為原創原則或保留 MIT 授權聲明，依 `AGENTS.md` 規定辦理） |
| 審查裁決四級分類（Act on / Consider / Noted / Dismissed） | `skills/how/SKILL.md` L132–L138 | `ai-x` | 供 Primary 統整多方／重度架構審查結果時作為決策處置框架，不取代既有 `BLOCKER`/`HIGH` 關閉條件 |
| 切面分治平行探索 + 單一綜合者查碼化解矛盾 | `skills/how/SKILL.md` L38–L87 | `crew-x` | 評估作為 `crew-x` 的組合配方（切面探索 → 單一綜合者 → 視需要交 `ai-x` 審查），全程沿用 `crew-x` 的 `AGENTS.md` 選模、額度與恢復協定 |

#### 應明確排除的設計

1. **硬編碼模型與專有模型**（`gpt-5.4`、`claude-opus-4.6`、`composer-2`）：跨平台不可用，違反 `ai-x` 與 `crew-x` 讀取專案 `AGENTS.md` 選模政策的原則。
2. **Cursor 專屬結構與參數**（`.cursor-plugin/plugin.json`、`subagent_type: generalPurpose`、`readonly: true`、`.agents/skills` symlink）：與 Codex／OpenCode 與 `scripts/install.sh` 衝突。
3. **連簡單題也強制另派 subagent**：對 `say-x` 的 `light`、短答、規格題會造成顯著延遲與 token 浪費。
4. **預設開放隱式觸發且「模糊不反問直接猜」**：容易在一般開發對話誤觸發昂貴多代理流程；`skill-x` 已以 `disable-model-invocation: true`（PR #15）與 `grill-me` 建立清楚邊界。
5. **將五段式模板固定化**：與 `say-x` 依讀者任務選格式、先直答與嚴控範圍（如 `baseline-02.md` S04 不可越界展開）的設計目標衝突。

### 3.3 具體可行的下一步

1. **P1 — 先補評測盲點，再小幅優化 `say-x`**
   - 目前 `benchmarks/say-x/` 與 `benchmarks/say-x-modes/` 皆為單一文字規格（`orders@1` 與 OWASP 文件），缺乏「真實多檔程式碼庫走讀」題型。建議先新增 1–2 道以真實程式碼為素材的評測題，作為引入程式碼探索與寫作反模式規則的驗證基準。
   - 若決定微調 `skills/say-x/SKILL.md`，僅做最小文字增量（1–3 句），並以既有 `benchmarks/say-x/dev-v2/` 驗證既有 8 題不退化（特別監控 S02 尾段與 S04 範圍控制），不更動三段深度與顯式呼叫契約。
2. **P2 — 將架構批評與切面探索回饋至正確技能**
   - 針對 `ai-x`：評估新增按需載入的架構審查參考檔（借鏡六大架構面向、反行級雜訊與「允許空批評」原則），先確認採原創整理或附 MIT 授權聲明（遵守 `AGENTS.md` 的來源與再散佈規範）。
   - 針對 `crew-x`：評估在組合範例中補上「大型程式碼庫分切面探索 → 單一綜合者產出解釋（可套用 `say-x` 風格）→ 選擇性交 `ai-x` 做跨模型架構審查」的標準串接流程，讓原本想用 `/how` 處理超大型程式碼庫的需求，能在 `skill-x` 現有工具鏈內以跨平台、可控成本的方式達成。
3. **P3 — 上游追蹤門檻**
   - 因 `poteto/how` 自 2026-04-14 初始提交後無維護紀錄，現階段無須建立同步或相依；僅在其解除 Cursor／模型硬編碼並恢復積極維護時再重新評估。
