# ArchView360 PR #67 — Independent Review（delta 601cd0c..7357682）

- reviewer: independent
- runtime: Claude Code subagent (fresh context)
- model: claude-opus-5-5
- repository / PR: airesearchagl-art/ArchView360 #67（Draft, open）
- reviewed head SHA: 7357682080e38440b3306e0724afc9edb614a861
- base SHA (origin/main = merge base): 8b7a0f84980f07928e5a0afbef4b2967cf9f4c13
- review coverage: chain: full@601cd0cd0489abdfbd990e408944933d3a58efe9 (earlier independent review) + delta@601cd0cd0489abdfbd990e408944933d3a58efe9..7357682080e38440b3306e0724afc9edb614a861
- 開始: 2026-12-21 00:50 UTC（`gh api .../pulls/67 --jq .head.sha` = 7357682…、draft=true、state=open、mergeable_state=clean）
- head re-confirmed at the end: yes（2026-12-21 00:53 UTC、末尾の「終了時確認」参照）
- review mode: adversarial（反証）、READ-ONLY（GitHub は GET のみ。作業は /tmp/pr67rereview/）

---

## Phase 1 — Fresh assessment

（コード・テスト・CI・先行の独立レビュー報告だけから記述。PR 本文、review-entry.md の「Follow-up 2」、fix-request-001.md はこの節を書き終えるまで読んでいない）

### 範囲の確認（chain の前提）

- `git merge-base --is-ancestor 601cd0c origin/pr67` → 成立。`git log --oneline 601cd0c..origin/pr67` = 1 commit（7357682）。PR の commit 列（`pulls/67/commits`）の末尾が `601cd0c → 7357682` で一致（force push / rebase なし）。
- PR 全変更ファイル 25 件（`pulls/67/files` と `git diff --name-only origin/main...origin/pr67` が集合一致）のうち、`601cd0c` と `7357682` で blob が異なるのは 10 件、同一は 15 件（`git rev-parse 601cd0c:<f>` vs `origin/pr67:<f>` で照合）。
- delta の 10 ファイル: `walkthrough-gltf/app.js`、`walkthrough-gltf.html`、`tests/e2e/walkthrough-gltf.spec.js`、`tests/fixtures/make-gltf-fixtures.js`、`docs/walkthrough-gltf.md`、`vendor/three-addons/README.md`、`vendor/three-addons/THIRD-PARTY-NOTICES.md`（新規）、`docs/handoffs/.../fix-request-001.md`（新規）、`.../independent-review-601cd0c.md`（新規、先行レビュー報告の写し。`/mnt/.../independent_review_601cd0c.md` と SHA-256 一致 2823d0d7…）、`.../review-entry.md`。
- vendor のコード（GLTFLoader / KTX2Loader / BufferGeometryUtils / WorkerPool / ktx-parse / meshopt_decoder / zstddec / basis_transcoder.js / .wasm / LICENSE-three.txt）は blob 不変 → 先行レビューの upstream 一致の証跡（three@0.169.0 と SHA-256 一致）をそのまま再利用できる。
- メインアプリ（index.html / script.js / viewer.html / style.css / vercel.json / vendor/three.module.min.js）は main との差分なし。README.md・tests/server.js も 601cd0c から不変。

### Q1. F1（`?src=` の同一オリジン制限）は閉じたか → **閉じた**

新コード（app.js:573–590）:
```js
let url = null;
try { url = new URL(src, location.href); } catch { url = null; }
if (!url || url.origin !== location.origin || !/^https?:$/.test(url.protocol)) { …拒否… }
fetch(url)…
```
文字列ではなく「ブラウザが解決した URL」の origin と scheme で判定し、判定した同じ `url` オブジェクトを fetch に渡している（判定と取得の間で再解析しない＝TOCTOU なし）。

Node v22.24.0 の WHATWG URL で、ページ `https://arch-view360.vercel.app/walkthrough-gltf?src=x` を基準に再導出（/tmp/pr67rereview/scripts/f1.js、新旧ガードを並べて評価）:

| 入力（JSON 表記） | 新ガード | 旧ガード | 解決先 |
|---|---|---|---|
| `"/\\evil.test/a.glb"` | REFUSED | accepted | https://evil.test/a.glb |
| `"\\\\evil.test/a.glb"` | REFUSED | accepted | https://evil.test/a.glb |
| `"\t//evil.test/a.glb"` | REFUSED | accepted | https://evil.test/a.glb |
| `"/\t/evil.test/a.glb"` | REFUSED | accepted | https://evil.test/a.glb |
| `" //evil.test/a.glb"` | REFUSED | accepted | https://evil.test/a.glb |
| `"\u0000//…"`, `"\u001f//…"`, `"\n//…"`, `"/\n/…"`, `"\r\n//…"`, `"\\/evil.test"` | REFUSED | accepted | evil.test |
| `javascript:` / `JaVaScRiPt:` / `data:` / `blob:https://<同一origin>/…` / `blob:https://evil.test/…` | REFUSED | refused | （blob: は origin が https 側になるが protocol 判定で拒否） |
| userinfo `https://user@evil.test/`、`//arch-view360.vercel.app@evil.test/a.glb` | REFUSED | refused | evil.test |
| `//[::1]/a.glb`、`//xn--e1afmkfd.test/…`、`//пример.test/…`（IDN）、`//EVIL.test`、`///evil.test`、`////evil.test`、`//evil.test:443/` | REFUSED | refused | 他ホスト |
| `http://<同一ホスト>/x.glb`（scheme 違い）、`https://<同一ホスト>./x.glb`（末尾ドット）、`ftp://<同一ホスト>/x`、`https:\\\\evil.test/` | REFUSED | refused | 別 origin |
| `%2F%2Fevil.test/a.glb`、`/%2F/evil.test/a.glb`、`%5C%5Cevil.test/a.glb` | ACCEPTED | accepted | **同一 origin** の `/%2F%2Fevil.test/a.glb` 等（パスとして残る） |
| 全角空白 / NBSP / BOM / ZWSP を先頭に付けた `//evil.test` | ACCEPTED | accepted | **同一 origin**（`/%E3%80%80//evil.test/…` 等。WHATWG の除去対象は C0 と U+0020 のみ） |
| `https:evil.test/a.glb`、`https:/evil.test/a.glb` | ACCEPTED | refused | **同一 origin** の `/evil.test/a.glb`（特殊スキームの相対解決） |
| `https://<同一ホスト>:443/x.glb`、`https://ARCH-VIEW360.vercel.app/x.glb` | ACCEPTED | refused | 同一 origin（正規化） |
| `tests/../tests/fixtures/tiny-room.glb`、`../../../etc/passwd` | ACCEPTED | refused | 同一 origin（`..` は origin を越えない） |
| `tests/fixtures/tiny-room.glb`、`/tests/fixtures/./tiny-room.glb` | ACCEPTED | accepted | 同一 origin（テストの正規経路は通る） |

- 受理される入力はすべて同一 origin・https に解決される（表の ACCEPTED 行を全件確認）。他ホストへ解決するものは、調べた範囲（先行報告の 5 件＋C0/改行/タブ/userinfo/IPv6/IDN/protocol-relative/各スキーム）ですべて拒否。`URLSearchParams('?src=%2F%5Cevil.test%2Fa.glb').get('src')` → `/\evil.test/a.glb` → REFUSED。
- `..` を含む同一 origin パスが通るようになったが、静的サイト内の別パスを GET するだけで、第三者ホストへの通信は生じない（問題なし）。`?a`・`.`・`#frag` のように自ページ（HTML）に解決する入力も通るが、glb として parse 失敗→エラー表示になるだけ。
- 同一 origin パスの受理（Q1 後半）: CI の `?src=tests/fixtures/...` 系（spec の `open(page, '?src=…')` 利用テスト群）と、新テスト「src given as another same-site form still loads」（`/tests/fixtures/./tiny-room.glb`）が exact head で通過（Q3）。ファイル名は `url.pathname` の末尾を `decodeURIComponent`（失敗時はそのまま）で得る（app.js:585–586）。表示は textContent 経由のみで、先行レビューの XSS なしの判断は変わらない。

**残る懸念（修正推奨・未検証）— R1: fetch がリダイレクトに追従する**
- `fetch(url)` は既定 `redirect: 'follow'`。同一 origin のパスがサーバ側で他 origin へリダイレクトする場合（例: `.//evil.test/x.html` は `https://<origin>//evil.test/x.html` に解決され同一 origin として受理される。プラットフォームが二重スラッシュのパスに `Location: //evil.test/x` 型のリダイレクトを返す実装だと他ホストへ GET が出る）、origin 判定の後で第三者ホストへ通信し得る。
- vercel.json に redirects / rewrites はなく（`cleanUrls: true`、`trailingSlash: false` のみ）、Vercel 本体がそのようなリダイレクトを返すかは**この環境から本番ホストへ接続できず検証できなかった**（agent proxy が `arch-view360.vercel.app:443` を 403 で拒否）。
- 1 行の多重防御: `fetch(url, { redirect: 'error' })`（テスト用 fixture はリダイレクトを伴わないので影響なし）。merge を止める根拠にはしない（攻撃が成立する前提のリダイレクトが観測されていない）。

### Q2. F2 / F3 / F4 の修正は正しいか、回帰はないか

**F2（glb 内の絶対 URI を取りに行かない）→ 修正は正しい**（app.js:98–114）
- 共有の `THREE.LoadingManager` に `setURLModifier` を設定し、`data:` / `blob:`（大文字小文字無視）と、同梱トランスコーダのディレクトリ `TRANSCODER = new URL('../vendor/three-addons/libs/basis/', import.meta.url).href` で始まる URL 以外を `'data:,'`（空リソース）に差し替える。許可リスト方式なので、未知の形式（先頭空白付き、`//host`、相対 `t.png` 等）はすべて遮断側に落ちる。
- この manager が実際に使われる経路を vendor（不変・upstream 一致）で確認:
  - `GLTFLoader(loadManager)` → parse の options に `manager: this.manager`（GLTFLoader.js:362）→ `ImageBitmapLoader/TextureLoader(this.options.manager)`（:2592/:2596）、`FileLoader(this.options.manager)`（:2603）。画像は `loader.load(LoaderUtils.resolveURL(sourceURI, options.path))`（:3307）、外部バッファは `loadBuffer` の `loader.load(...)`（:3003）で、いずれも loader 内で `manager.resolveURL` を通る。
  - 埋め込み画像は bufferView → `URL.createObjectURL`（:3277）＝ `blob:` → 許可。
  - `KTX2Loader(loadManager)`: トランスコーダは `new FileLoader(this.manager).setPath(this.transcoderPath)` で `TRANSCODER + 'basis_transcoder.js' / '.wasm'`（KTX2Loader.js:176–183）→ 先頭一致で許可。KTX2 テクスチャ本体は blob: → 許可。Worker は Blob URL を直接 `new Worker` するので manager を通らない（影響なし）。zstddec は `fetch("data:application/wasm;base64,…")` を直接呼ぶが data: なので通信なし。meshopt は埋め込み wasm。
  - 単体再現（/tmp/pr67rereview/scripts/f24.mjs）: `https://example.com/t.png`、`//example.com/t.png`、`t.png`、`" https://x"` → BLOCK。`data:…`、`DATA:,`、`blob:…`、`TRANSCODER+basis_transcoder.js/.wasm` → ALLOW。
- 遮断された画像は `loadTextureImage` の `.catch(() => null)`（GLTFLoader.js 該当箇所）でテクスチャなしとして続行するので、外部参照を含む glb でもモデル自体は開ける（新テストで `s.error === null`、`blockedUris === 1` を確認）。遮断された外部バッファは空バッファになり、通常は parse 失敗→エラー表示（件数付き）になる。いずれも通信は出ない。
- 件数表示: 成功時は `（glb の中の外部参照 N 件は読み込んでいません）` を 8 秒、失敗時はエラー文に付記（app.js:529–557）。`blockedUris` は読み込みごとにリセット（app.js:526）。
- 小さな注意（後回し可）— R2: トランスコーダの許可が文字列の先頭一致なので、glb 内に `https://<origin>/vendor/three-addons/libs/basis/../../../x` と書けば同一 origin の任意パスを GET できる（Node で `https://<origin>/secret.json` に正規化されることを確認）。第三者ホストへは出ず、静的サイトの公開ファイルを読むだけなので実害なし。厳密にするなら `new URL(url).href` を正規化してから比較するか、`basis_transcoder.js` / `.wasm` の 2 URL の完全一致にする。

**F3（unlitCache を disposeModel で解放）→ 修正は正しい**（app.js:130–147）
- `disposeModel()` の末尾で `unlitCache.clear()`。`loadArrayBuffer` は parse の前に `disposeModel()` を呼ぶ（app.js:528）ので、前の階の src/dst マテリアルとテクスチャへの参照は次の階の parse 前に Map から外れる。失敗時（catch 内 `disposeModel()`、app.js:552）も同様。
- `if (!model) return;` が clear より前にあるが、Map に要素が入るのは `prepareModel`（model 設定後）だけなので、model が null で Map が非空になる状態はない。`prepareModel` 冒頭の `unlitCache.clear()`（app.js:177）も残っており二重でも無害。
- 階切替フロー（`setFloorFiles` / `selectFloor`、app.js:455–505）は delta で変更なし。各階は毎回 parse し直す設計なので、キャッシュ消去で切替が壊れる経路はない。dst マテリアルは disposeModel の traverse で dispose 済み、src は toUnlit 内で dispose 済み（従来どおり）。
- テスト用に `debug.unlitCached = () => unlitCache.size` を追加（本番にも載る。F7 のテスト用フックと同類、害なし）。

**F4（壊れた `#start=` でファイルが開けなくなる）→ 修正は正しい**（app.js:349–361）
- `decodeURIComponent` を try で囲み失敗なら null、要素数 3〜4 に限定、空要素（空白のみ含む）拒否、各値は有限かつ |v| ≤ 1e5 m。null なら `loadArrayBuffer` 側で保存位置→自動開始へフォールバック。
- 新旧比較（f24.mjs）: `%E0%A4%A` 旧=URIError を投げる→新 null、`,,` 旧 (0,0,0)→新 null、`1e308,0,0` 旧受理→新 null、`1,2,3,4,5` 旧受理→新 null、`1,2,3,` 旧 (1,2,3,0)→新 null。正常値 `1,2,3`、`-2.5,0,2.5,-90`、`%201,2,3`、`#x=1&start=1,2,3` は新旧同じ。
- 残る挙動（後回し可）: `0x10` は 16 として受理（Number の仕様。実害なし）。

**app.js の他の回帰**: delta の app.js 変更は上記 4 箇所のみ（`git diff 601cd0c origin/pr67 -- walkthrough-gltf/app.js`）。VR 制御・目の高さ・段差・パネル・テレポート等の関数は不変。`walkthrough-gltf.html` は案内文 1 行の変更のみ（Quest は 1 ファイルずつ追加が基本、の説明）。外部ホスト URL・eval・innerHTML 等の新規追加なし（grep）。

### Q3. テストは修正を検証しているか（旧コードで落ちるか）、CI

新テスト 10 件（spec:94–148, 192–218）:

| テスト | 何を確かめるか | 旧コード（601cd0c）で |
|---|---|---|
| F1 迂回 5 件（spec:94–106） | 先行報告の 5 入力で「相対パス」メッセージ、かつ `evil.test` への request が 0 件（`page.on('request')` はネットワーク前に発火するので DNS 失敗でも記録される） | 落ちる（旧ガードは 5 件とも受理し fetch する — 上表） |
| same-site 別表記（spec:108–114） | `/tests/fixtures/./tiny-room.glb` が読める | 通る（旧ガードも受理）— 回帰防止用 |
| F2（spec:116–126） | 外部 `images[0].uri` を持つ glb で error なし・`blockedUris === 1`・メッセージ・`example.com` への request 0 件 | 落ちる（`debug.blockedUris` が未定義、かつ外部 GET が出る） |
| F4（spec:128–138） | 6 種の壊れたハッシュで error なし・自動開始 `floor`・console error なし | `%E0%A4%A` で落ちる（URIError→読み込み失敗）。`,,` `1e308` `1,2,3,4,5` も旧では auto が `url` になり落ちる |
| F3（spec:140–148） | 1F 読み込み後に壊れた glb → `unlitCached() === 0` | 落ちる（フック自体が無い／旧はキャッシュが残る） |
| 1 ファイルずつ追加（spec:192–218） | 1F→2F を別々に追加、ボタン 2 つ・2F が pressed・目 4.5 m、1F に戻れる、同じ 2F の再追加は置換で重複しない | 通る（既存挙動の網羅。先行報告の「実機経路が CI 未テスト」を埋めるもの） |

- fixture `externalUriGlb()` を生成して確認: magic `glTF`、`images=[{"uri":"https://example.com/external-texture.png"}]`、`buffers=[{"byteLength":140}]`（外部 uri はこの 1 件だけ）。
- CI（exact head）: `commits/7357682…/check-runs` → `test` id 156434410608 completed/success（2026-12-20T23:42:11Z–2026-12-21T00:06:12Z、head_sha 一致）、`Vercel Preview Comments` success、commit status `Vercel` success。
- ジョブログ（`actions/jobs/156434410608/logs`、799 行）: `372 passed (23.4m)`、✘・failed・flaky・retry の行なし。walkthrough-gltf.spec.js は 21 件（#352–#372）すべて ✓、うち新規 10 件（#358–#366, #368）。前回 362 件＋10 件＝372 件で件数も整合。KTX2+meshopt の読み込みテスト（#355「KTX2 + meshopt glb loads with a compressed texture」）が manager 導入後も通過 → トランスコーダの同一 origin 読み込みは壊れていない。
- `node --check`: app.js / spec / make-gltf-fixtures.js → すべて OK（Node v22.24.0）。vendor の .js は不変（先行レビューで OK 済み）。
- Playwright のローカル実行: **していない**（この環境にブラウザがなく、先行レビューでも Chrome for Testing の取得に失敗している。exact head の CI 結果に依拠）。
- Quest 3 実機: delta は未確認（オーナーの実機確認は 601cd0c 時点）。

### Q4. メインアプリ・vendor コードへの影響、THIRD-PARTY-NOTICES の正確さ

- delta はメインアプリにも vendor のコードにも触れない（上記「範囲の確認」）。vendor では README に 3 行のリンク追記と THIRD-PARTY-NOTICES.md の新規追加のみ。
- THIRD-PARTY-NOTICES.md のライセンス種別は正しい: ktx-parse = MIT、meshoptimizer = MIT（同梱ファイル先頭に「distributed under the terms of MIT License. Copyright (C) 2016-2022, by Arseny Kapoulkine」）、zstddec = MIT、Basis Universal transcoder = Apache-2.0、three.js = MIT（LICENSE-three.txt は先行レビューで upstream と cmp 一致）。
- 正確さの小さな注意（修正推奨・非ブロッキング）— R3:
  - meshoptimizer の本文は npm の meshoptimizer 1.2.0 から写しており著作権行が「2016-2026」。同梱物は meshoptimizer 0.18（ファイル先頭の表記は 2016-2022）。ライセンス条件は同じだが、同梱物の表記（2016-2022）に合わせる方が正確。ktx-parse も 1.1.0 の本文で、同梱版との版差がある旨は本文に明記されている。
  - zstddec と Basis Universal は本文を同梱せずリンクのみ（本文にその旨を明記）。Apache-2.0 §4(a) は「受領者にライセンスの写しを渡す」ことを求めるので、Apache-2.0 の全文（と Basis Universal に NOTICE があればその写し）を同梱するのが確実。upstream の three パッケージ自体も同梱していない形なので merge を止める事項ではない。

### Q5. Risk Tier → **Tier 2（維持）**

- Vault `02_Prompts/GPTS_Review_Agent/DevVault_Review_Depth_Tiering.md`「Tier判定の境界」（vault HEAD 45ebfad、2026-12-21）: 「security、privacy、credential、production、migrationに触れる変更は…自動的にTier 2」。
- delta 自体が security/privacy の境界（URL 駆動の取得の制限、glb 内参照の遮断）を変更しており、merge は Vercel 本番デプロイに直結する（production）。PR 全体も先行レビューの判断（本番公開ルート、利用者ファイルの入力面、第三者 wasm）どおり Tier 2。

### Q6. この exact head で merge を止めるものはあるか（コード上）

- 修正必須: **なし**。先行レビューの唯一の blocking（F1）は閉じ、推奨の F2/F3/F4・1 ファイルずつのテスト・ライセンス本文の同梱（部分的）が入った。
- 手続き上の前提（コードの欠陥ではない）: PR は Draft。Tier 2 のため merge 前に exact head への Formal Review Attestation（draft=false の状態）と Human merge 判断が必要。詳細は Phase 2 と attestation_draft_7357682.md。

### Phase 1 結論（暫定）

blocking issues: 0
recommended: R1（fetch の `redirect: 'error'`）、R3（notices の著作権行・Apache-2.0 全文）、delta の Quest 3 簡易確認
deferred: R2（トランスコーダ許可の先頭一致）、F5–F7（従来どおり）

---
## Phase 2 — Final judgment

（Phase 1 を書き終えた後に、PR 本文、review-entry.md の差分（Follow-up 2 を含む）、fix-request-001.md を読んで追記）

### 作者の説明との照合で変わったこと / 変わらなかったこと

| Phase 1 の判断 | 変化 | 理由 |
|---|---|---|
| F1 閉鎖 | 変化なし | 作者の説明（origin＋http(s) で判定、その URL で fetch、5 形式の拒否テスト、同一サイト別表記の読み込みテスト）はコードと一致。 |
| R1 リダイレクト追従（推奨・未検証） | 変化なし | 作者の説明にリダイレクトへの言及はない。Contract「No network calls to third-party hosts」に対する多重防御として推奨を維持。 |
| F2 修正 | 変化なし | 説明（data:/blob:/トランスコーダのフォルダだけ通す、件数表示、テスト）と一致。R2（先頭一致で同一 origin 内の別パスに届く）は説明にないが同一 origin に限られるので後回しのまま。 |
| F3 修正 | 確度が上がった | 作者は「新しい app.js から `unlitCache.clear()` だけ除くと F3 テストが落ちる（1 件残る）」という mutation check を記載。Phase 1 では「旧コードにはフック自体がない」ことしか言えなかったが、作者記載どおりならテストはフックの有無ではなく clear そのものを判別している（ロジック上もそうなる。作者の mutation check 自体は私は再実行していない）。 |
| F4 修正 | 変化なし | 6 種のハッシュ、±100 km の説明がコードと一致。 |
| 1 ファイルずつ追加のテスト | 変化なし | 説明どおり。 |
| R3 ライセンス表記 | 変化なし（作者も版差を開示） | review-entry に「ktx-parse 1.1.0、meshoptimizer 1.2.0 の npm パッケージから写した」と明記。著作権行の年（2016-2026 vs 同梱 0.18 の 2016-2022）の差は残る。zstddec と Basis Universal の本文は「オフラインで入手できなかった」と開示。 |
| Tier 2 | 変化なし | review-entry と PR 本文も Tier 2 に更新済み（作者の当初判断 Tier 1 から変更）。 |

追加で気づいた点（Phase 2）:
- **R4（推奨・文書）**: PR 本文の「Checks」節は見出しが「Head `7357682…` (follow-up 2)」で、その中に「Quest 3 Human Gate: done by the owner」とある。review-entry の Material Facts は正しく「Follow-up 1 の挙動について」と限定しているが、PR 本文だけ読むと delta も実機確認済みに読める。delta（読み込み経路の LoadingManager 変更を含む）は Quest 3 で再確認されていない、と明記するのが正確。
- PR 本文と review-entry の「ローカル 21/21 passed」「mutation checks」は作者の申告で、私は再現していない（この環境にブラウザなし）。exact head の CI 372 passed は私が直接確認した。
- fix-request-001.md の「守ること」（Draft のまま、本体アプリ不変、PR #66 不変）は、diff 上も守られている（本体ファイルの差分なし、PR head は Draft）。
- 先行レビュー報告の写し（`docs/handoffs/.../independent-review-601cd0c.md`）は、handoff ブランチの commit `ae2b707c8bcdc959a4603b82e672c24fd01cc4e1`（親 601cd0c）にある原本と SHA-256 一致（2823d0d7…）。ただし Attestation 手続きの R-2 では、同じ repository の場合 source report の path が対象 PR の変更ファイルであってはならず、この path は PR #67 の変更ファイルなので、そのままでは source report として使えない（attestation_draft_7357682.md の前提条件参照）。

### 総評

delta（601cd0c..7357682、1 commit・10 ファイル）は、先行の独立レビューの唯一の blocking（F1）を正しく閉じ、推奨の F2・F3・F4、実機経路（1 ファイルずつ追加）のテスト、第三者ライセンス表記を入れた。F1 は文字列判定をやめて「解決後の URL の origin と scheme」で判定し、判定した URL そのものを fetch しているので、WHATWG URL の正規化（`\`、先頭の C0/空白、タブ・改行、userinfo、IPv6、IDN、protocol-relative、各スキーム）による他ホストへの解決はすべて拒否される（Node で 50 余りの入力を新旧比較）。テストは各修正について旧コードで落ちる形になっており、exact head の CI は 372 passed。メインアプリと vendor のコードには触れていない。merge を止めるコード上の欠陥はない。残るのは、fetch のリダイレクト追従という未検証の多重防御、ライセンス表記の細部、PR 本文の Quest 3 欄の書き方、delta の実機確認。

### 良い点

- F1 の直し方が根本的（許可された形の文字列を探すのではなく、ブラウザと同じ解析結果の origin で判定し、その結果を fetch に渡す）。判定と取得の間に再解析がない。
- F2 を拒否リストではなく許可リスト（data: / blob: / 同梱トランスコーダ）で実装し、未知の形式は遮断側に落ちる。遮断しても通信を出さずに失敗させ（`data:,`）、件数を利用者に見せている。KTX2/meshopt の読み込みは壊れていない（CI #355 通過）。
- F3・F4 は最小限の変更で、既存の階切替フローに手を入れていない。
- 新テストは「request が出ないこと」をホスト名で検査しており（URL 文字列ではなく）、修正の目的そのものを確かめている。
- 1 ファイルずつ追加の経路（Quest 3 で実際に使う経路）が CI に入った。
- vendor のコードは不変のまま、ライセンス表記を別ファイルで追加し、入手できなかった本文はその旨を正直に開示している。
- Tier・Quest 3 ゲート・手順（1 本ずつ選ぶ）など、文書が現状に追随している（PR 本文の 1 点を除く）。

### 修正必須（merge 前）

なし。

### 修正推奨

1. **R1** `loadFromQuery` の `fetch(url)` を `fetch(url, { redirect: 'error' })` にする（app.js:582）。同一 origin のパスがプラットフォーム側で他 origin へリダイレクトされた場合に、origin 判定の後で第三者ホストへ通信するのを防ぐ多重防御。Vercel がそのようなリダイレクトを返すかは、本番ホストへ接続できず未検証。
2. **R3** THIRD-PARTY-NOTICES.md: meshoptimizer の著作権行を同梱物（0.18、2016-2022）の表記に合わせる。Apache-2.0 の全文（と、Basis Universal に NOTICE があればその写し）と zstddec の MIT 本文を同梱する（Apache-2.0 §4(a)）。
3. **R4** PR 本文の「Checks」節の Quest 3 Human Gate を「601cd0c（Follow-up 1）の挙動について確認済み。Follow-up 2 の変更は実機未確認」と明記する。
4. delta は読み込み経路（全 glb が通る LoadingManager）を変えているので、本番反映の前後どちらかで Quest 3 で 1 フロア（ETC1S + meshopt の glb）を開く簡易確認をしておくと安心（CI の Chromium で KTX2 経路は確認済みなので、merge を止める事項ではない）。

### 後回しでよい改善

- **R2** トランスコーダ許可の判定を、正規化後の URL の完全一致（`basis_transcoder.js` / `.wasm` の 2 件）にする（今は先頭一致なので、glb 内の `…/libs/basis/../../../x` で同一 origin の別パスを GET できる。第三者ホストへは出ない）。
- 拒否メッセージ「src には同じサイト内の相対パスだけを指定できます。」は、同一 origin の絶対 URL も受理する現在の挙動と少しずれる（表示文のみ）。
- `debug.unlitCached` などテスト用フックの本番での扱い（F7 と同様）。
- 先行レビューからの持ち越し: F5（VR 中の 10 Hz メッシュ raycast、Quest 3 で未計測）、F6、F7、壁の当たり判定、Draco、本体からのボタン。

### リスク・注意点

- merge＝Vercel 本番デプロイ。新しい公開ルート `/walkthrough-gltf` と `/vendor/three-addons/*`（wasm 含む）が本番に出る（先行レビューのとおり）。
- delta は Quest 3 実機で未確認（オーナーの実機確認は 601cd0c の挙動）。
- R1 のリダイレクト挙動は未検証（この環境から本番ホストへ接続不可）。
- Playwright はこの環境で実行していない（ブラウザなし）。exact head の CI（372 passed、失敗・再試行なし）に依拠。作者のローカル 21/21 と mutation check は申告で、未再現。
- main の branch protection は `Resource not accessible by integration`（403）で読めず、rulesets は空配列。どの check が「required」かは確認できない。存在する check（`test`、`Vercel Preview Comments`、commit status `Vercel`）はすべて success。

### Risk Tier 判定と理由

**Tier 2（維持）**。merge が本番デプロイに直結し（production）、delta 自体が URL 駆動の取得の制限と glb 内参照の遮断というセキュリティ／プライバシー境界を変更している。Vault `DevVault_Review_Depth_Tiering.md`「Tier判定の境界」により security・privacy・production に触れる変更は自動的に Tier 2。したがって merge 前に、exact head（draft=false）への Formal Review Attestation と Human merge 判断が必要（`DevVault_GitHub_Review_Attestation.md`「Tierに基づく既定運用」）。

### 判定記録（review original 用）

<!-- DEVVAULT_REVIEW_ORIGINAL_VERDICT_V1 -->
- repository: airesearchagl-art/ArchView360
- PR: #67
- reviewed head: 7357682080e38440b3306e0724afc9edb614a861
- base: 8b7a0f84980f07928e5a0afbef4b2967cf9f4c13
- reviewer role: Independent Reviewer
- review agent version: independent; runtime=Claude Code subagent (fresh context); model=claude-opus-5-5
- review scope: FULL
- review coverage: chain: full@601cd0cd0489abdfbd990e408944933d3a58efe9 + delta@601cd0cd0489abdfbd990e408944933d3a58efe9..7357682080e38440b3306e0724afc9edb614a861
- conclusion: merge可
- required fixes: none
- independence: session=separate; access=read-only; author-report=none
- source report: <URL TBD: commit-pinned copy of independent_review_601cd0c.md outside PR #67's changed paths> | sha256=2823d0d7b854c7ba231afc41aa202814c0ef53103afd389044545857011d3af6 | head=601cd0cd0489abdfbd990e408944933d3a58efe9 | coverage=full | verdict=REQUIRED_FIX | interaction=checked
- source report: <URL TBD: commit-pinned copy of independent_review_7357682.md> | sha256=<TBD: canonical SHA-256 of that stored copy> | head=7357682080e38440b3306e0724afc9edb614a861 | coverage=delta@601cd0cd0489abdfbd990e408944933d3a58efe9 | verdict=PASS | interaction=checked

注記: `author-report=none` は、レビューの入力に作者の完了報告を貼り付けていないという意味（Phase 1 は作者の説明を読まずに記述し、Phase 2 で PR 本文と review-entry を照合のためだけに読んだ）。`interaction=checked` は、delta の変更を H 時点の全変更ファイル（app.js の読み込み・階切替・破棄の流れ、html、spec、fixture、不変の vendor ローダーが manager を使う経路、vercel.json、メインアプリ不変）との相互作用で確認したことを指す。この記録は Reviewer の自己申告で、出所の証明ではない（R-2「出所の確認」）。

注記2: 1 つのファイルは自分自身の SHA-256 を含められないので、R-2 の review original は本報告とは別の短いファイル（上のブロックだけ）として保存し、本報告と先行報告をそれぞれ source report として hash で参照する形にする（本報告内のブロックはその下書き）。

### 結論

conclusion: merge可 (repository airesearchagl-art/ArchView360, PR #67, head 7357682080e38440b3306e0724afc9edb614a861)

（コード上の修正必須は 0 件。この結論は上記 head に限る。PR は現在 Draft であり、Tier 2 の merge gate としての前提条件（Ready 化後も head 不変、Formal Review Attestation の投稿、R-2 の原本・外部確認の記録、Human の merge 判断）は未充足 — attestation_draft_7357682.md 参照。merge の実行は Human の判断。）

### 終了時確認

- 2026-12-21 00:53 UTC、`gh api repos/airesearchagl-art/ArchView360/pulls/67` → head `7357682080e38440b3306e0724afc9edb614a861`、base `8b7a0f84980f07928e5a0afbef4b2967cf9f4c13`、draft=true、state=open、mergeable_state=clean。Formal Reviews 0 件、review comments 0 件。
- **head re-confirmed at the end: yes**
