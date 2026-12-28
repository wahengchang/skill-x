---
name: handoff
hide: true
disable-model-invocation: true
description: 將目前對話整理成精簡、可攜帶的交接文件，供新 Session、其他工具或同事無痛接續。
---

# Handoff

將目前脈絡整理成精簡的交接 Markdown，讓下一個 Agent 或同事讀完即可開工，無須重述背景。

## 適用時機

- 換 Harness（Codex ↔ Claude ↔ OpenCode）。
- 換目錄或 Repo。
- 交接給同事或其他 Agent。
- 長任務中途分叉出獨立支線。

同工具、同目錄結束一般階段時，優先用原生 Continue／Clear／Compact。

## 存放位置

- 預設寫入系統暫存目錄（`$TMPDIR`，否則 `/tmp`；Windows 為 `%TEMP%`），檔名 `handoff-<slug>-<YYYYMMDD-HHMM>.md`，回傳完整路徑，不污染工作區。
- 若預期跨時段、重開機或跨環境（如暫存可能被清），由使用者決定改存指定持久位置（如 Issue、Artifact 或指定目錄）。

## 必填 5 要素與安全規則

1. **產出時間與查核警示**：開頭註明日期時間（含時區），並明寫：「本文件所有敘述反映產出當下狀態，行動前務必重新查核 branch、PR、Issue、工作樹與執行現況」。
2. **原始目標與非目標**：含使用者傳入的參數或下一場聚焦目標。
3. **已確認決策**：寫明為何這麼決定與依據來源，區分已驗證事實與待驗證假設；交接文件不構成新授權。
4. **當前進度與外部指標**：以檔案路徑、commit SHA、PR／Issue URL 或規格書路徑引用，不重複貼上已在外部 Artifact 中的 diff 或 spec 全文。
5. **重要限制、建議技能（Suggested Skills）與明確下一步**：列出下一個 Agent 應呼叫的 Skill；嚴格脫敏，絕不寫入 API key、密碼、token 或個人敏感資料。

## 篇幅原則

目標 ≤ 3 KB，只留開工必備的決策、指標與下一步。
