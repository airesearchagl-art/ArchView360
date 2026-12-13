# vendor/spark — 3DGS walkthrough renderer

Used only by `walkthrough/walkthrough.js`, which `script.js` loads lazily when
a project ZIP holds 3DGS data. The panorama viewer keeps using
`vendor/three.module.min.js` (three.js r169).

| File | Source | Licence | Change |
|---|---|---|---|
| `spark.module.min.js` | npm `@sparkjsdev/spark@2.4.0`, `dist/spark.module.min.js` | MIT (World Labs) — `LICENSE-spark.txt` | the 3 `import … from "three"` / `"three/addons/postprocessing/Pass.js"` lines at the top rewritten to `./three.module.min.js` / `./Pass.js` (no import map needed, no build step) |
| `three.module.min.js`, `three.core.min.js` | npm `three@0.180.0`, `build/` | MIT — `LICENSE-three.txt` | none |
| `Pass.js` | npm `three@0.180.0`, `examples/jsm/postprocessing/Pass.js` | MIT | `from 'three'` → `from './three.module.min.js'` |

Spark 2.x requires three.js >= 0.180.0 (its `peerDependencies`), which is why
it gets its own three.js copy here instead of sharing r169.

## Reproduce

```sh
npm pack @sparkjsdev/spark@2.4.0 three@0.180.0
tar xzf sparkjsdev-spark-2.4.0.tgz            # -> package/
mkdir three && tar xzf three-0.180.0.tgz -C three
cp three/package/build/three.module.min.js three/package/build/three.core.min.js vendor/spark/
sed -e "s#from 'three';#from './three.module.min.js';#" \
  three/package/examples/jsm/postprocessing/Pass.js > vendor/spark/Pass.js
sed -e '1,8s#from "three";#from "./three.module.min.js";#' \
    -e '1,8s#from "three/addons/postprocessing/Pass.js";#from "./Pass.js";#' \
  package/dist/spark.module.min.js > vendor/spark/spark.module.min.js
```

SHA-256 at the time of vendoring:

```
f3a3cb814bbea0f8b4bec518592b7e8585d61fd6867bac7609999144ac26a108  spark.module.min.js
e2b5ee6bccd38fd6d8a2428546b83c5f2426d84b152ef82be8055556e3b40eb6  three.module.min.js
61ba0df005b05991361d040d8ff670e1aadfd0ce7aeebd1fdb0725957a8957de  three.core.min.js
08c996de3157192897a5a0783dbc8a08c7a609a60c82f77cf56a35ab0e7973b0  Pass.js
```
