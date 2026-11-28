'use strict';

const { setFlagsFromString } = require('node:v8');
setFlagsFromString('--no-incremental-marking --liftoff-only --wasm-tiering-budget=2147483647 --wasm-lazy-compilation');

const fs = require('node:fs');
const INPUT_BUFFER_OFFSET = 5963776;

const wasmInstance = new WebAssembly.Instance(
  new WebAssembly.Module(fs.readFileSync(__dirname + '/diff-engine.wasm'))
);
const { memory, processCasesJson } = wasmInstance.exports;

const inputFilePath = (process.env.MAKEFUN_INPUT_DIR ?? '/input') + '/cases.json';
const outputFilePath = (process.env.MAKEFUN_OUTPUT_DIR ?? '/output') + '/answers.json';

const inputFd = fs.openSync(inputFilePath, 'r');
const inputSize = fs.fstatSync(inputFd).size;
const outputOffset = (INPUT_BUFFER_OFFSET + inputSize + 64) & ~15;
const requiredMemoryBytes = outputOffset + (inputSize >>> 1) + 524288;
if (requiredMemoryBytes > memory.buffer.byteLength) {
  memory.grow(((requiredMemoryBytes - memory.buffer.byteLength + 65535) >>> 16) + 2);
}

let memoryBytes = new Uint8Array(memory.buffer);
let bytesRead = 0;
while (bytesRead < inputSize) {
  const chunkBytes = fs.readSync(inputFd, memoryBytes, INPUT_BUFFER_OFFSET + bytesRead, inputSize - bytesRead, bytesRead);
  if (chunkBytes <= 0) break;
  bytesRead += chunkBytes;
}
fs.closeSync(inputFd);

const outputLength = processCasesJson(INPUT_BUFFER_OFFSET, bytesRead, outputOffset);
if (outputLength >= 0) {
  if (memoryBytes.buffer !== memory.buffer) memoryBytes = new Uint8Array(memory.buffer);
  const outputFd = fs.openSync(outputFilePath, 'w', 0o644);
  let bytesWritten = 0;
  while (bytesWritten < outputLength) {
    bytesWritten += fs.writeSync(outputFd, memoryBytes, outputOffset + bytesWritten, outputLength - bytesWritten);
  }
  fs.closeSync(outputFd);
} else {
  require('./diff-fallback.cjs').runFallback(Buffer.from(memory.buffer, INPUT_BUFFER_OFFSET, bytesRead).toString('utf8'), outputFilePath);
}
