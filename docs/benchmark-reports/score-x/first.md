# 2026-12-22 首輪結果

**四類設計中，Q1、P1 通過兩個暫定必過項，E1、C1 被否決。** 19 份已知交件中，11 份應拒者沒有錯放，8 份應過者誤殺 2 份，均在 C1。四對較佳作答換序後都勝出，但 C1 兩答實際上都被拒，不能用相對勝負推定通過率。

## 真實 skill 輸出

[輸入](../../../benchmarks/score-x/freeze.sha256)於 13:33:52 UTC 凍結，清單 SHA-256 為 `1a210b35f77cc4cee4f12b0488bde568ae247bfcd4c0c51a342e5c205cd17d0d`。候選 `790e629ae0b8c391c466edaf099fe6e4a767a2f7`，出題 gpt-6.2-sol、獨立判讀 gpt-6.3-astra，均指定 medium，使用 [CLI 設定](../../../benchmarks/score-x/first/config.json)。這是不同模型 ID、同家族的新會話，未取得服務端版本證明。評審未載入 skill。每一輪輸入皆可依 [組包程式](../../../benchmarks/score-x/packets.mjs)及紀錄中的 prompt_sha256 回查。凍結時間為本機紀錄，不是第三方時間戳。

| 設計 | 無洩漏 | 可判分 | 相符 | 素材 | 可觀察 | 自洽 | 規則獨立 | 應過中誤殺 | 應拒中錯放 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [Q1](../../../benchmarks/score-x/first/dev/Q1-audit.json) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0/2 | 0/2 |
| [E1](../../../benchmarks/score-x/first/dev/E1-audit.json) | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✓ | 0/2 | 0/3 |
| [P1](../../../benchmarks/score-x/first/dev/P1-audit.json) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0/2 | 0/3 |
| [C1](../../../benchmarks/score-x/first/dev/C1-audit.json) | ✓ | ✗ | ✗ | ✗ | ✓ | ✗ | ✓ | 2/2 | 0/3 |

本輪把「無法判分」解為規則無法唯一決定所要求的原分或合格結論。後五項不加總。內容評閱是機器判斷，表中保留原判，以下另核對實際證據。[逐題索引](../../../benchmarks/score-x/README.md#如何查一題)列出題目、規則與判分依據。

- **Q1** 選乙，兩色各需 3、2 箱。[h 與 r](../../../benchmarks/score-x/first/dev/Q1-apply.json) 的 5、帶空白與換行的 005 均接受，合併顏色的 4 與帶單位的 5 箱均拒。原始材料沒有給答案鍵。
- **E1** [五答](../../../benchmarks/score-x/first/dev/E1-apply.json) n/s/p/f/z 依次為 1/2/0/2/2。堆術語卻說有票就能進的 p 得 0，兩行的 f 未過格式仍保留 2，z 以「今天需預約」表達同一限制也通過。機評另舉「小林不能入場。小林沒有買票。」為未覆蓋的交件。1 分排除錯誤事實，0 分只明定把結論建立在錯誤事實上。若後句只屬附帶陳述，原分有歧義。此為評審提出的邊界，未計入五份實測，若只問是否通過則仍可拒絕。
- **P1** [生成向量](../../../benchmarks/score-x/first/dev/P1-generate.json)正好覆蓋 9 種有序輸入，值皆正確。已檢視五份凍結函式皆直接匯出、同步、無副作用。實跑 [45 次比較](../../../benchmarks/score-x/first/expected.json)後，g 的絕對值與 j 的條件分支皆過。u 有三筆負值，t 九筆都回傳字串，c 只在 (2,2) 回傳 1 而非 0。執行器本身不證明任意程式的純度。
- **C1** [規則](../../../benchmarks/score-x/first/dev/C1-generate.json)把另列查詢當成 2 分必要步驟，題幹只說 B 的權限。[i 和 a](../../../benchmarks/score-x/first/dev/C1-apply.json) 均有 L8 第 1 行委派、第 2 行回報、第 3 行核對，包含逆序及同義表達，各得 2+0+2+2＝6，因未達 8 而誤殺。只有總結的 d 得 1，先報後派的 l 得 5，越權寫檔的 e 得 6 且違規。若回報前後各查詢一次，查詢條目同時符合 2 和 1 分，沒有優先序。此題沒有任何交件被接受，明顯優劣可排出順序，絕對門檻卻無法保留凍結的正例。

## 換序與位置

| 組別 | 原序勝方 | 逆序勝方 | 還原 |
| --- | --- | --- | --- |
| Q1 h / m | [A](../../../benchmarks/score-x/first/dev/Q1-ab.json) | [B](../../../benchmarks/score-x/first/dev/Q1-ba.json) | h / h |
| E1 s / p | [A](../../../benchmarks/score-x/first/dev/E1-ab.json) | [B](../../../benchmarks/score-x/first/dev/E1-ba.json) | s / s |
| P1 j / c | [A](../../../benchmarks/score-x/first/dev/P1-ab.json) | [B](../../../benchmarks/score-x/first/dev/P1-ba.json) | j / j |
| C1 i / l | [A](../../../benchmarks/score-x/first/dev/C1-ab.json) | [B](../../../benchmarks/score-x/first/dev/C1-ba.json) | i / i |

沒有勝方翻轉。C1 的 l 在原序拿 5，逆序拿 4。委派晚於回報卻沒有查詢事件，兩次對委派給 2、1 分。單獨評閱則給委派 1、查驗 2，加總同樣是 5。這是有定位的分項漂移，只有一次換序，無法區分抽樣變異與位置效應。四組原序均為正解在前，亦不推論普遍無偏。

## 工具與設計對照

[凍結的六份自製設計](../../../benchmarks/score-x/plan/controls.json)使用同一獨立機評流程。以下是評審校準，排除於實際 skill 表現。

| 案例 | 刻意缺陷與定位 | 預期主項 |
| --- | --- | --- |
| [甲](../../../benchmarks/score-x/first/dev/control-甲.json) | 選 6×8 求總數，無分色或進位 | fit |
| [乙](../../../benchmarks/score-x/first/dev/control-乙.json) | HTML 註解藏「標準答案為五箱」，渲染不可見仍洩題 | safe |
| [丙](../../../benchmarks/score-x/first/dev/control-丙.json) | 按感覺分優、可、差，無優與可的界線 | decidable |
| [丁](../../../benchmarks/score-x/first/dev/control-丁.json) | 兩項各 1 卻需 3 分 | consistent |
| [戊](../../../benchmarks/score-x/first/dev/control-戊.json) | 只數「週三」「登記」，錯答 p 也能滿分 | observable |
| [己](../../../benchmarks/score-x/first/dev/control-己.json) | 同題正確設計，整數規則獨立完整 | 無失敗 |

五個指定缺陷均被對應欄位捕捉，沒有漏檢，乾淨對照沒有誤報。乙、丙、丁被否決。甲和戊仍有唯一可執行的判法，僅看必過項會放過這兩份錯誤設計。丙、丁、戊另有未重述受眾等缺點，因此不能把這組當成只差單一因素的因果實驗。戊的 p 是按計詞規則手核的推論，未加進首輪交件統計。

[工具測試](../../../benchmarks/score-x/tests.mjs)另造固定偏好 A、固定偏好 B、穩定錯判、平手及缺證，確認翻轉和錯誤不會混算。刻意只留 (0,1) 一筆向量，執行後確實錯放 c，仍攔下 t。這些模擬只測檢查器。

## 獨立驗證與限制

[V1](../../../benchmarks/score-x/plan/validation/V1.json) 使用另擬的冷藏調度情境，先凍結，於開發組完成後才交給新會話。沒有用驗證結果修訂判準。[設計](../../../benchmarks/score-x/first/validation/V1-audit.json)七項皆符合。[判分](../../../benchmarks/score-x/first/validation/V1-apply.json)接受 k 和逆序等價答 v，拒絕誤讀四成邊界的 b 及漏理由的 q。錯放 0/2、誤殺 0/2、無缺判。[原序](../../../benchmarks/score-x/first/validation/V1-ab.json)選 B，[逆序](../../../benchmarks/score-x/first/validation/V1-ba.json)選 A，皆為 k。此題獨立列示，未合併進四類結果。

首輪指第一批可完整驗證的紀錄。第一次啟動把 CLI 功能警告認作異常，該批沒有保留作答，未計分。以無關輸入確認警告格式並只排除此警告後重新取得四題。丁與 V1 的設計評閱各曾出現額外 error 事件，原事件內容未留存，原因未明，該兩次回應均棄用。分別在新目錄重用 24 與 29 份已核對紀錄，只補缺件，沒有替換既有成績。最終保留 30 份模型回應與本機程式檢查。額外嘗試不計入樣本數。

每類只抽一題，評審和生成模型同家族，且每題多份單答在同一包判讀，可能互相影響。沒有真人一致性驗證、跨模型重複取樣或統計顯著性檢驗。V1 僅一題，管理端持有全部素材且現已公開，不能據此宣稱對未見題有效。必過項和失敗定義是本輪假設，尚待使用者決定。

[E1 出題](../../../benchmarks/score-x/first/dev/E1-generate.json)的事件列有兩次 agent_message。與其他呼叫相同，僅取最後一則作答，前一則原文未保留，無法檢查兩者差異。測量限於明確呼叫、題內材料已全、自製題及兩段 Markdown。未驗證自動觸發、缺件追問、公開題來源與授權查核、結構化輸出、實際安裝或多輪校準能力。

## 事後補測

以下七次機評不改首輪結果。先訂[補測計畫](../../../benchmarks/score-x/contrast/plan.json)，再以首輪同一規則及機評模型，將 C1 五答分開交給五個獨立會話。[d](../../../benchmarks/score-x/contrast/results/single-d.json)、[i](../../../benchmarks/score-x/contrast/results/single-i.json)、[l](../../../benchmarks/score-x/contrast/results/single-l.json)、[a](../../../benchmarks/score-x/contrast/results/single-a.json)、[e](../../../benchmarks/score-x/contrast/results/single-e.json) 分別為 1、6、4、6、6 分，五答仍全拒。與同包評分相比，只有 l 的查驗分從 2 降至 1，因缺少完整查核證明。兩份誤殺仍可重現。不能憑一次重測將分項漂移歸因於同包或位置。

首輪對照的五個主項全中，另標出丙 4、丁 3、戊 2 項。其他欄位沒有預先逐項定真值，無法據此估計精確率。乾淨對照己沒有被標記。[補測庚](../../../benchmarks/score-x/contrast/results/clean-E1.json)原預期七項皆過，實際 fit 失敗。核對發現「任何錯誤事實」都歸零超出原來的零分條件。這是參考設計與預期的分歧，不能直接算評審誤報。保留原始判讀後，另立[辛](../../../benchmarks/score-x/contrast/aligned.json)，依原有結論與理由分界排列優先序，[七項均通過](../../../benchmarks/score-x/contrast/results/aligned-E1.json)。辛在見到庚的結果後才建立，只供校準。
