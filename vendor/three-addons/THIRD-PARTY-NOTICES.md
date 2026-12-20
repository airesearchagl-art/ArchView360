# Third-party notices (vendor/three-addons)

The add-ons in this folder come unmodified from `three@0.169.0` (see README.md).
three.js itself is under the MIT License: [LICENSE-three.txt](LICENSE-three.txt).
Some of the files bundle code from other projects, under their own licences:

| File | Project | Licence | Licence text |
|---|---|---|---|
| libs/ktx-parse.module.js | ktx-parse (Don McCurdy) | MIT | below |
| libs/meshopt_decoder.module.js | meshoptimizer (Arseny Kapoulkine) | MIT | below |
| libs/zstddec.module.js | zstddec (Don McCurdy) | MIT | upstream: https://github.com/donmccurdy/zstddec/blob/main/LICENSE |
| libs/basis/basis_transcoder.js, .wasm | Basis Universal (Binomial LLC) | Apache-2.0 | upstream: https://github.com/BinomialLLC/basis_universal/blob/master/LICENSE ; licence text: https://www.apache.org/licenses/LICENSE-2.0 |

The ktx-parse and meshoptimizer texts below were copied from the LICENSE files of
their npm packages (ktx-parse 1.1.0, meshoptimizer 1.2.0): the same projects,
authors and licences as the copies bundled in three@0.169.0. The full texts for
zstddec and Basis Universal were not available offline when this file was
written; they are at the upstream locations above.

## ktx-parse

```
The MIT License (MIT)

Copyright (c) 2020 Don McCurdy

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## meshoptimizer

```
MIT License

Copyright (c) 2016-2026 Arseny Kapoulkine

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
