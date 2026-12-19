# Vendored code

Third-party files that the editor loads for on-device transcription only.
Exported Canvas packages never include them. The optional build fetches Transformers.js and WebAssembly from pinned npm releases. Tests verify the hashes of the files present.

| File | From | Version | License | SHA-256 |
|---|---|---|---|---|
| `transformers/transformers.js` | npm `@huggingface/transformers` `dist/transformers.js` (includes ONNX Runtime Web JavaScript) | 4.3.2 | Apache-2.0 (`transformers/LICENSE`); ONNX Runtime: MIT | `f9e04d8c2f7839e32b0b6cf8f63ae1d0e13b06b453fddffdb9a1f595a4c733b1` |
| `ort/ort-wasm-simd-threaded.asyncify.mjs` | npm `onnxruntime-web` `dist/` | 1.31.0-dev.20260914-8d85527a0 | MIT (Microsoft) | `0966b6105cd936744498aa60df7a22cbd47af3374dbc64a9ab561c08a71e3611` |
| `ort/ort-wasm-simd-threaded.asyncify.wasm` | npm `onnxruntime-web` `dist/`, fetched by `npm run fetch-transcriber` | 1.31.0-dev.20260914-8d85527a0 | MIT (Microsoft) | `49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082` |
| `whisper/whisper-small/` | Hugging Face `Xenova/whisper-small` (multilingual, 99 languages), fetched by `npm run fetch-transcriber` | pinned in `tools/transcriber.lock.json` | MIT (OpenAI Whisper) | per file in the lock file |

The ONNX Runtime version is the one Transformers.js 4.3.2 was built against.
Its bundle loads the `asyncify` build of the runtime, so that is the one vendored.
Do not edit these files. To upgrade, replace them from the new release and
update this table and `tools/fetch-transcriber.mjs`.
