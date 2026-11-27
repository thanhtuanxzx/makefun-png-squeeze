import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { constants, deflateSync } from 'node:zlib';
import { decodePng } from './png.mjs';
import { pack } from './pack.mjs';
import { filtered, formsOf, pngOfForm, screen } from './scale.mjs';

function compress(image) {
  const { rgba, width, height } = image;
  const screened = screen(rgba, width, height, { brute: false });
  let best = pack(rgba, width, height);
  const ranked = [{ form: screened.form, data: screened.data, estimate: screened.bytes }];

  for (const form of formsOf(rgba)) {
    for (const filter of form.filters) {
      if (filter === 'brute') continue;
      const data = filtered(form.samples, width, height, form.bpp, filter);
      const stream = deflateSync(data, { level: 4 });
      const estimate = stream.length + (form.plte?.length ?? 0) + (form.trns?.length ?? 0);
      ranked.push({ form, data, estimate });
      ranked.sort((a, b) => a.estimate - b.estimate);
      if (ranked.length > 3) ranked.pop();
    }
  }

  const defaultPng = pngOfForm(width, height, screened.form, screened.zlib);
  if (defaultPng.length < best.length) best = defaultPng;
  for (const { form, data } of ranked) {
    for (const strategy of [constants.Z_DEFAULT_STRATEGY, constants.Z_FILTERED]) {
      for (const memLevel of [8, 9]) {
        const candidate = pngOfForm(width, height, form, deflateSync(data, { level: 9, memLevel, strategy }));
        if (candidate.length < best.length) best = candidate;
      }
    }
  }
  return best;
}

const input = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(input).filter(name => /^i\d{3}$/.test(name)).sort()) {
  const image = decodePng(readFileSync(join(input, id, 'image.png')));
  if (!image.ok) throw new Error(id + ': ' + image.why);
  mkdirSync(join(output, id), { recursive: true });
  writeFileSync(join(output, id, 'image.png'), compress(image));
}
