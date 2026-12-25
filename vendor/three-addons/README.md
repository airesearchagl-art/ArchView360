# vendor/three-addons

Unmodified add-on modules from the npm package `three@0.169.0` (`examples/jsm/`),
the same three.js release as `vendor/three.module.min.js`. Used only by the baked
glTF walkthrough page (`walkthrough-gltf.html`). The panorama viewer does not load them.

| File | Source path in `three@0.169.0` | License | SHA-256 |
|---|---|---|---|
| loaders/GLTFLoader.js | examples/jsm/loaders/GLTFLoader.js | MIT (three.js) | 6f1719dcc6a179d30273dfb0de07a8c898a7981f7b08e600b446387f5967371f |
| loaders/KTX2Loader.js | examples/jsm/loaders/KTX2Loader.js | MIT (three.js) | 68a9bc3a01170cf4c840ae025715fd661f0a929019231e61128a64fa12608fd7 |
| utils/BufferGeometryUtils.js | examples/jsm/utils/BufferGeometryUtils.js | MIT (three.js) | c25b7930e570e9ec56173cd3b866ec8d2e10016630db3937efb439daf1cedbf6 |
| utils/WorkerPool.js | examples/jsm/utils/WorkerPool.js | MIT (three.js) | 94ff7b608caf3b827ffa95bd6092b9d174732b856915b38ed006b4f049f95675 |
| libs/ktx-parse.module.js | examples/jsm/libs/ktx-parse.module.js | MIT (ktx-parse, Don McCurdy) | 34a3a68f08db30a353802c5a762c5dcd89a168a1b56567019ef4a7563ceaf4d4 |
| libs/zstddec.module.js | examples/jsm/libs/zstddec.module.js | MIT (zstddec, Don McCurdy) | 5cbf818e842628a4464e748594a6deae18ceddda3c2f541e7b3a0ff5fc7611e2 |
| libs/meshopt_decoder.module.js | examples/jsm/libs/meshopt_decoder.module.js | MIT (meshoptimizer, Arseny Kapoulkine) | 01f48524f4bac6141eaba07e94cc36e7ee56f311796fa6117c159842941b0468 |
| libs/basis/basis_transcoder.js | examples/jsm/libs/basis/basis_transcoder.js | Apache-2.0 (Basis Universal, Binomial) | 8478b5b6d6b74e7d3082b89f6417321d8d1dc0307f2b30d4484bb11b441696a1 |
| libs/basis/basis_transcoder.wasm | examples/jsm/libs/basis/basis_transcoder.wasm | Apache-2.0 (Basis Universal, Binomial) | 6cf17dc889352c42e9acf8897107978d127005fe3386c36a0e3845e27967630a |
| LICENSE-three.txt | LICENSE | — | 4c40a1ef62450b857c3b2aaf294936304cd552d965fbcd9d32d4c5bcf4ba4454 |

Licences of the code bundled in the add-ons (ktx-parse, zstddec, meshoptimizer,
Basis Universal): [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

The modules import `three` by its bare name; `walkthrough-gltf.html` maps it to
`./vendor/three.module.min.js` with an import map. No file was edited.

Reproduce:

```sh
npm pack three@0.169.0 && tar xzf three-0.169.0.tgz
sha256sum package/examples/jsm/loaders/GLTFLoader.js   # compare with the table
```
