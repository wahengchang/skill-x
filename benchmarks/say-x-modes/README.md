# say-x 三種深度

測試實際用法：先呼叫 `$say-x light`、`medium` 或 `heavy`，也可以指定只解釋其中一部分，後面接一段長背景。完整提示詞是 `question`、空一行、`source`。題號的字母是深度，數字相同就是同一個問題，例如 L2、M2、H2。

| 編號 | 背景來源 | 授權 | 改動 |
| --- | --- | --- | --- |
| 1、2 | [OWASP Session Management Cheat Sheet，版本 c9664b7](https://github.com/OWASP/CheatSheetSeries/blob/c9664b70a51ebd072ce615cd9beafe992889fe08/cheatsheets/Session_Management_Cheat_Sheet.md) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)，節錄後的背景沿用相同授權 | 節錄十節的部分段落，去除連結和少數句子 |

作答規則：用繁體中文回答；圖只用時序圖、資料流圖、狀態圖、判斷流程圖；light 最多 1 張，medium 和 heavy 最多 2 張。

題目與背景在 `cases/dev.yaml`，答案在 `answers/`。用 `$bench-review 開啟 say-x-modes` 修改和定稿。答案由 AI 起草，定稿前不作為評測依據。
