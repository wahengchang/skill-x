# 公開題與評分速查表

- **高難度寫作**。搜「估計困難」，再按領域或交付物找題。
- **中等編程**。搜「原標 Medium」，在 SkillsBench 的軟體工程題中按環境與產物挑選。
- **繁中教學**。搜「免程式」，挑「原生繁中」單選題或「需改繁中」的多步算術。

先按任務、輸入和預期產物縮小範圍，再查核原題、附件、版本、授權與評分依賴。無法核對的資訊標為待核。改編時記錄原題及變動；用原題測解說等新產物時，依新產物另訂評分規則。

| 任務／交付物 | 難度／語言／環境 | 去哪裡篩 | 代表題定位 | 評分方式 |
| --- | --- | --- | --- | --- |
| **長篇寫作／市場分析報告** | **估計困難**，需整合數據並提出策略。英文。 | [WritingBench 主檔][wb]以 `domain1=Finance & Business`、`domain2=Market Analysis` 查找。 | `index=104`（`89310bb`），面向投資者的長篇市場報告。 | 依同列 `checklist` 逐項評分。自動評審以 `index` 配 `response`，需評審服務。 [評分說明][wb-score] · [評分程式][wb-eval] |
| **編程、檔案或工具操作／可運作成品** | **原標 Medium**，英文、Docker。`data-to-d3` 用 Ubuntu 24.04 與 Chromium；`parallel-tfidf-search` 用 Python 3.12，題包配置 8 CPU。 | [SkillsBench Registry][sb]選 **Software Engineering → Medium**。可再選 Modality 或 Tags；要找不同產物時保留領域及難度，清除其他篩選。 | [v1.1][sb-release] 的 [`data-to-d3`][sb-d3]（D3 網頁）和 [`parallel-tfidf-search`][sb-tfidf]（平行搜尋程式）。 | 依題包的 `environment/Dockerfile`、`oracle/` 與各自的 `verifier/test.sh` 核對輸入與通過條件。[D3 環境][sb-d3-env] · [D3 測試][sb-d3-test] · [搜尋環境][sb-tfidf-env] · [搜尋測試][sb-tfidf-test]。v1.1 release 指定 BenchFlow `>=0.6.3,<0.7`；測試執行情況待核。 |
| **多步算術／數值答案與解說** | 未分級，上游定位為小學多步算術。英文、**需改繁中**、可**免程式**判分。 | [GSM8K 原檔][gsm]選 `grade_school_math/data/test.jsonl`。 | `3101c7d` 版 test 第 1 行（從 1 起算），鴨蛋售價與每日收入題。[上游 MIT 授權][gsm-license] | 用 `answer` 末行 `####` 後的數值手判。繁中改編保留數量、幣別和時間單位；若評逐步解說，參照推導另訂配分。 [資料格式][gsm-format] |
| **繁中專業單選／一個選項** | 原欄「初等考試」，**原生繁中**、**免程式**。 | [OpenTWBench sample viewer][tw]選 `default/test`，找 `subject=accounting-audit-law`、`exam_level=初等考試`。 | 以 `paper_id=111010-508-03` ＋ `q_no=13` 重查。即時 viewer 顯示 `row_id=0`，列號依版本，`qh` 可能重複。 [固定版本資料卡][tw-card] | 將 `question` 和 A–D 給受測者，保留 `answer` 給評審。可自行規定只回一個大寫字母並完全比對；如需評理由，另訂規則。 |
| **職場計畫或簡報／PDF** | 未分級，英文、需原題 PDF 附件。 | [GDPval viewer][gdp]選 `default/train`，依 `sector=Retail Trade`、`occupation=First-Line Supervisors of Retail Sales Workers` 找題。 | Black Friday 八週計畫與團隊簡報，`task_id=cecac8f9-8203-4ebd-ad49-54436a8c4171`。[來源快照 `11e7900`][gdp-version] | `prompt` 與 `reference_file_urls` 交給受測者。評審用 `rubric_pretty`／`rubric_json` 核對成品，保留原配分及必須條件；`deliverable_file_urls` 是評審參考。 |
| **格式與指令遵循／受約束的文字** | 未分級，英文，原判法需 Python 及套件依賴。 | [IFEval 原始題檔][ifeval]依 `instruction_id_list` 找條件，例如 `detectable_content:number_placeholders`。 | `26d8ccd` 版 `key=1005`，檢查求職履歷中的佔位符。 | 用原始 `prompt` 與 `response` 配對，以 [IFEval][ifeval-score] 的 `strict` 結果核對全部可驗證指令。內容品質另訂標準。 |
| **多步工具操作／內容計畫及資料檔** | 原欄 `complexity=standard`，英文、Harbor 容器。 | [Skill2Env Tasks][s2e]搜尋 `blog-calendar`；用題包的 `task.toml` 查任務類型、複雜度及驗證設定。 | 題集 1.0.1 Rev 2 的 [`task_blog-calendar_ft8z3gex/1`][s2e-task]（題包 1.0.0 Rev 1），修復編輯日曆，交四個 JSON 和一個 Markdown。 | 用 [`tests/test.sh`][s2e-test] 核對工作區產物，並查 [`tests/rubric.md`][s2e-rubric] 的必做、禁做與最佳實務。換題時確認驗證環境與評審模型等依賴。 |
| **試算表／完成的 XLSX 工作簿** | 未分級，英文、需試算表重算引擎。 | [SpreadsheetBench 2][ssb-doc] 的 Verified XLSX 選 `Template`、`Debugging` 或 `Financial_Model`。 | [Verified 封存檔 `639f0bb`][ssb-zip]，`Template/dataset.json` 的 `id=01_03`，零息債券報表範本。 | 依 `instruction` 提供 `spreadsheet_path`。用相同引擎重算作答與 `golden_response_path` 的參考工作簿，按 `answer_position` 比對儲存格。 [上游評測流程][ssb-doc] |

更多候選可從 [Inspect Evals][inspect] 或 [Harbor Hub][harbor] 找。未指定題目或題庫時，可依評測目標改編或自製。

[wb]: https://raw.githubusercontent.com/Tongyi-Zhiwen/WritingBench/89310bb7582e27846abdcabda8ae0d9dbfcb1dc6/benchmark_query/benchmark_all.jsonl
[wb-score]: https://github.com/Tongyi-Zhiwen/WritingBench/blob/89310bb7582e27846abdcabda8ae0d9dbfcb1dc6/README.md#-evaluation-framework
[wb-eval]: https://github.com/Tongyi-Zhiwen/WritingBench/blob/89310bb7582e27846abdcabda8ae0d9dbfcb1dc6/evaluate_benchmark.py
[sb]: https://www.skillsbench.ai/tasks
[sb-release]: https://github.com/benchflow-ai/skillsbench/releases/tag/v1.1
[sb-d3]: https://github.com/benchflow-ai/skillsbench/blob/v1.1/tasks/data-to-d3/task.md
[sb-d3-env]: https://github.com/benchflow-ai/skillsbench/blob/v1.1/tasks/data-to-d3/environment/Dockerfile
[sb-d3-test]: https://github.com/benchflow-ai/skillsbench/blob/v1.1/tasks/data-to-d3/verifier/test.sh
[sb-tfidf]: https://github.com/benchflow-ai/skillsbench/blob/v1.1/tasks/parallel-tfidf-search/task.md
[sb-tfidf-env]: https://github.com/benchflow-ai/skillsbench/blob/v1.1/tasks/parallel-tfidf-search/environment/Dockerfile
[sb-tfidf-test]: https://github.com/benchflow-ai/skillsbench/blob/v1.1/tasks/parallel-tfidf-search/verifier/test.sh
[gsm]: https://github.com/openai/grade-school-math/blob/3101c7d5072418e28b9008a6636bde82a006892c/grade_school_math/data/test.jsonl#L1
[gsm-format]: https://github.com/openai/grade-school-math/blob/3101c7d5072418e28b9008a6636bde82a006892c/README.md
[gsm-license]: https://github.com/openai/grade-school-math/blob/3101c7d5072418e28b9008a6636bde82a006892c/LICENSE
[tw]: https://huggingface.co/datasets/OpenTWBench/tw-exam-bench-sample/viewer/default/test?row=0
[tw-card]: https://huggingface.co/datasets/OpenTWBench/tw-exam-bench-sample/blob/593485807444af0098538103c884e86a792ec497/README.md
[gdp]: https://huggingface.co/datasets/openai/gdpval/viewer/default/train?row=94
[gdp-version]: https://huggingface.co/datasets/openai/gdpval/tree/11e7900cdcac61bc4daf59e65feb238acda98fbf
[ifeval]: https://github.com/google-research/google-research/blob/26d8ccdab6fec61b5c83ad6327ea8bda9e580288/instruction_following_eval/data/input_data.jsonl#L3
[ifeval-score]: https://github.com/google-research/google-research/blob/26d8ccdab6fec61b5c83ad6327ea8bda9e580288/instruction_following_eval/README.md#how-to-run
[s2e]: https://hub.harborframework.com/orgs/skill2env/datasets/skill2env/latest/tasks
[s2e-task]: https://hub.harborframework.com/orgs/skill2env/tasks/task_blog-calendar_ft8z3gex/1
[s2e-test]: https://hub.harborframework.com/api/tasks/skill2env/task_blog-calendar_ft8z3gex/1/files/tests/test.sh
[s2e-rubric]: https://hub.harborframework.com/api/tasks/skill2env/task_blog-calendar_ft8z3gex/1/files/tests/rubric.md
[ssb-doc]: https://github.com/RUCKBReasoning/SpreadsheetBench-2/blob/3f71185636520f659f1edf303bd1b4d5451bb46b/README.md
[ssb-zip]: https://huggingface.co/datasets/KAKA22/SpreadsheetBench-v2/blob/639f0bb8ddcc547cc35d40b8270458935cc8da64/spreadsheetbench-v2-verified.zip
[inspect]: https://ukgovernmentbeis.github.io/inspect_evals/
[harbor]: https://hub.harborframework.com/tasks
