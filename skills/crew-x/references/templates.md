# 工作模板

依預期成果選擇工作方式，只讀所選或真正候選模板的詳細文件。模板決定角色與交付方式；共同交接規則見[派工與恢復協定](protocol.md)，推進條件見[控制結構](control-flow.md)。

## 選型索引

| 模板 | 適合的目標與交付 | 預設團隊 |
|---|---|---|
| [EXP](templates/exp.md) | 多名 worker 各自探索全題，交付原始獨立報告；不合併、評分或查漏 | 每份報告一名獨立 worker／session；未指定採 3 名 |
| [Arena](templates/arena.md) | 獨立候選經評選，選 base、嫁接優點並驗證成果 | W1、W2；Judge 依模板條件啟用 |
| [Spike](templates/spike.md) | 以小型實驗或最小 PoC 驗證可否證假設，交付證據與可行性判定 | W1 設計／判定、W2 驗證 |
| [Court](templates/court.md) | 指定 Court 或要求多個獨立 run 逐次驗證評分時，選用或組裝可驗收的最終成果 | N 個案例各跑 M 次（M 預設 2）；獨立評閱者逐次評分，需組裝時另派整合者 |
| [Roleplay](templates/roleplay.md) | 不同 Persona 實際操作 Web／CLI／API，交付結果、問題及操作證據 | Novice、Expert、動態選定的 Wildcard，共 3 名 |
| [table](templates/table.md) | 多位 worker 依序讀取同一串群聊、回應與查證，會後交付完整紀錄與主持人結論 | 主持 worker 1 名、發言 worker 3 名 |

一般模板的 W1、W2 代表兩名真實 worker；使用者指定優先，細節依所選模板。模型依主 skill 指向的專案政策與可用配置選擇，不在此維護具名候選。

Arena 比較獨立提案並選 base，Judge 依條件啟用；Court 必須讓各 run 實際完成同一任務，由獨立 Judge 逐次驗證評分，再決定採用或另派整合者。一般查驗、單次驗證或純探索不因此自動進入 Court。

## 組合與變形

可依任務組合模板或自訂階段。用[完整工作單](protocol.md#完整工作單)串起各段輸入／輸出、owner、前置條件、交接、必需／可選步驟與額度；每種控制結構只補其實際需要的條件。

組合名稱不自動授權新增角色、審查、整合或 Loop。EXP 原樣交付後，只有使用者另行要求，才以新流程與額度接續 Arena 等後處理；不自行把 EXP 改成評選或共識審查。其他模板的額外走查、驗證或迭代也須已列入工作單。

各階段的比較與整合 owner 按模板配置，不把所有工作套成雙角色迭代；共用[額度與計數](protocol.md#額度與計數)，不另設模板外的無限回合。
