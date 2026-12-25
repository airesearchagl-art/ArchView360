# PR #71（#68〜#71をまとめた1回）独立レビュー

- reviewer: independent
- runtime: Claude Code subagent (fresh context)／model: claude-opus-5-5
- repository: airesearchagl-art/ArchView360
- PR: #71（Draft、base `main`、head branch `feature/shape-review-tags`）。#68・#69・#70・#71 の差分をまとめて1回で見た
- reviewed head SHA: `0c7fc41e4d605350076e76d942f9c0d32a12fda4`
- base SHA: `43d227036ad80a79e825c1d11055bd3fa3ed8079`（main）／merge base: `df7b8130219ff6d25af90fb46048f76ed7d70e8a`（`df7b813..43d2270` は #67 のmerge commitだけで、treeの変更なし）
- 開始時刻とheadの確認: 2026-12-25T07:31:29Z（16:31 JST）。REST `pulls/71` で head = 0c7fc41…、base = main @ 43d2270…、draft = true、mergeable_state = clean、27 commits、20 files、+3,097 / −42 を確認
- 終了時刻とheadの再確認: 2026-12-25T07:40:27Z（16:40 JST。報告を書き終えた後にもう一度確認）。REST `pulls/71` で head = 0c7fc41…（変わらず）、base = main @ 43d2270…、draft = true、mergeable_state = clean、state = open
- review mode: adversarial, READ-ONLY（GitHub REST の GET だけ。投稿、push、merge、ブランチの変更はしていない。作業は /tmp/pr71review/ の clone で行った）
- 適用したルール: Vault（airesearchagl-art/obsidian-vault、main）の `02_Prompts/GPTS_Review_Agent/DevVault_Review_Depth_Tiering.md`（Tier と Tier 2 Review Execution Contract）、`DevVault_GitHub_Review_Attestation.md`（Tier 2 の結論に要る項目だけ参照）

---

## Phase 1：自分で読んだ評価（PR本文と作者のメモは読む前）

### 何が変わるか（コードから）

- `walkthrough-gltf/app.js`（+283/−42）：開き方の判定 `kindOf()`（印のある glb → `shape`、generator が SketchUp／"SimLab GLTF" → `standard`、それ以外は `baked`。`gw-mode` が `baked` なら必ず baked、`shape` なら印のない glb も standard）。複数階の重ね表示、VRパネルの階の移動 `visitFloor()`、`standOn()` による開始位置、形状確認では柱や壁の中を開始位置にしない `autoStart(…, solids)`、ファイル選択の非同期化（`setFiles` → `peekFile` → `describeFloor`）
- 新しいファイル：`shape-review.js`（パネル、断面、選択、シーン、タグ）、`shape-standard.js`（SketchUp 標準の glb を自前で読む）、`section-cap.js`（断面の切り口）、`shape-scenes.js`（シーン）、`shape-tags.js`（タグの木と絞り込み）
- `walkthrough-gltf.html`：「開き方」の select、「⬡ トップ」、シーンの列の CSS
- `index.html`（#70）：開始画面にカード1枚と `<a href="/walkthrough-gltf.html" target="_blank" rel="noopener">` だけ
- 試験：e2e 4ファイル（新規3、`panorama-orientation.spec.js` は待ちの1行だけ）、fixture の生成スクリプト4つと glb 2つ
- **変わっていないもの（diff で確認）：** `script.js`、`style.css`、`viewer.html`、`vercel.json`、`package.json`、`.github/`、焼き込みの試験 `tests/e2e/walkthrough-gltf.spec.js`

### 必須の確認点1：焼き込みモードは変わらないか

焼き込みの glb が通る道を1本ずつ追った。

- **判定：** `kindOf()`（app.js:465）が `standard`／`shape` を返すのは、`scene.extras.shc` があるか、generator が `/sketch\s*up/i` か `^simlab gltf` に当たる時だけ。既存の焼き込みの fixture 3つ（generator は `ArchView360 test fixture`、`gltfpack 1.3`、`gltfpack 1.0`）は、Python で JSON を読んで、どれにも当たらないことを確かめた。本番の焼き込みの流れ（Blender → gltf-transform／gltfpack）では generator が書き換わる。さらに、SketchUp と誤って判定されても、meshopt／Draco で圧縮されたファイルは `NotReadable` で焼き込みに戻る（app.js の `loadArrayBuffer`）。誤判定の心配は小さい。
- **読み込み：** `shape` が null なら `model = gltf.scene`、`prepareModel(model, false, json)`、`toUnlit` のまま。`bySketchUp` は SketchUp の glb の時だけ true なので、ほかの焼き込みでは `clearLikeSketchUp` は動かない。
- **開始位置：** `standOn` → `autoStart(model, review.together ? f.height : undefined, debug.kind !== 'baked')`。焼き込みでは `solids = false` なので `within` は常に false で、候補はすべて残る。`review.together` は、ファイルを開き直すたび（`review.single()`）と階を足す時に null に戻る。焼き込みの道で null 以外になる所はない。前と同じ計算になる。保存した開始位置の key（`gw-start:<name>:<size>`）も、`f.std` がなければ前と同じ。
- **階の切り替え：** `joins()` の条件は、焼き込みの階（ファイル名に階、`id`／`set` なし）では前の条件と同じになる。`sortFloors` に足した高さ順の並べ替えは、全部の階に `id` と `z` がある時だけ。
- **VR：** `visitFloor()` は `review.together` が null なら前と同じ `selectFloor`。描画は `review.active ? review.camera() : camera` で、焼き込みでは `active` が false。形状確認のマウス、ホイール、キーの処理は、どれも `on`／`orbiting()` で止まる。
- **変わった所（1つ、意図したもの）：** `prepareModel` が `review.drawn(o)`、つまり `seenIn(o.userData, at)` が false の mesh を隠す（app.js:203）。また `floorMeshes.filter(review.drawn)` で床の索引からも外す。`userData.scenes` という配列（glTF の node extras）を持つ mesh だけが対象なので、印のない焼き込みの glb は変わらない。
- **試験による裏付け：** 焼き込みの e2e 17件（unlit への変換、開始位置、meshopt／KTX2、外の uri を取りに行かない、`?src=` の制限、階の切り替え、1つずつ足す、段、ベンチ、VR の模擬2件）は、ファイルが変わらないまま CI の 418 件の中で合格している（下の7）。

→ 焼き込みモードの振る舞いは変わっていない、と判断した。

### 必須の確認点2：トップページ（#70）

- `index.html` に足したのは、`#upload-section` の中の `.json-open-card` 1枚と `<a>` だけ。`script.js` は `json-open` を参照しておらず、`upload-section` の扱い（隠す、表示）は前と同じ。Viewer／Editor の切り替え、ZIP／JSON の読み込みには関係しない。パノラマを開くとカードも隠れる（試験 `glb-viewer-link.spec.js` の2件目）。
- 行き先は同じサイトの `/walkthrough-gltf.html`、`target="_blank" rel="noopener"`。戻り道の `#gw-home` も `href="/" target="_blank" rel="noopener"` で、オフライン版（`window.SHC_PACKAGE`）では隠れる。
- `vercel.json` は変わっていない（`cleanUrls: true`）。新しい公開の道は、`/walkthrough-gltf/` の下の静的な JS 5つだけ（`section-cap.js`、`shape-review.js`、`shape-scenes.js`、`shape-standard.js`、`shape-tags.js`）。

### 必須の確認点3：glb の外を読まないか、XSS

- 外の取得：`walkthrough-gltf/*.js` を `fetch(`、`XMLHttpRequest`、`WebSocket`、`sendBeacon`、`import(`、`eval(`、`new Function`、`innerHTML`、`outerHTML`、`insertAdjacent`、`document.write`、`window.open` で grep した。当たったのは、前からある `loadFromQuery` の `fetch(url, { redirect: 'error' })` だけ。同じ origin で http(s) に限る確認はそのまま残っている（app.js:766-784）。
- `shape-standard.js` は、自分では何も取りに行かない。バッファに `uri` があれば例外を投げる（`reader().view`）。画像は小さな glb に詰め直して、ページの `gltfLoader` で読む（`loadMaterials`）。`uri` を持つ画像もそのまま渡るので、`loadManager.setURLModifier` で `data:`／`blob:`／同梱の transcoder 以外は `data:,` に置き換わる。印のある glb もほかの階も、同じ `parseGlb` を通る。
- glb から来る文字（タグ名、フォルダ名、シーン名、部材の ID と名前、属性の値、空間の名前、階の ID）は、`el()` の子として文字のノードで入るか、`textContent`／`title`／`aria-label`／`data-*` 属性として入る。`el()` の props はコードが書く固定の key だけで、モデルの文字は key にならない。`style` に入るのは数と固定の色だけ（`CHANGE[k]` は定数の表）。空間の名前は canvas の `fillText` で描く。focus を戻す処理は、selector を組み立てずに `dataset.k ===` で比べている（タグ名の selector injection にならない）。
- 新しいサードパーティのスクリプトはない（import は `three` と同じディレクトリのファイルだけ）。

→ 外を読む道、XSS の道は見つからなかった。

### 必須の確認点4：既存の glb との互換

- 名前に 1F・2F… を持つ階ごとの焼き込み：上のとおり前と同じ道。
- SketchUp 26.2 の "SimLab GLTF"：`isSimLab` で SketchUp と判定し、`collect()` で `Assembly-…` の包みと `Geom3D_…` の葉を扱う。試験 `walkthrough-gltf-standard.spec.js:153` がある。
- 変換ツール 0.7／0.8.x の印のある glb：`floorOf()` は `level` がない、`levels` が配列でない時に null を返し、ファイル名で決める道に戻る。`readTags()` は `tags`／`groups`／`facet_axes` がない時、平らな一覧になる（すべて `Array.isArray`／`typeof` で確かめてから使っている）。`axes` が文字列（向きの説明）でも、`[info.facet_axes, info.axes].find(Array.isArray)` で読み飛ばす。
- 印のない glb：自動では焼き込み（前と同じ）。
- extras がない時：`sceneOf()` は `{}` を返し、`isMarked` は false、`seenIn` は `scenes` がなければ true。例外は出ない。
- 弱い所：印のある glb で、部材の `change[0]` が6種類（追加・寸法・移動・属性・材質・削除）以外だと、パネルを作る所で `CHANGE[k].toString` が TypeError になる（下の Recommended R1）。

### 必須の確認点5：試験用ファイルに実案件の情報がないか

- `tests/fixtures/shape_1F.glb`、`shape_2F.glb` の JSON チャンクを全部読み出した。名前は「執務室、エントランス、水まわり、会議室A、会議室B・廊下、休憩室、柱、梁、外壁、ブース板、空調機、基準点…」と、`C-111`、`AW-201` のような記号だけ。generator は `skp-html-converter 0.2.1`、画像は入っていない。
- `make-*.mjs` 4つの文字列も確かめた。「1階 B案 平面、家具_仮、打合せ、確認対象、SketchUp GLTF Exporter（の真似）、stand-in, not made by SketchUp」など、架空のものだけ。
- 差分全体を、社名、施主名、実在の施設名、住所の形、メールアドレス、ローカルのパス（`G:\`、`C:\Users`、`/Users/`）、実案件の焼き込みのファイル名で grep した。0件。
- fixture の `source_sha256` は 64桁の hash（`86fc64d5…`）。hash からは元の内容が分からないので、問題ではない（Note）。

### 必須の確認点6：Quest 3 級の機器での性能と頑丈さ（コードから判断できる範囲）

- 毎フレームの処理：形状確認で足したものは、カメラの選択だけ。毎フレームの確保はない。VR で床を指す raycast は 0.1 秒ごとに `floorMeshes.filter(...)` で小さな配列を作るが、軽い。
- 読み込み：`shape-standard.js` は三角形 600万で止める。輪郭線は 150万三角形までで、それより多いと省く。階を重ねるのは 100万三角形または 100MB を超えると先に聞く。部位は 60 まで。`collect()` の深さは 200 まで、`placedTriangles` は `seen` で同じ node を2度数えない。
- 断面：遅い時（40ms を超える時）は、スライダーが止まるまで待つ。`extents` は mesh ごとに一度だけ計算して持つ。
- 切り替えた後のメモリ：`disposeModel` → `review.detach()` が、断面、重ね、線、材料の表、画像の表をすべて片づける。`renderer.localClippingEnabled` も戻す。標準の glb を1つ読んで階に分けた時は、元のファイル全体と、読んだ配列と材料を `std` に持ち続ける（階を切り替えても読み直さないため、意図した設計）。新しいファイルを開くと参照が切れる。
- 弱い所：大きい SketchUp の glb では、JSON チャンク（作者のコメントでは「ファイルの大部分になりうる」）を1ファイルにつき2〜3回 `JSON.parse` する（R2）。`shape-tags.js` の `flat`（モジュールの Map）は消えない（N4）。

### 必須の確認点7：CI の証拠

- Run 51744931931：event `pull_request`、conclusion `success`、run_attempt 1、head_sha `0c7fc41e4d605350076e76d942f9c0d32a12fda4`。job 159964261300 `test` の各 step は success（「Upload failure diagnostics」だけ skipped）。
- job のログ：`git checkout --progress --force refs/remotes/pull/71/merge` → `HEAD is now at 144f1d4 Merge 0c7fc41… into cd0ff99…`（当時の base は #70 のブランチ）。`Running 418 tests using 1 worker` → `418 passed (17.1m)`。✓ は 418行、失敗、flaky、retry の行はない。新しい spec 4ファイルと焼き込みの spec の行は合わせて 67行。
- 今の main に当てた時も同じか：`git merge-tree --write-tree origin/main 0c7fc41` = `8fec172e9e5281d68f93839110c0f66c51a0830d` = `0c7fc41^{tree}`。今の `refs/pull/71/merge`（e1d0a82、`Merge 0c7fc41 into 43d2270`）の tree も `8fec172…`。当時の merge 144f1d4 は、0c7fc41 の祖先 cd0ff99 との merge なので、tree は 0c7fc41 と同じ 8fec172 になる（144f1d4 そのものは今は取れないため、祖先関係から導いた）。#68〜#70 の head（084297f、23ff394、cd0ff99）は、どれも 0c7fc41 の祖先であることを `git merge-base --is-ancestor` で確かめた。
- → **CI が試した tree は、main に入る tree と同じ。** run 51744931931 の証拠は、base を main に変えた後もそのまま使える。full suite を同じ head で走らせ直す理由はない（Vault の Evidence reuse に従い、走らせ直していない）。
- head の check-runs：`test`（github-actions）success、`Vercel Preview Comments` success。commit status の `Vercel` は success。
- branch protection：REST の GET は 403（この integration に権限がない）。required checks の設定そのものは確かめられなかった（下の「確かめられなかったこと」）。

### Phase 1 の結論

Required Fix に当たるものは見つからなかった。気になった点は、すべて merge を止めない程度のもの（R1〜R6、N1〜N8）。

---

## Phase 2：作者の主張とコードの突き合わせ

（PR本文 #68〜#71 と、メモ `結果と確認手順_v001.md`、`タグの階層_ビューア/結果_v001.md`、`トップからのリンク/結果_v001.md`、`仮想の機器での確認_e865874/結果_v001.md`、`変換ツール0.8.0_対応/結果_v001.md` を読んだ後）

### コードか試験で確かめられた主張

| 主張（出所） | 確かめた方法 | 結果 |
|---|---|---|
| panorama viewer、`script.js`、`viewer.html`、`vercel.json` は変えていない（#68、#69、#70） | 最終 head の diff | 確認。変わったのは #70 の `index.html` だけ |
| `script.js`、`style.css`、`viewer.html` は変えていない（#70） | diff | 確認 |
| 自動では、印のある glb か generator が SketchUp の glb を形状確認、ほかは焼き込み。圧縮されたものは焼き込みに戻り、知らせる（#68） | `kindOf`、`loadArrayBuffer` の `NotReadable` | 確認 |
| ファイルの外の画像は取りに行かない（#68、docs） | `loadMaterials` → `parseGlb` → `setURLModifier`。`reader.view` の uri の拒否 | コードで確認。標準と印のある glb の道には試験がない（R4） |
| `KHR_materials_pbrSpecularGlossiness` を読み替える（#68） | `materialsOf` | 確認 |
| 同じ形を何度も置いた部材を選べる（34496c2） | `memberAt` が ranges から探す | 確認 |
| 全階を表示の前に、100万三角形を超えると聞く（de215ef） | `HEAVY`、`heavy()`、`weighFloors()` | 確認 |
| VRパネルで、重ねた表示のままその階へ移る（c4ec9d4） | `visitFloor` → `standOn(f)` → `autoStart(…, f.height)` | 確認 |
| SketchUp の glb の半透明の画像はガラスとして扱う。ほかのファイルの焼き込みは変えない（084297f） | `clearLikeSketchUp` は `bySketchUp` の時だけ | 確認 |
| 焼き込みモードでは、書き出した時に見えていたものだけを出す（a828bfd） | `prepareModel` の `review.drawn` | 確認（意図した変更。N2） |
| SimLab GLTF を SketchUp として開く（b851302） | `isSimLab`、`collect()`、試験 standard.spec.js:153 | 確認 |
| 印のある glb は、中の階 ID と高さで階を決める。同じ変換の階は、名前に関係なく足す（bcd8a9a） | `floorOf`、`describeFloor`、`sortFloors`、`joins` の `set` | 確認 |
| 「元のSKP」は64桁の番号がある時だけ出す（bcd8a9a） | `/^[0-9a-f]{64}$/i.test(info.source_sha256)` | 確認 |
| 「すべて隠す」などがほかの階でも保たれる（23ff394） | `createTags` の key が名前とフォルダ | 確認 |
| `facet_axes` と、配列の `axes` の両方を読む（#71） | `readTags` | 確認 |
| 基準点は別の行になり、それだけがはじめに消える。同じタグの家具は残る（4be40b9） | `only` の Map、`mark()`、`startOff` | 確認 |
| 天井のないモデルで、柱や壁の中から歩き始めない。形状確認だけで、焼き込みは前のまま（0c7fc41） | `within`、`solids = debug.kind !== 'baked'` | 確認 |
| 戻り道はオフライン版では隠れる（#70） | `if (window.SHC_PACKAGE && ui.home) ui.home.hidden = true` | 確認 |
| シーンがあるモデルでは、1180px で帯が2段になる（#70） | walkthrough-gltf.html の `@media (max-width: 1180px)` | 確認 |
| CI 418件がすべて合格（#71） | job のログ | 確認（7） |
| fixture はすべて架空（各PR） | glb の JSON と生成スクリプト | 確認（5） |

### 一部だけ合わなかった主張

- **「The baked mode reads nothing more than before」（#68 の de215ef の項）：** de215ef の時点では、`weighFloors` が形状確認だけで動くので正しかった。最終 head では、bcd8a9a の `setFiles` → `peekFile` が、焼き込みも含めて選んだファイルすべての JSON チャンクを読む。`kindOf` の `peek(buf)` も、焼き込みのファイルの JSON をもう一度 parse する。焼き込みの glb の JSON は小さいので、実害はほとんどない。ただし、文言どおりではなくなっている（N7）。

### 確かめられなかった主張（環境と、リポジトリの外の物に頼るもの）

- jsdom とソフトウェア WebGL2 での確認（焼き込みが df7b813 と「同じ状態、同じ画素」で9場面、85部材の寸法が 0.01mm まで一致、23万三角形で約6秒、シーンの切り替えが 519万三角形で 0.3〜0.6秒、変換ツールの画面試験 11／14／27件）。これらのスクリプトはリポジトリの外（`/mnt/project-files/archview360_shape_review/dev/`）にあり、走らせ直していない。
- iwer（仮想の Quest 3）での 25〜32 項目の合格。
- 変換ツール 0.8.3 の見本 GLB 4つ（リポジトリの外）の表示が正しいこと。
- 本物の SketchUp 26.2 が書いた `native.glb` で確かめたこと（PC にあり、ここにはない）。
- 描く回数の表（組1つにつき、画面で2回、VRで4回）。コードの作り（組×材質ごとに mesh と LineSegments が1つ）とは矛盾しない。数は測っていない。

---

## 指摘

### Required Fix（merge を止めるもの）

なし。

### Recommended（merge を止めない）

**R1. 印のある glb の `change` の値が、思った形でないと、パネルを作る所で落ちる**
- 場所：`walkthrough-gltf/shape-review.js:781`（`CHANGE[k].toString(16)`）。ほかに 190、350（`CHANGE[m.change[0]]` が undefined になる）、704（`m.change.join`）
- 理由：`previous_version` があり、部材の `change[0]` が6種類以外（変換ツールの将来の版で種類が増えた時など）だと、TypeError で `refresh()` が止まり、そのファイルが開けなくなる。`change` が配列でない時も 704 で落ちる。今の変換ツールの形式なら起きない。
- 小さな直し：`Array.isArray(m.change)` を確かめる。色は `CHANGE[k] ?? 0x888888` のように既定の色にする。

**R2. 大きい SketchUp の glb の JSON チャンクを、何度も parse している**
- 場所：`walkthrough-gltf/app.js:626`（`setFiles` の `peekFile`）、`app.js:466`（`kindOf` の `peek(buf)`。別の ArrayBuffer なので WeakMap の cache に当たらない）、`app.js:457`（`weighFloors` が `f.triangles` のない階でもう一度 `peekFile`）
- 理由：SketchUp は面ごとに primitive を書くので、JSON がファイルの大部分になりうる（shape-standard.js:34 のコメント）。Quest 3 では、1ファイルにつき2〜3回の `JSON.parse` と、そのたびのメモリの山が重い。正しさの問題ではない。
- 小さな直し：`describe` で読んだ json（または `placedTriangles` の結果と `isMarked`／`isSketchUp` の判定）を、階の entry に持たせて使い回す。

**R3. 「開き方」の select が、ブラウザに値を覚えられうる**
- 場所：`walkthrough-gltf.html:59`
- 理由：Chrome などは、再読み込みや戻る／進むで form の値を戻すことがある。「形状確認」のまま戻ると、自動のつもりで開いた印のない焼き込みの glb（圧縮のないもの）が、形状確認で開く。
- 小さな直し：`autocomplete="off"` を付けるか、読み込んだ時に `ui.mode.value = 'auto'` に戻す。

**R4. 外部の参照と XSS を止める仕組みに、形状確認の道の試験がない**
- 場所：`tests/e2e/walkthrough-gltf-{shape,standard,tags}.spec.js`
- 理由：焼き込みの道には「a uri inside the glb that points elsewhere is not fetched」があるが、`shape-standard.js` の画像の詰め直し（`loadMaterials`）と、印のある glb の道にはない。タグ名、シーン名、部材名に `<img src=x onerror=…>` を入れても文字として出る、という試験もない。今のコードは安全（上の3）だが、これから変える時の守りがない。
- 小さな直し：外の `uri` の画像を持つ標準の glb で `__gw.blockedUris > 0` と通信が0件であること、HTML の形をしたタグ名が `textContent` として出ること、の2件を足す。

**R5. 階をまたいだ画像の共有を、名前だけで決めている**
- 場所：`walkthrough-gltf/shape-review.js:137`
- 理由：印のある glb で、違う階に同じ名前の違う画像があると、前の階の画像で描かれる。後の画像の ImageBitmap は `close()` される。今の変換ツールの見本には画像がなく、標準の glb の道では名前を消しているので、今は起きない。
- 小さな直し：名前に加えて大きさ（`image.width`／`height`）や中身の hash でも比べるか、変換ツールの側で、名前が中身で一意になる（hash など）ことを形式に書く。

**R6. ページの題が、形状確認でも「焼き込みモデルのウォークスルー」のまま**
- 場所：`walkthrough-gltf.html:56`
- 理由：トップから「3Dモデル（GLB）を開く」で来た人には、SketchUp の glb を開けるページだと分かりにくい。表示だけの問題。
- 小さな直し：「3Dモデル（GLB）ビューア」などにする。または、開き方に合わせて文言を変える。

### Note（記録だけ）

- N1. `isSketchUp` は、generator の "SimLab GLTF" も SketchUp と見なす。SimLab の書き出しはほかの CAD にもあるので、SimLab で作った焼き込みの glb は形状確認で開く（圧縮していれば焼き込みに戻る。「開き方」で選び直せる）。
- N2. 焼き込みモードで、node extras に `scenes`（配列）を持つ mesh は、`scenes` に 0 がなければ隠れ、床の索引からも外れる（app.js:203）。印のある glb のための意図した変更で、印のない焼き込みの glb には関係しない。
- N3. 壊れた glb、または悪意のある glb で、1つの node を多くの親が子として重ねて並べると、`collect()`（shape-standard.js:138、深さ 200 まで、`seen` なし）が爆発的に増え、タブが固まりうる。利用者が自分で開くローカルのファイルだけに起きることで、three の GLTFLoader にも似た性質がある。
- N4. `shape-tags.js:25` の `flat`（部位名 → unit のモジュールの Map）は消えない。文字列だけなので小さい。
- N5. `section-cap.js:154` の `outlines()` は 2m の格子。座標が壊れた巨大な面（数 km）では、格子の数が非常に多くなりうる。
- N6. トップのリンク `href="/walkthrough-gltf.html"` は、本番（`cleanUrls: true`）では `/walkthrough-gltf` への 308 リダイレクトを1回通る。動きは正しい（ローカルの試験のサーバーとも合う）。
- N7. 焼き込みのファイルも、選んだ時に JSON チャンクを先に読むようになった（#68 の「読む量は前と同じ」は、bcd8a9a 以降は文言どおりではない）。実害は小さい。
- N8. `tests/fixtures/shape_*.glb` の `source_sha256` は64桁の hash。中身は分からない。

---

## Tier の判定

**Tier 2（HIGH RISK）。** 理由：
1. 本番：`main` へ merge すると、Vercel の本番（`/walkthrough-gltf` と、トップページ `index.html`）にすぐ出る。Vault の例の「production」に当たり、Tier 2 になる。
2. privacy／security の境界：利用者が手元で開くファイルを、新しく作った自前の parser（`shape-standard.js`、`section-cap.js`）で読む。「端末の中だけで読み、どこにも送らない」という約束が、新しい道でも守られる必要がある。
3. 4つの PR をまとめた大きな差分（+3,097）で、本番に出ているページの共有の処理（`app.js` の読み込み、開始位置、階の選択、VR の階の移動）を変える。

Tier 2 Review Execution Contract に沿って行った。
- Phase A（fail-fast）：head、base、範囲、CI の証拠が今も有効か、を最初に確かめた。blocker と Required Fix は見つからず、Phase B へ進んだ。
- Phase B（strict FULL）：変更したファイル 20 をすべて、上の必須の確認点に沿って読んだ。fan-out はしていない（1人で見た）。
- 証拠の使い回し：CI run 51744931931 は、tree が同じことを確かめた上で使い回した。full suite は走らせ直していない。実験は、JSON の読み出し（fixture の generator と印、固有名詞の確認）と git の tree の比較だけ。

---

## 範囲（coverage）

**全部読んだもの：**
- `walkthrough-gltf/app.js` の差分すべてと、関わる前後（読み込み、開始位置、階、VR の階の移動、`loadFromQuery`、URL の書き換え、dispose）
- `walkthrough-gltf/shape-standard.js`（530行）、`shape-scenes.js`、`shape-tags.js`、`section-cap.js`、`walkthrough-gltf.html` の差分、`index.html` の差分
- `walkthrough-gltf/shape-review.js`（827行）：材料、断面、attach／detach／clear、選択、カメラ、シーン、パネルの組み立て（文字の出し方はすべて）、公開する API
- `tests/fixtures/shape_1F.glb`、`shape_2F.glb` の JSON チャンク（すべての文字列）と、`make-*.mjs` 4つの文字列
- `tests/e2e/glb-viewer-link.spec.js`、`panorama-orientation.spec.js` の差分。新しい spec の試験名の一覧
- CI：run と job の metadata、job のログ（checkout した ref、件数、結果）
- PR #68〜#71 の state、base、head、Reviews（0件）、inline comments（0件）、会話のコメント（vercel[bot] と #69 の作者の動作確認2件）。#71 の check-runs と commit status

**ざっと見ただけのもの：**
- `shape-review.js` の断面の切り口とパネルの細かい見た目の計算（色や余白）
- `section-cap.js` の `meet`／`join`／`simplify` の数値の細部（`cut` の範囲と、ループが有限であることは確かめた）
- `shape-standard.js` の `guessLevels`／`outline` の数値の細部（ループの上限は確かめた）
- 新しい e2e の各試験の中身（試験名と、主な assert だけ）
- `docs/walkthrough-gltf.md`（最初の30行と見出し）

**確かめられなかったもの：**
- 実際の画面と描画（ここでは本物のブラウザを動かしていない。CI の Chromium の結果を使った）
- main の branch protection と、required checks の設定（REST が 403）
- 作者の jsdom、iwer での確認（リポジトリの外のスクリプト）

---

## 未確認の事実（これだけでは merge を止めない）

1. **本物の Quest 3 での確認：** #69〜#71 の head では未確認（S.K. が並行して確かめている）。とくに、組の数（50〜800組）を増やした時の滑らかさ、ガラスの縦じま、VR での階の選択、「すべて隠す」が階をまたいで保たれるか、柱の中から歩き始めないか。
2. **本物の SketchUp と変換ツール 0.8.3 で書き出した GLB：** 確かめたのは fixture と見本の GLB だけ。
3. 本物の SketchUp 26.2 で書いた実際の建物（23万三角形を超える大きさ）。
4. Quest 3 のブラウザで、大きいファイルを開いた時のメモリ（R2 に関わる）。
5. 本物のスマートフォンでのトップのカードの見た目。

## merge の前に残る手順（この review の範囲の外。Human Gate）

- この review は **Draft のまま** の結論。Vault の「Draft PR時の扱い」により、Draft 中の `merge可` は merge gate にならない。Ready にした後、head が 0c7fc41 のままなら、fresh mutable-state gate（head が変わっていない、CI、conflict、mergeable_state、未解決のスレッド）だけで足りる。内容の review をやり直す必要はない。
- merge と、#68〜#70 を閉じることは、S.K. の判断（Human Gate）。Formal Attestation を投稿するなら、Ready の後に1回。

conclusion: merge可
