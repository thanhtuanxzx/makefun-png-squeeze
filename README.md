# makefun-png-squeeze

Lossless screenshot compression for the [Make.fun PNG squeeze bounty](https://make.fun/bounty/png-squeeze-01-run-20261127). The encoder tests lossless colour formats, row filters, and zlib settings and keeps the smallest PNG. It preserves RGB values even for fully transparent pixels.

Run with Node.js 22. The default input and output roots are /input and /output. Set MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR to run on the practice inputs locally.

    node main.ts

The included image helpers and baseline encoder come from the MIT-licensed starter kit. See LICENSE and NOTICE.

The v2 encoder also tests a palette ordered by neighbouring colours and selects filters in bands of up to 16 rows. Palette candidates are recompressed with the vendored Apache-2.0 @gfx/zopfli 1.0.15 WebAssembly distribution. Its loader uses Node Buffer for base64 decoding in place of an external dependency. See vendor/zopfli/LICENSE.md.

The v3 encoder also tries one Zopfli pass for the strongest grayscale and RGB candidates. Four-channel non-palette images keep the faster zlib path to limit work. Each candidate is retained only if it reduces the encoded size.
