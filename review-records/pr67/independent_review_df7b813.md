# ArchView360 PR #67 — Independent Review（delta 7357682..df7b813）

- reviewer: independent
- runtime: Claude Code subagent (fresh context)
- model: claude-opus-5-5
- repository / PR: airesearchagl-art/ArchView360 #67（Draft, open）
- reviewed head SHA: df7b8130219ff6d25af90fb46048f76ed7d70e8a
- base SHA: 8b7a0f84980f07928e5a0afbef4b2967cf9f4c13
- review coverage: chain: full@601cd0cd0489abdfbd990e408944933d3a58efe9 + delta@601cd0cd0489abdfbd990e408944933d3a58efe9..7357682080e38440b3306e0724afc9edb614a861 + delta@7357682080e38440b3306e0724afc9edb614a861..df7b8130219ff6d25af90fb46048f76ed7d70e8a
- 開始: 2026-12-21 00:55 UTC（`gh api .../pulls/67 --jq .head.sha` = df7b813…、state=open、draft=true、base.sha = 8b7a0f8…）
- head re-confirmed at the end: yes（2026-12-21 01:16 UTC、末尾「終了時確認」参照）
- review mode: adversarial、READ-ONLY（GitHub は GET のみ。作業は /tmp/pr67delta3/）

---

## Phase 1 — Fresh assessment

（コード・CI・先行の独立レビュー報告だけから記述。PR 本文と review-entry.md の「Follow-up 3」は、この節を書き終えるまで読んでいない）

### Q1. delta の範囲

- `git log --oneline 7357682..df7b813` = 1 commit（df7b813）。fetch で `7357682..df7b813` の fast-forward を確認（force push なし）。
- `git diff --stat 7357682 df7b813`:
  - `docs/handoffs/gltf-baked-walkthrough-b2/review-entry.md` +12/−2
  - `vendor/three-addons/THIRD-PARTY-NOTICES.md` +128/−7
  - `walkthrough-gltf/app.js` +2/−1
- vendor のコード（loaders / utils / libs/*.js / basis .wasm / LICENSE-three.txt）、vendor/three-addons/README.md（blob f824e72 で不変）、tests/、メインアプリ（index.html / script.js / viewer.html / style.css / vercel.json）は変更なし（`git diff --name-only 7357682 df7b813 -- vendor tests index.html script.js viewer.html style.css vercel.json` → NOTICES のみ）。
- → 先行レビュー（full@601cd0c、delta@7357682）の vendor upstream 一致・メインアプリ非影響の証跡はそのまま有効。

### Q2. `fetch(url, { redirect: 'error' })`

app.js:582–590:
```js
// redirect: 'error' — a same-site path that redirects elsewhere must not be followed.
fetch(url, { redirect: 'error' }).then((r) => { if (!r.ok) throw …; … })
  .catch((e) => { debug.error = String(e.message || e); showMessage(`読み込めませんでした: ${debug.error}`, true, 0); });
```
- 正しさ: Fetch 仕様で `redirect: 'error'` は、3xx（Location あり）を受けた時点で network error → `fetch()` の promise が TypeError で reject。既存の `.catch` がそれを受けてエラー文を表示する（`debug.error` に記録）。未処理 rejection にはならない。
- 同一 origin・リダイレクトなしの http(s) 取得は従来どおり（オプションはリダイレクト時の挙動だけを変える）。origin / scheme の判定（app.js:576–581）は不変で、判定に使った同じ `url` オブジェクトを渡している点も変わらない。
- 先行報告 R1（同一 origin のパスがサーバ側で他 origin へリダイレクトした場合に追従してしまう）は、これで閉じる。リダイレクト先への通信そのものが発生しない（追従しないため）。
- 回帰の検討:
  - テストの `?src=tests/fixtures/*.glb`、`/tests/fixtures/./tiny-room.glb` は静的ファイルを直接返すのでリダイレクトなし → 影響なし（CI で確認、Q4）。
  - vercel.json は `cleanUrls: true` / `trailingSlash: false` のみ。cleanUrls が 308 を返すのは `.html` 付きのパスで、`.glb` には及ばない。`?src=foo.html` のように HTML を指す場合だけリダイレクト→エラーになるが、もともと glb として読めないので実害なし。末尾スラッシュ付き `?src=dir/` もリダイレクト→エラーになるが同様。
  - Vercel Preview の認証（Deployment Protection）が切れているとき、従来はログイン画面へリダイレクト追従→HTML を glb として parse 失敗、今回からは fetch 段階でエラー。どちらもエラー表示で、挙動としてはむしろ明確になる。
  - 正規の使い道（テスト用・同一サイト内の相対パス）で、リダイレクトを前提にしたものは見当たらない。
- `node --check`（app.js を .mjs として）→ OK（Node v22）。
- ローカルでのブラウザ実行はしていない（この環境に Playwright 用ブラウザなし）。リダイレクト時の reject は仕様と CI に依拠。リダイレクトのケースを直接確かめるテストは追加されていない（後回し項目）。

### Q3. ライセンス本文の正確さ・完全性（独立に照合）

npm レジストリから tarball を取得し（各々新しい空ディレクトリ、/tmp/pr67delta3/dl_*）、LICENSE 系ファイルだけを展開。NOTICES の各コードブロックと比較（`python3 -I` の比較スクリプトは /tmp/pr67delta3/scripts/、空白正規化あり／なしの両方）:

| NOTICES の節 | 照合元 | 完全一致 |
|---|---|---|
| ktx-parse | npm `ktx-parse@1.1.0` `package/LICENSE` | ○（バイト一致、末尾改行のみ除く） |
| meshoptimizer | npm `meshoptimizer@1.2.0` `package/LICENSE.md` | ○ |
| zstddec (includes Zstandard) | npm `zstddec@0.1.0` `package/LICENSE`（MIT + `***` + Zstandard BSD） | ○ |
| Basis Universal — Apache License 2.0 | npm `typescript@5.6.3` `package/LICENSE.txt` | ○ |

- zstddec: MIT（Don McCurdy 2020）と Zstandard の BSD 3 条項（Yann Collet, Facebook）の両方を含み、LICENSE と一字一句同じ。先行指摘（BSD 側の欠落の恐れ）は解消。
- Apache 2.0: 1〜9 条と "END OF TERMS AND CONDITIONS" まで完全。TypeScript の LICENSE.txt は APPENDIX（適用方法の雛形）を含まない版で、NOTICES も同じく APPENDIX なし。APPENDIX は条件ではないので、ライセンス本文として完全。
  - 追加確認: Basis Universal の upstream（raw.githubusercontent.com）で、現行 master には NOTICE ファイルがある（Apache §4(d) の対象）が、タグ `1.16.4`、`v1_15_update2`、`v1_50_0_2`、`v1_60` には NOTICE が存在しない（404）。three@0.169.0（2024 年）の同梱トランスコーダはこれら以前の版に相当するので、同梱版について §4(d) の NOTICE 再掲義務は生じないと判断（推定。同梱 .js/.wasm に版番号がなく、厳密な版の特定はしていない）。`1.16.4` の LICENSE も具体的な著作権行を持たない（APPENDIX の `[yyyy] [name of copyright owner]` 雛形のみ）ので、NOTICES の表で「Basis Universal (Binomial LLC)」と upstream URL を示していれば帰属表示として十分。
  - 同梱 `basis_transcoder.js` には著作権コメントがない（grep で Binomial / copyright なし）。
- meshoptimizer の注記: 同梱 `libs/meshopt_decoder.module.js` の先頭は「This file is part of meshoptimizer library and is distributed under the terms of MIT License. / Copyright (C) 2016-2022, by Arseny Kapoulkine」。NOTICES 冒頭の説明文は「同梱デコーダ自体は "Copyright (C) 2016-2022, by Arseny Kapoulkine" を持ち、下の本文は写し元 npm パッケージの年範囲（2016-2026）のまま」と明記しており、事実と一致。先行 R3 の年表記の指摘は、注記で対応済み（本文を書き換えずに由来を明示する方法で、写しの正確さを保っている）。
- ktx-parse: 本文は 1.1.0 由来、同梱版との版差は説明文に記載あり（同じ作者・同じ MIT）。
- 表（File / Project / Licence）: ktx-parse=MIT、meshopt=MIT、zstddec=MIT/BSD-3-Clause、basis=Apache-2.0 — 正しい。three.js 本体は LICENSE-three.txt（先行レビューで upstream 一致済み）。
- 結論: ライセンス本文は正確かつ完全。先行 R3 は閉じた。

### Q4. CI（exact head）

- Phase 1 記述時点（00:55 UTC）: `commits/df7b813…/check-runs` → `Vercel Preview Comments` completed/success、`test`（id 156459045795）in_progress。最終結果は Phase 2 に記録。

### Q5. Risk Tier

- **Tier 2**。Tiering 文書の境界規則「security、privacy、credential、production、migration に触れる変更は LOW へ分類しない（自動的に Tier 2）」に該当: delta は `?src=` の取得経路（外部通信の制限＝security）を変更し、PR の merge は Vercel production へ配備される。delta 自体は小さい（コード 1 行＋文書）が、PR 全体の Tier は先行どおり Tier 2。

### Q6. Phase 1 時点の判断

- 修正必須: なし。
- 修正推奨: なし（新規）。先行 R1・R3 は閉じた。先行 R4（PR 本文の Quest ゲートの書き方）は PR 本文を読む Phase 2 で確認。
- 後回し: リダイレクト時のエラーを直接確かめる e2e テスト（tests/server.js に 302 を返す経路を足す等）。先行 R2（トランスコーダ許可の先頭一致、同一 origin 内のみ）。F5–F7、テスト用フック、壁衝突、Draco。
- Phase 1 暫定: CI `test` の完了待ち。完了・成功なら merge 可の見込み。

---

## Phase 2 — 作者側の説明を読んだ後

### CI（exact head、最終）

- `commits/df7b813…/check-runs`: `test`（id 156459045795、run 50703962637、head_sha = df7b813… 一致）**completed / success**（2026-12-21T00:55:02Z–01:15:27Z）。`Vercel Preview Comments` success。commit status: `Vercel` success（combined state = success）。
- ジョブログ（`actions/jobs/156459045795/logs`、799 行）: **`372 passed (19.9m)`**。✘・failed・flaky・retry の行なし。walkthrough-gltf.spec.js の 21 件すべて ✓（7357682 と同数。今回テスト追加なし）。
- `?src=tests/fixtures/*.glb` 系（plain / meshopt / KTX2+meshopt、`/tests/fixtures/./tiny-room.glb`）が `redirect: 'error'` 付きで通過 → 同一 origin・リダイレクトなしの取得に回帰なし（Q2 の判断を CI で裏付け）。

### 作者の説明（review-entry.md「Follow-up 3」、PR 本文）との照合

- R1 → 「Fixed. `redirect: 'error'`。e2e テストなし（テストサーバにリダイレクト経路がない）」— コードと一致。テストがない点も作者が明記しており、Phase 1 の「後回し」と同じ認識。
- R3 → zstddec 全文（MIT＋Zstandard BSD、npm zstddec 0.1.0 由来）、Apache 2.0 全文（npm typescript 5.6.3 の LICENSE.txt 由来）、meshopt 年表記の注記 — Phase 1 で独立に取得した upstream と完全一致を確認済み。作者の説明どおり。
- R4 → review-entry と PR 本文 Checks の両方で「Quest 3 Human Gate は 601cd0c の挙動について。Follow-up 2・3 は Quest 3 未確認」と明記。先行 R4 は閉じた。作者は「F2（ローダーの URL 処理）が全読み込み経路にかかるので、この head で ETC1S の 1 フロアだけ Quest 3 で短く確認することを推奨」と書いており、本レビューも同意（下記 推奨 R5、ブロッキングではない）。
- Phase 1 から変わった点: CI が確定（success, 372 passed）。新たな修正必須・修正推奨（コード）はなし。PR 本文に小さな古い記述が 1 点（下記 R6）。

---

## 総評

delta（7357682..df7b813）は、先行独立レビューの推奨 R1・R3・R4 への対応だけに限定されている。コードの変更は `walkthrough-gltf/app.js` の `?src=` 取得に `{ redirect: 'error' }` を足した 1 行（＋コメント 1 行）で、同一 origin のパスが他ホストへリダイレクトされた場合も追従しなくなり、先行 R1 は閉じた。リダイレクト時は fetch が reject し、既存の catch がエラー文を出す。正規の同一 origin 取得は CI（372 passed）で回帰なし。THIRD-PARTY-NOTICES.md のライセンス本文 4 件は、npm から独立に取得した LICENSE とバイト単位で一致し、正確かつ完全（R3 閉）。Quest 3 ゲートの範囲の書き方も正確になった（R4 閉）。vendor のコード、テスト、メインアプリは不変。

## 修正必須

- なし。

## 修正推奨（非ブロッキング）

- **R5（人の確認、merge 前を推奨）**: Quest 3 実機確認は 601cd0c の挙動まで。Follow-up 2（F2 の LoadingManager、F1/F4 の変更）と Follow-up 3 は実機未確認。KTX2 トランスコーダの取得（F2 の許可リストを通る経路）は CI の KTX2+meshopt テストで通っているが、Quest 3 のブラウザでの確認はない。merge で本番配備される前に、ETC1S の 1 フロア glb を Quest 3 で開いて表示・歩行・階切替が 601cd0c と同じであることを短く確認するのが望ましい（作者も同じ推奨）。
- **R6（文書）**: PR 本文 Checks の「Head df7b813…: … CI: pending.」は古くなった。`test` success（run 50703962637、372 passed）に更新するとよい。

## 後回し

- `redirect: 'error'` を直接確かめる e2e テスト（tests/server.js に 302 を返す経路を足す等）。
- 先行 R2: トランスコーダ許可が文字列の先頭一致（同一 origin 内のみ、第三者ホストへは出ない）。
- F5–F7、本番に残るテスト用フック（`window.__gw.sim` 等）、壁衝突、Draco。
- Basis Universal の upstream master には現在 NOTICE ファイルがある（Apache §4(d)）。同梱版の時期のタグには存在しないので今回は不要と判断したが、将来 three / トランスコーダを更新するときは NOTICE の有無を再確認すること。

## Risk Tier

- **Tier 2**（security：URL 駆動の取得経路の変更／production：merge で Vercel 本番へ配備）。Tiering 文書の「security・production に触れる変更は自動的に Tier 2」による。PR 全体の Tier も先行どおり Tier 2。

## 結論

merge を止める項目はこの head にない。CI は exact head で success（372 passed）、修正必須なし。merge（＝本番配備）の判断はオーナー（人）が行う。R5（この head での Quest 3 短時間確認）は merge 前に行うことを推奨するが、ブロッキングとはしない。

conclusion: merge可 (repository airesearchagl-art/ArchView360, PR #67, head df7b8130219ff6d25af90fb46048f76ed7d70e8a)

## 終了時確認

- 2026-12-21 01:16 UTC: `gh api repos/airesearchagl-art/ArchView360/pulls/67 --jq .head.sha` = df7b8130219ff6d25af90fb46048f76ed7d70e8a（開始時と同一）、state=open、draft=true、mergeable_state=clean。
- GitHub への書き込みなし。/home/claude/archview360 は fetch のみ（作業ツリー無変更）。作業ファイルは /tmp/pr67delta3/。
