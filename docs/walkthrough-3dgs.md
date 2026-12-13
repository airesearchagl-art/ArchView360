# 3DGSウォークスルーモード（プロジェクトZIPの拡張）

> 状態: 初版（Draft PR）。Quest 3 実機での確認はこれから。
> 対象コード: `walkthrough/spec.js`（設定の読み取り）、`walkthrough/walkthrough.js`（表示と操作）、`vendor/spark/`（描画ライブラリ）、`script.js` の ZIP 読み込み部分の呼び出しだけ。

## 何ができるか

いつもの「プロジェクトZIPを開く」（ボタン・ドラッグ＆ドロップのどちらでも）で読み込んだZIPに3DGS（3D Gaussian Splatting）のファイルが入っていると、そのデータの中を歩き回れる「ウォークスルーモード」を使えます。

| ZIPの中身 | 開いたときの動き |
|---|---|
| パノラマ画像のみ（従来どおり） | 従来どおり。ウォークスルー用のコードは読み込まれない |
| 3DGSのみ（パノラマ・平面図なし） | すぐにウォークスルーモードで開く |
| パノラマ＋3DGS | パノラマ表示で開き、左下に「🚶 3DGSウォークスルー」ボタンが出る。押すと切り替わり、「パノラマに戻る」で元に戻る |
| 3DGSファイルだけ（project.json なし） | 既定の設定でウォークスルーモードを開く（試験用） |

データはすべてブラウザ内で処理され、外部へ送信しません（パノラマと同じ）。

## 対応ファイル形式

`.sog`（PlayCanvas SOG、まとめた1ファイル形式）、`.spz`、`.ply`（3DGS の PLY・圧縮 PLY）、`.splat`、`.ksplat`、`.rad`。
Quest 3 では **SOG か SPZ** を推奨（`.ply` は非圧縮で重い）。目安は1ファイル約70万ガウシアン（SOGで約10MB）まで。建物全体は部屋ごと・階ごとに分けて、下の `splats` に1部屋1ファイルで並べてください。

SOG のうち「meta.json ＋ 複数 webp」に分かれた形式は未対応です（1部屋が複数ファイルになるため）。`.sog` 1ファイルにまとめてから入れてください。

## ZIPの構成例

```
MyProject.zip
├─ project.json
├─ panoramas/          … 従来のパノラマ（任意）
├─ floorplans/         … 従来の平面図（任意）
└─ splats/
   ├─ 1F_hall.sog
   └─ 1F_meeting.sog
```

## project.json の `walkthrough` 項目

既存の項目（`scenes` など）はそのままで、`walkthrough` を1つ足します。

```json
{
  "projectName": "…",
  "scenes": [ … ],
  "walkthrough": {
    "version": 1,
    "units": "mm",
    "axes": "sketchup-z-up",
    "eyeHeight": 1500,
    "moveSpeed": 1.4,
    "snapTurnDeg": 30,
    "xrFramebufferScale": 0.5,
    "autoStart": false,
    "start": { "position": [12000, 8000, 0], "yawDeg": 90, "splatId": "1f-hall" },
    "splats": [
      {
        "id": "1f-hall",
        "name": "1F ホール",
        "file": "splats/1F_hall.sog",
        "splatFrame": "opencv",
        "splatUnit": "m",
        "scale": 1,
        "position": [0, 0, 0],
        "rotationDeg": [0, 0, 0],
        "start": { "position": [12000, 8000, 0], "yawDeg": 90 },
        "floorplanId": "fp-1f"
      }
    ]
  }
}
```

### 全体の項目

| 項目 | 既定値 | 意味 |
|---|---|---|
| `version` | `1` | 形式の版 |
| `units` | `"mm"` | `walkthrough` 内の位置・目の高さの単位。`"mm"` / `"cm"` / `"m"` |
| `axes` | `"y-up"` | 位置の座標の向き。`"y-up"` は three.js と同じ（Y が上）。`"sketchup-z-up"` にすると SketchUp の座標（X 東・Y 北・Z 上）をそのまま書ける |
| `eyeHeight` | 1500 mm | PC表示での目の高さ（床からの高さ、`units` 単位）。VRでは実際の頭の高さを使う |
| `moveSpeed` | `1.4` | 歩く速さ（m/秒） |
| `snapTurnDeg` | `30` | VRで右スティックを倒したときの回転角 |
| `xrFramebufferScale` | `0.5` | VR描画の解像度の倍率（0.25〜1）。重いときは下げる。Spark の既定値に合わせて 0.5 |
| `autoStart` | パノラマがなければ `true`、あれば `false` | 開いた直後にウォークスルーに入るか |
| `start` | なし | 最初の部屋での開始位置（床の点）と向き。`splatId` で最初の部屋を選べる |
| `splats` | 必須 | 部屋ごとの3DGSファイルの一覧 |

### `splats[]` の項目

| 項目 | 既定値 | 意味 |
|---|---|---|
| `id` | ファイル名から作る | 部屋のID |
| `name` | ファイル名 | 部屋の選択欄に出る名前 |
| `file` | 必須 | ZIP内のパス。見つからなければ同じファイル名をZIP内全体から探す |
| `splatFrame` | `"opencv"` | 3DGSファイル自体の座標の向き。COLMAP／元の3DGS学習の出力は `"opencv"`（Y下向き）。`"y-up"`・`"z-up"` も指定可 |
| `splatUnit` | `"m"` | 3DGSファイル内の1単位の長さ。COLMAP の出力は撮影のスケール次第なので、実寸に合わないときは `scale` で補正 |
| `scale` | `1` | 追加の拡大率 |
| `position` | `[0,0,0]` | 部屋の3DGSを置く位置（`units`・`axes` に従う） |
| `rotationDeg` | `[0,0,0]` | 向きの補正（度、three.js の X→Y→Z 順。`splatFrame` の変換のあとにかかる） |
| `start` | なし | この部屋に切り替えたときの開始位置と向き |
| `floorplanId` | なし | 対応する平面図のID（予約。今回の版では使っていない） |

`start` を書かない部屋は、3DGSの範囲の中心・いちばん低い点を床として立ちます（仮の位置）。実際の案件では `start` を書いてください。

## 操作

**PC**

- ドラッグ: 見回す
- W A S D／矢印: 移動、Q E: 上下、Shift: 速く
- 上部バー: 部屋の選択、開始位置へ、VRで歩く、パノラマに戻る（または閉じる）

**VR（Quest 3 のブラウザ）**

- 上部バーの「VRで歩く」で開始
- 左スティック: 顔の向きを基準に水平移動（トリガーを引くと速く）
- 右スティック左右: 頭を中心に `snapTurnDeg` ずつ回転
- A／X: 次の部屋、B／Y: 前の部屋
- 床の高さは Quest の床（`local-floor`）に合わせる

## 仕組み（実装メモ）

- 描画は [Spark](https://github.com/sparkjsdev/spark)（World Labs、MIT ライセンス、three.js ベース）2.4.0。Spark 2.x は three.js r180 以上が必要なため、`vendor/spark/` に three.js r180 を別に置き、ウォークスルー専用の画面・レンダラー・WebXR セッションで動かしている。パノラマ表示は Quest 3 で確認済みの r169 のまま。
- ウォークスルーのコード（約3.5MB）は、3DGS入りのZIPを開いたときだけ `import()` で読み込む。パノラマだけの使い方では一切読み込まれない。
- ウォークスルー表示中はパノラマ側の描画ループを止め、戻るときに再開する。パノラマ側の場面・VR処理には触れていない。
- `vendor/spark/README.md` に、ライブラリの取得元と書き換え内容（`import "three"` を相対パスに変えただけ）を記録している。

## 今回の版でできないこと（今後の候補）

- ZIP書き出し（パッケージ書き出し）は、読み込んだZIPの3DGSファイルを元と同じパスに無圧縮で入れ直し、`walkthrough` 項目もそのまま `project.json` に書く。書き出したZIPを開くと同じウォークスルーになる。持ち越すのは各部屋が参照している3DGSファイルだけで、どの部屋からも使われていないファイルは入らない。
- JSON書き出しは `walkthrough` 項目だけを書く（3DGSファイル本体は入らない）。3DGS入りのときはトーストでZIP書き出しを案内する。
- 3DGSデータは「最後に開いたZIP」に結び付く。別のZIPを開くか、全消去（新規プロジェクト）すると外れる。利用者向けの説明は `docs/project-json.html` にもある。
- 平面図（フロアマップ）上の現在位置表示・部屋の切り替え
- テレポート移動、壁の当たり判定
- 部屋の自動の読み分け（近くの部屋だけ読む、LOD）
- Quest のストレージからの直接読み込みは「ZIPを開く」のファイル選択で行う（専用の仕組みはまだない）
