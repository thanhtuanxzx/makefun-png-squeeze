# makefun-png-squeeze

Lossless screenshot compression for the [Make.fun PNG squeeze bounty](https://make.fun/bounty/png-squeeze-01-run-20261127). The encoder tests lossless colour formats, row filters, and zlib settings and keeps the smallest PNG. It preserves RGB values even for fully transparent pixels.

Run with Node.js 22. The default input and output roots are /input and /output. Set MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR to run on the practice inputs locally.

    node main.ts

The included image helpers and baseline encoder come from the MIT-licensed starter kit. See LICENSE and NOTICE.
