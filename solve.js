import { createRequire } from 'node:module';

const { runSingle } = createRequire(import.meta.url)('./diff-fallback.cjs');

export function run(input) {
  return runSingle(input);
}
