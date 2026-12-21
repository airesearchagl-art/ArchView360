# ArchView360 PR #67 — Independent Review（head 601cd0c）

- reviewer: independent
- runtime: Claude Code subagent (fresh context)
- repository / PR: airesearchagl-art/ArchView360 #67（Draft, open）
- reviewed head SHA: 601cd0cd0489abdfbd990e408944933d3a58efe9
- base SHA (merge base = origin/main): 8b7a0f84980f07928e5a0afbef4b2967cf9f4c13
- 開始: 2026-12-20 17:41 UTC（`gh api .../pulls/67 --jq .head.sha` = 601cd0c… を確認）
- head re-confirmed at the end: yes（2026-12-20 17:44 UTC、`.head.sha` = 601cd0cd0489abdfbd990e408944933d3a58efe9、draft=true、mergeable_state=clean）
- review mode: adversarial（反証）。READ-ONLY（GitHub GETのみ、作業は /tmp/pr67review/ で実施）

---

## Phase 1 — Fresh assessment

（PR本文と docs/handoffs/gltf-baked-walkthrough-b2/review-entry.md は未読の状態で記述）

### 総評

新ページ（walkthrough-gltf.html + walkthrough-gltf/app.js）は既存アプリから完全に分離されており、vendor 追加分は upstream three@0.169.0 とバイト一致を確認できた。CI（exact head）も 362 件すべて通過。数学（スナップ回転の目中心ピボット、視線方向の前進、目の高さ合わせ、段差追従）はコード上も正しい。
一方で、**`?src=` の「同じサイト内の相対パスだけ」というガードが WHATWG URL の正規化で迂回でき、本番ドメインのページに外部ホストの glb を読ませられる**（実験で確認）。merge＝本番デプロイなので、ここは1行級の修正で塞いでから入れるべきと判断する。他はメモリ保持・入力の頑健性・性能の推奨事項。

### Q1. 既存メインアプリへの影響

- 変更された既存ファイルは2つだけ（`git diff --name-only origin/main...origin/pr67`）:
  - `README.md`: 節を1つ追加（文書のみ）。
  - `tests/server.js`: MIME表に `.wasm` `.glb` を追加（テスト用サーバのみ。本番 Vercel には無関係）。
- `index.html` / `script.js` / `viewer.html` / `style.css` / `vercel.json` / `vendor/three.module.min.js` は無変更。メインアプリから新ページへの参照もない（grep で 0 件）。
- localStorage: 新ページのキーは `gw-start:<name>:<size>`（app.js:515）。メインアプリは固定キー（LS_COMPARE_SETS, FM_LS_KEY, `archview360.floormapHeight`）を個別に読むだけで、全キーの列挙や clear はしていない（script.js:2996, 8220–8289）→ 衝突・干渉なし。
- 結論: 既存アプリの挙動変更なし。本番には新しい公開ルート `/walkthrough-gltf` と `/vendor/three-addons/*` が増える（cleanUrls=true）。

### Q2. vendor/three-addons は upstream の無改変コピーか → **一致（検証済み）**

- `npm pack three@0.169.0` を取得。tarball の SHA-1 `4a62114988ad9728d73526d1f1de6760c56b4adc`、sha512 `Ed906MA3…qUv0w==` が npm registry の `dist.shasum` / `dist.integrity` と一致。
- 9ファイル（GLTFLoader / KTX2Loader / BufferGeometryUtils / WorkerPool / ktx-parse / meshopt_decoder / zstddec / basis_transcoder.js / .wasm）の SHA-256 が `package/examples/jsm/` と全件 MATCH。`LICENSE-three.txt` は `package/LICENSE` と cmp 一致。
- vendor/three-addons/README.md 記載のハッシュもすべて実測値と一致。
- `vendor/three.module.min.js`（既存・main と同一）は REVISION "169" → アドオンと同版。
- 注意（推奨・非ブロッキング）: ktx-parse / zstddec（MIT）は著作権表示なしの minified、basis_transcoder（Apache-2.0）は LICENSE/NOTICE 本文が同梱されていない。upstream の three パッケージと同じ形ではあるが、README の表に license 名を書くだけでなく本文（または upstream の所在）を置く方が無難。

### Q3. 端末外への送信・外部リソース・eval/worker/wasm

- app.js / html に外部ホストURL、sendBeacon、XHR、WebSocket、innerHTML、eval/new Function はなし（grep）。ファイル名・エラー文は textContent / canvas fillText / title 属性にのみ入る → XSS なし。
- ファイル内容を送る経路はなし。ユーザーファイルは `File.arrayBuffer()` → `GLTFLoader.parse` のみ（app.js:470–471, 509）。
- Worker / wasm: KTX2Loader が自身の関数を `toString()` して Blob URL の Worker を作る（KTX2Loader.js:191–209）、zstddec は埋め込み base64 の wasm、basis transcoder は同一オリジンから読み込み。いずれも upstream 標準の動作で、外部入力を eval するものではない。現状 vercel.json に CSP はないので動作に支障なし（将来 CSP を入れるなら `worker-src blob:` と `'wasm-unsafe-eval'` が必要になる点は注意）。

**[F1] `?src=` の同一オリジン制限が迂回できる（確認済み）** — app.js:545–557
- ガードは `^scheme:` / `startsWith('//')` / `includes('..')` の文字列判定のみで、その後 `fetch(new URL(src, location.href))`。
- WHATWG URL は特殊スキームで `\` を `/` として扱い、先頭の空白・制御文字を除去し、タブ/改行を削除する。Node 22 の URL（同仕様）で再現:
  ```
  "/\\evil.test/a.glb"   blocked=false -> https://evil.test/a.glb crossOrigin=true
  "\\\\evil.test/a.glb"  blocked=false -> https://evil.test/a.glb crossOrigin=true
  "\t//evil.test/a.glb"  blocked=false -> https://evil.test/a.glb crossOrigin=true
  "/\t/evil.test/a.glb"  blocked=false -> https://evil.test/a.glb crossOrigin=true
  " //evil.test/a.glb"   blocked=false -> https://evil.test/a.glb crossOrigin=true
  ```
  `URLSearchParams('?src=%2F%5Cevil.test%2Fa.glb').get('src')` → `/\evil.test/a.glb`（クエリで渡せる）。
- 影響: 細工したリンク（`…/walkthrough-gltf?src=%2F%5Cattacker.example%2Fx.glb`）を開かせると、本番ドメインのページが外部ホストへリクエストし（CORS を許可したサーバなら）その glb を表示する。ユーザーファイルの流出はないが、「同じサイト内だけ」「外部に送らない」という主張と食い違い、本番ドメイン上での内容すり替え・閲覧者のIP/UA が外部へ届く。テスト（spec:84）は `https://example.com/a.glb` の素直なケースしか見ていない。
- 修正案: `const u = new URL(src, location.href); if (u.origin !== location.origin) { …拒否… }`（または `?src` をテスト時のみ有効にする）。＋迂回ケースのテスト追加。

**[F2] glb の JSON 内に絶対 URL があると外部へ取りに行く** — 推奨
- `gltfLoader.parse(buf, '', …)`（app.js:509）。three r169 `LoaderUtils.resolveURL` は `^(https?:)?//` の URI をそのまま返す（src/loaders/LoaderUtils.js）ので、`buffers[].uri` / `images[].uri` に `https://…` がある glb を開くと外部へ GET が出る。自分で焼いたファイルなら起きないが、第三者から受け取った glb ではビーコンになり得る。
- 修正案: `gltfLoader.manager.setURLModifier()` で data:/blob: 以外を拒否する、または parse 前に JSON の uri を検査して警告。

### Q4. app.js の正しさ

確認できた正しい点（コードで追跡）:
- スナップ回転は目の位置を中心に rig を回す（app.js:875–879）。新 head = R(θ)(rig−head)+head + R(θ)R_rig·local = head で、目が滑らないことを代数的に確認。右スティック右 → 角度負（時計回り）＝右回転で正しい。
- 左スティック前進は `viewYaw()`（rig の回転 × ヘッドセットの回転の YXZ の y、app.js:355–358）を使う → 180° 回転後も「見ている方向」に進む。forward (−sin, 0, −cos)、right (cos, 0, −sin) の符号も正しい。
- 目の高さ: `lift.y = 1.5 − head.y`（キャリブ 10 フレーム）→ その後 3 s の指数追従（app.js:836–838）。three r169 の WebXRManager は render 時に user camera へ親（lift）基準の姿勢を decompose するので、`camera.position` は1フレーム遅れの頭の位置で、意図通り。
- 段差追従: 現在床 ±0.30 m の上向き面のうち最も高いもの、無ければ高さ保持（app.js:365–371）。移動は 0.1 m ごとに判定（walk）。0.5 m のベンチには乗らない。
- `applyPose` は XR 時に頭のヨーを差し引いて開始向きを合わせ、頭の xz が開始点に来るよう rig を補正（app.js:387–402）。
- 不正ファイル: 0 バイト・非 glTF・Draco 必須など、GLTFLoader 内の同期例外も Promise executor 内なので reject になり、catch（app.js:526–533）で表示される。クラッシュ経路は見つからなかった。

**[F3] 階切替時に前の階のテクスチャ（CPU 側データ）が解放されない期間がある** — 推奨（Quest 3 のメモリ）
- `disposeModel()`（app.js:119–133）は GPU 側を dispose するが `unlitCache`（app.js:137）を clear しない。clear されるのは次の `prepareModel()` 冒頭（app.js:162）＝次の階の parse が終わった後。
- そのため、次の階を parse している最中も、前の階の src/dst マテリアルとそのテクスチャ（KTX2 の mipmaps 配列、PNG の ImageBitmap 等）が Map から到達可能で GC されない。ピーク = 前の階のテクスチャ + 次の階のファイル + 次の階のテクスチャ。さらに次の階の読み込みが失敗した場合は、前の階の分を次に成功するまで保持し続ける。
- 修正案: `disposeModel()` 内で `unlitCache.clear()`。dispose 漏れ（src 側の normalMap 等は GPU 未転送なので実害は小）も併せて見直すとよい。
- 実機では 40–51 MB の3階分の切替が動いたと聞いているが、メモリ計測はしていない（未検証）。

**[F4] `#start=` の不正なパーセント表記で、ファイル自体が読めなくなる** — 推奨
- `decodeURIComponent(m[1])`（app.js:337）は `%E0%A4%A` 等で URIError を投げる。呼び出しは `loadArrayBuffer` の try 内（app.js:518）なので、ハッシュが壊れているだけで「読み込めませんでした: URI malformed」となりモデルが表示されない（Node で URIError を確認）。
- ついでに `#start=,,` は `Number('')=0` で (0,0,0) として受理される。`1e308` のような巨大値も受理。
- 修正案: try で囲んで無効なら無視、空要素を拒否、値域を model の bbox 付近に制限。

**[F5] VR 中、右コントローラーがある限り常に 10 Hz で全床メッシュへレイキャスト** — 推奨（性能、未計測）
- app.js:884–893。トリガーを引いていなくても、パネルを指していなければ毎 0.1 s に `raycaster.intersectObjects(floorMeshes)` を実行。three の Mesh.raycast は BVH なしで、バウンディング球に当たったメッシュの全三角形を走査する。1 階 25–35 万三角形規模だと Quest 3 で 1 回あたり数〜数十 ms の可能性があり、72 Hz の約 7 フレームに 1 回のフレーム落ちになり得る（未計測、開示済みの既知ギャップと同じ）。
- 修正案: 既にある floorIndex（xz グリッド）を使ったレイ・マーチ、またはトリガー半押し中だけ照準、あるいは three-mesh-bvh 相当。最低限、Quest 3 で計測値を残す。

**[F6] 保存済み開始位置の検証が x だけ** — 後回し可
- `saved && Number.isFinite(saved.x)`（app.js:519）。y/z/yaw は未検証。値は自分で書いたものなので実害は小。

**[F7] 小さな挙動上の注意** — 後回し可
- `#start=` はファイルが1つのときだけ適用（useHash = floors.length === 1、app.js:471）。1F を単独で開いた後に 2F を足して 1F に戻ると、同じ 1F でもハッシュが効かなくなる（ドキュメントの記載どおりだが分かりにくい）。
- `floorStatus` はモデル切替時にリセットされない（床インデックスが作れないモデルでは前の値が残る）。
- 透明判定は `transparent && opacity < 0.99`（app.js:175）。テクスチャのアルファで抜くガラス（opacity 1）は「不透明」扱いで床判定・テレポート対象になる。
- `EXT_mesh_gpu_instancing`（InstancedMesh）は床インデックスでインスタンス行列を無視する。gltfpack の既定では出ないので低リスク。
- 床インデックスは巨大三角形が多いと items が最大 16M 要素（64 MB）まで許容される（app.js:247）。極端なモデルでのメモリ上限として注意。
- `window.__gw.sim` などテスト用フックが本番にも載る。セキュリティ上の問題はないが、本番では隠すことも検討。

### Q5. テストと CI

- exact head の check-runs: `test` = completed/success（job 156279548037、15:56:35–16:11:07Z）、`Vercel Preview Comments` = success、commit status `Vercel` = success。
- ジョブログ: `362 passed (14.1m)`。新 spec の 11 件（#352–#362）がすべて ✓。
- `node --check`: app.js / spec / fixture 生成スクリプト / vendor の全 .js → すべて OK（Node v22.24.0）。
- fixture: `make-gltf-fixtures.js` で tiny-room.glb を再生成し SHA-256 一致（061ea43c…）。meshopt / KTX2 版は gltfpack 製（generator 記録あり）で、JSON に外部 uri なし。
- テストが確かめていること: 3 形式の読み込み、unlit 変換数、自動開始位置、W で前進、複数ファイルでの階切替と目の高さ 1.5 m、0.2 m 蹴上げの昇降、0.5 m ベンチ不登攀、床なしで高さ保持、（シミュレーションの）スナップ回転後の前進方向、着座でも目 1.5 m、パネルでの階切替。主張の中心部分はカバーされている。
- カバーされていない点:
  - **1 ファイルずつ足す経路**（`setFloorFiles` の単一ファイル分岐、app.js:438–443）— 実機で実際に使っている経路なのに CI では未テスト。
  - `?src` の迂回ケース（F1）、`#start=` の異常値（F4）、壊れたファイルのエラー表示、テレポート、開始位置の保存、階切替時のメモリ解放。
  - シミュレーションは xrStep を直接呼ぶ。実 WebXR の頭姿勢更新タイミング（render 内）とは違う点は既知。
- Playwright のローカル実行: **できなかった**（Chrome for Testing のダウンロードがこの環境で失敗）。CI 結果に依拠。
- tests/server.js の MIME 追加は妥当（テストサーバのみ）。

### Q6. Risk Tier → **Tier 2**

理由:
- merge が Vercel 本番デプロイに直結し、本番に新しい公開ルートを追加する（production）。
- 利用者のローカルファイル（設計データ）を受け取って解析する新しい入力面で、「端末の中だけで処理、どこにも送らない」というプライバシー境界を主張している。さらに URL パラメータで任意取得を起こす経路（`?src`）を持ち、そのガードが迂回できる（F1）＝ security/privacy に触れる。
- 第三者のバイナリ（wasm）と Worker 生成コードを新たに本番へ取り込む（サプライチェーン）。
- Vault の分類規則（DevVault_Review_Depth_Tiering.md「Tier判定の境界」）: security・privacy・production に触れる変更は自動的に Tier 2、また Tier 1/2 で迷う場合は高い方。作者の Tier 1 自己申告は採らない。

### Phase 1 結論（暫定）

blocking issues: 1
1. F1 — `?src=` の同一オリジン制限を `URL.origin` 比較に直し、迂回ケースのテストを足す。

INCONCLUSIVE items:
- Playwright のローカル再現（環境の制約で未実行。CI の exact head 結果で代替）。
- F3（メモリ）・F5（レイキャスト負荷）の Quest 3 実測値（コード上の推論のみ）。

---

## Phase 2 — Final judgment

（Phase 1 を書き終えた後に PR 本文と review-entry.md を読んで追記）

### 追加の文脈で変わったこと / 変わらなかったこと

| Phase 1 の指摘 | 変化 | 理由 |
|---|---|---|
| F1 `?src` ガード迂回 | **維持（修正必須の根拠が強まった）** | review-entry の Contract「Must not change」に「No network calls to third-party hosts. The model is read only from a local file or a same-origin relative `?src=`」、Review point 2 に「only same-origin relative paths」とある。作者自身の契約に反する挙動が実験で再現できるので、契約違反として扱う。 |
| F2 glb 内の絶対 URL | 維持（推奨） | 同じ Contract「No network calls to third-party hosts」の精神には反するが、利用者自身のファイルが前提なので merge を止めるほどではない。 |
| F3 unlitCache による前の階の保持 | 維持（推奨）。影響の見積りは下げた | 本文の実測「GC 後の JS heap 813 / 565 / 565 / 814 MB（1F→2F→3F→1F）」で、切替後の定常状態では前の階が解放されていることが分かった。指摘は「次の階の parse 中のピーク」と「読み込み失敗後に保持が続く」点に限定される。 |
| F4 `#start=` の URIError | 変化なし（推奨） | 文脈に関係する記述なし。 |
| F5 常時 10 Hz レイキャスト | 変化なし（推奨） | 本文・review-entry とも「not measured on Quest 3」と開示済みの既知ギャップ。実機で歩けたという事実はあるが、計測値はない。 |
| F6/F7 | 変化なし（後回し可） | — |
| Tier 判定 | **Tier 2 を維持**（作者は Tier 1） | 作者の理由は「新しい独立ページ＋無改変 vendor、本体は無変更」。本体無変更は確認したが、Tier はそれだけで決まらない。本番デプロイ直結、利用者ファイルを扱う新しい入力面と「送らない」というプライバシー境界、URL パラメータ駆動の取得（そのガードの欠陥＝F1）、第三者 wasm の本番投入、の点で security/privacy/production に触れる。Vault の規則では自動的に Tier 2、迷う場合も高い方。 |

その他、文脈との照合で気づいた点:
- PR 本文の「Quest 3 Human Gate: not done for follow-up 1」「Do not merge before the Quest 3 gate」は古い。開示資料では、オーナーが exact head 相当の挙動を Quest 3 で確認済み（向き・目の高さ・階段・1 ファイルずつ足しての階切替）。merge 前に本文を更新しておくのが望ましい（推奨）。
- 本文は「multi-select」と「one at a time」の両方を案内している。Quest のファイル選択は複数選択できないと判明したので、doc / 本文の Quest 向け手順は「1 つずつ選ぶ」を主にした方がよい（推奨）。同時に、実機で使う経路（単一ファイル追加、app.js:438–443）が CI 未テストである点（Phase 1 Q5）の重みが上がる。
- 本文の「external `?src=` refused with no request made」は `https://` の素直なケースだけで、F1 の迂回を含まない。
- vendor の出所・ハッシュの主張は独自に upstream と照合して全件一致（Phase 1 Q2）。主張どおり。
- 本文のローカル 7 件失敗（main-app 履歴系）は、exact head の CI で 362 passed を確認したので、本 PR 起因ではないという説明と矛盾しない（ローカル環境の再現はしていない）。

### 総評

新ページは本体から分離され、vendor は upstream とバイト一致、CI（exact head）は 362 passed、実機で主要操作が確認済みという、出来のよい変更。ただし本番に出る `?src=` の同一オリジン制限が迂回でき、作者自身の契約（第三者ホストへの通信なし）に反するため、1 件だけ merge 前の修正が必要。

### 良い点

- 本体（index.html / script.js / viewer.html / vercel.json / 既存 vendor）を一切変えずに独立ページとして追加。localStorage キーも衝突なし。
- vendor 9 ファイル＋LICENSE が three@0.169.0 と SHA-256 一致、README に出所とハッシュを明記、npm tarball の integrity も registry と一致。
- スナップ回転の目中心ピボット、視線基準の前進、lift による目の高さ合わせ、±0.30 m の段差追従と「床なし→高さ保持」がコード上も正しく、シミュレーションテストで固定されている（作者の mutation check でも旧挙動で落ちることを確認済みと記載）。
- 床判定を毎フレームのメッシュ raycast ではなく xz グリッドにしたのは Quest 向けに妥当。
- 不正ファイル・Draco 必須などは reject → エラー表示に落ち、クラッシュ経路が見当たらない。表示は textContent のみで XSS なし。
- fixture を自作し、生成スクリプトでバイト一致を再現できる。

### 修正必須（merge 前）

1. **F1 `?src=` の同一オリジン制限の迂回**（app.js:545–557）。`/\evil.test/a.glb`、`\t//evil.test/a.glb` などで外部ホストへ fetch される（Node の WHATWG URL で再現、ブラウザも同仕様）。`new URL(src, location.href).origin === location.origin` で判定するか、`?src` を本番で無効にする。迂回ケースの e2e テストを追加。

### 修正推奨

1. F3: `disposeModel()` で `unlitCache.clear()`（前の階のテクスチャを parse 前に解放、読み込み失敗後の保持も解消）。
2. F5: VR 中の常時 10 Hz メッシュ raycast をやめる（トリガー半押し中だけ照準、または floorIndex を使う）か、少なくとも Quest 3 での所要時間を計測して記録。
3. F4: `startFromHash()` を try で囲み、空要素・範囲外を拒否（壊れたハッシュでファイルが読めなくなるのを防ぐ）。
4. F2: data:/blob: 以外の URI を `manager.setURLModifier` 等で拒否（「外部に送らない」の担保）。
5. CI に「1 ファイルずつ足す」経路（実機で実際に使う経路）のテストを追加。
6. ktx-parse / zstddec（MIT）、basis transcoder（Apache-2.0）のライセンス本文（または upstream の所在）を vendor に置く。
7. PR 本文の Quest 3 ゲート欄と Quest 向け手順（複数選択できない）を現状に合わせて更新。

### 後回しでよい改善

- F6 保存済み開始位置の y/z/yaw 検証。
- F7: `#start=` が単独ファイル時だけ効く挙動の整理、`floorStatus` のリセット、テクスチャのアルファで抜く材質の床判定、InstancedMesh 対応、床インデックスのメモリ上限、テスト用フック `window.__gw.sim` の本番での扱い。
- 開示済み: 壁の当たり判定、Draco、本体からのボタン。

### リスク・注意点

- merge＝Vercel 本番デプロイ。新しい公開ルート `/walkthrough-gltf` と `/vendor/three-addons/*`（wasm 含む）が本番に出る。
- 将来 CSP を入れる場合、KTX2Loader の Blob Worker と wasm のため `worker-src blob:` と `'wasm-unsafe-eval'` が要る。
- 実データ（40–51 MB/階）は CI で一度も読まれていない。メモリのピークと raycast 負荷は実機での体感のみで、数値はない。
- Playwright はこの環境でブラウザを取得できず、ローカル再実行していない（CI の exact head 結果に依拠）。

### Risk Tier 判定と理由

**Tier 2**。本番デプロイ直結、利用者ファイルを扱う新しい入力面とプライバシー境界（ローカル処理・送信なし）、URL 駆動の外部取得経路（F1）、第三者 wasm の本番投入により、security / privacy / production に該当。Vault の「Tier判定の境界」により自動的に Tier 2（迷う場合も高い方）。作者の Tier 1 は採らない。Tier 2 なので、Vault_Operation_Policy に従い merge には AI Review Agent による exact head への明示的な「merge可」と所定の preflight が必要（本レビューは merge 可否の判断を求められていないので出さない）。

### 結論

blocking issues: 1
1. F1 — `?src=` の同一オリジン制限が WHATWG URL の正規化（`\`・先頭の空白/タブ）で迂回でき、本番ページが第三者ホストへ fetch する。origin 比較に直し、迂回ケースのテストを追加すること。

INCONCLUSIVE items:
- Playwright のローカル再現（環境の制約で未実行。exact head の CI 362 passed で代替）。
- F3（parse 中のメモリのピーク）と F5（VR 中のレイキャスト負荷）の Quest 3 実測値（コード上の推論のみ）。
