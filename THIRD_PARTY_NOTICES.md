# Third-party notices

`npm run vendor` places these files in `public/vendor/` (not committed to git):

- **@mediapipe/tasks-vision 1.2.3** (`vision_bundle.mjs`, `vision_wasm_internal.*`, `vision_wasm_module_internal.*`): Copyright Google LLC, Apache License 2.0.
- **@fontsource/archivo 5.3.0** (`archivo-5.3.0/archivo-latin-*-normal.woff2`): Copyright 2020 The Archivo Project Authors, SIL Open Font License 1.1 (full text in the package's `LICENSE`).
- **MediaPipe Pose Landmarker models** (`pose_landmarker_full.task`, `pose_landmarker_heavy.task`, version 1): Copyright Google LLC, Apache License 2.0. See the [model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf).

Runtime dependency: **@anthropic-ai/sdk** (MIT).

These are committed to git, in `public/js/`:

- **MoveKit Exercise Database** (`muscle-data.js`): Exercise data by [MoveKit](https://movekit.com), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changed: reduced to the muscles of the exercises in our catalogue. The results screen carries the credit too.
- **@movekit-dev/muscle-map 1.0.0** (`muscle-paths.js`): MIT License, below.

```
MIT License

Copyright (c) 2026 MoveKit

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
