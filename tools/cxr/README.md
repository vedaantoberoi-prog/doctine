# Chest X-ray research build

Only for evaluation on de-identified fixtures. Read public/dicom/ai/NOTICE.txt for scope and known limitations. Do not interpret a missing overlay as a negative diagnosis.

## Conversion
From the app root use Python 3.12 with torch 2.7.1 CPU, numpy and onnx 1.17.0. Place the pinned original weights identified in NOTICE.txt at ../cxr.bin. Run `python tools/cxr/export.py`. The converter verifies the weight digest before loading tensors. It produces a temporary ../orig.onnx and two chunks in ../cxmodel. Check the concatenated digest against the one pinned in localize.js. Only release a new conversion after separately evaluating it. Runtime is the WASM-only build of onnxruntime-web 1.20.1.

## Evaluation
Browser checks use Playwright Chromium, a preview server at DOCTINE_BASE (default http://127.0.0.1:8192), and two local fixtures. Run `node tests/browser/research.test.mjs` from the app root. Use only test data that you have permission to process. Never commit images, masks or personal identifiers.

For the original smoke test, ../test-3.dcm and ../test-4.dcm are 8-bit grayscale MONOCHROME2 Part 10 DX wrappers of the fourth positive and first negative images respectively in the SIIM educational subset test parquet. The AP/PA and CHEST metadata required to exercise the app gate was supplied for testing and was not verified from original DICOM headers. No SEG or target mask is passed to the app. The two images were selected after inspecting development outputs. This test checks integration only.

The separate small comparison uses 24 positive and 24 negative images after skipping the first five per class in parquet order. Compare the binary overlay in the source image grid to the supplied mask using Dice = twice the intersection divided by the combined mask sizes. Report mean Dice over positive cases including zero for misses. This comparison is neither independent clinical validation nor a basis for tuning production thresholds.
