# PR #67 修正依頼 001（独立レビュー head 601cd0c の結果から）

- 依頼元: 雷神（Claude Duet のスレッド。窓口・取り次ぎ役。レビュー担当ではない）
- 対象: airesearchagl-art/ArchView360 PR #67、branch `feature/gltf-baked-walkthrough`、レビュー対象 head `601cd0cd0489abdfbd990e408944933d3a58efe9`
- 根拠: S.K.さんが、PR #67 を独立レビューを通して本番へ入れる順で進めることに同意（2026-12-20 17:38 UTC）
- レビュー結果原本: [independent-review-601cd0c.md](independent-review-601cd0c.md)（fresh-context の別セッション、反証レビュー）

このファイルと independent-review-601cd0c.md は、PR #67 の head を動かさないよう、別ブランチ `handoff/pr67-independent-review-601cd0c` に置いています。PR #67 のブランチへ取り込むときは、この2ファイルを `git checkout origin/handoff/pr67-independent-review-601cd0c -- docs/handoffs/gltf-baked-walkthrough-b2/` で持ち込んでください。

## 修正必須

**F1 `?src=` の同一オリジン制限が迂回できる**（walkthrough-gltf/app.js:545–557 `loadFromQuery`）
- `/\evil.test/a.glb`、`\\evil.test/a.glb`、`\t//evil.test/a.glb`、`/\t/evil.test/a.glb`、` //evil.test/a.glb` が今のガードを通り、`new URL(src, location.href)` で `https://evil.test/a.glb` になる。
- 直し方: `const u = new URL(src, location.href); if (u.origin !== location.origin) { 拒否 }` で判定し、fetch には `u` を使う。
- `tests/e2e/walkthrough-gltf.spec.js` に、上の迂回ケースで外部ホストへリクエストが出ないテストを追加。

## 修正推奨（今回あわせて入れる）

1. F3: `disposeModel()`（app.js:119–133）で `unlitCache`（app.js:137）も clear。
2. F4: `startFromHash()`（app.js:337、呼び出し 518）の `decodeURIComponent` を try で囲み、壊れたハッシュ（例 `%E0%A4%A`）で読み込み自体が失敗しないようにする。空要素・非有限値は無視。
3. F2: `gltfLoader.manager.setURLModifier` 等で、glb 内の `data:` / `blob:` 以外の URI を取りに行かない。
4. CI に「1ファイルずつ足して階が増える」経路（app.js:438–443。Quest で実際に使う経路）のテストを追加。
5. `vendor/three-addons/` に ktx-parse / zstddec（MIT）と Basis transcoder（Apache-2.0）のライセンス本文（または upstream の所在）を置く。
6. PR 本文・docs を現状に合わせる: Quest 3 Human Gate は S.K.さんが確認済み（右スティック回転後の前進方向、目線 1.5 m、階段 OK。ベンチに当たっても高さ保持は今は可。Quest のファイル選択は複数選択できず、1本ずつ追加で階が切り替わる）。Quest 向け手順は「1本ずつ選ぶ」を主に。

## 後回し（今回は入れない）

F5 VR 中の常時 10 Hz メッシュ raycast、F6 保存開始位置の y/z/yaw 検証、F7 の細かな挙動、`window.__gw.sim` の本番での扱い、壁の当たり判定、Draco。review-entry.md に「後回し」として残す。

## Risk Tier

独立レビューは **Tier 2** と判定（merge＝本番デプロイ、利用者ファイルを扱う入力面と「送らない」というプライバシー境界、URL 駆動の取得経路、第三者 wasm の本番投入。DevVault_Review_Depth_Tiering「Tier判定の境界」）。review-entry.md と PR 本文の Risk Tier 欄を Tier 2 に直し、理由を書く。

## 守ること

- Draft のまま。merge・Ready 化・force push・branch 削除はしない。
- PR #66 には触らない。本体アプリ（index.html / script.js / viewer.html / style.css / vercel.json / 既存 vendor）は変えない。
- `G:\Claude_MCP\3dgs\bake\` 配下は上書き・削除しない。Vault / Notion は更新しない。
- 各指摘への対応（直した／後回し）を review-entry.md の「Follow-up 2」に書き、この2ファイルも PR #67 のブランチへ取り込む。
- C0 local check（walkthrough-gltf.spec.js、`node --check`）→ push（force なし）→ CI と Vercel preview を待つ。

## 完了時に会話へ残すこと

新しい head の 40 桁 SHA、コミット、CI の結果（run id と件数）、各指摘への対応、Vercel preview が更新されたか。直した版はこちらで改めて独立レビューします。
