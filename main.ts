import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { constants, deflateSync } from 'node:zlib';
import { decodePng } from './png.mjs';
import { pack } from './pack.mjs';
import zopfli from './vendor/zopfli/index.js';
import { filtered, formsOf, pngOfForm, screen } from './scale.mjs';

// Visit frequently adjacent palette entries together. The actual colour and
// alpha tables are remapped with the indices, including invisible RGB values.
function adjacentPalette(form, width) {
  const count = form.plte.length / 3;
  const frequencies = new Uint32Array(count);
  const transitions = new Uint32Array(count * count);
  const samples = form.samples;
  for (let i = 0; i < samples.length; i++) {
    const color = samples[i];
    frequencies[color]++;
    for (const neighbor of [
      i % width === 0 ? color : samples[i - 1],
      i < width ? color : samples[i - width],
    ]) {
      if (neighbor === color) continue;
      transitions[color * count + neighbor]++;
      transitions[neighbor * count + color]++;
    }
  }
  const unused = new Set(frequencies.keys());
  const order = [];
  let previous = -1;
  while (unused.size) {
    let best = -1;
    let bestWeight = -1;
    for (const color of unused) {
      const weight = previous < 0 ? frequencies[color] : transitions[previous * count + color];
      if (weight > bestWeight || (weight === bestWeight && frequencies[color] > frequencies[best])) {
        best = color;
        bestWeight = weight;
      }
    }
    order.push(best);
    unused.delete(best);
    previous = best;
  }
  const plte = new Uint8Array(count * 3);
  const alpha = new Uint8Array(count).fill(255);
  const indices = new Uint8Array(count);
  let lastAlpha = -1;
  order.forEach((old, next) => {
    plte.set(form.plte.subarray(old * 3, old * 3 + 3), next * 3);
    alpha[next] = form.trns?.[old] ?? 255;
    if (alpha[next] !== 255) lastAlpha = next;
    indices[old] = next;
  });
  return {
    ...form, plte, trns: lastAlpha < 0 ? null : alpha.subarray(0, lastAlpha + 1),
    samples: samples.map(color => indices[color]),
  };
}

// Choose a filter per band using measured trial DEFLATE size and recent
// encoded rows as history. Paeth and the original per-row choices stay available.
function bandFiltered(form, width, height) {
  const stride = width * form.bpp;
  const pitch = stride + 1;
  const output = new Uint8Array(height * pitch);
  const choices = [0, 1, 2, 3, 4].map(type =>
    filtered(form.samples, width, height, form.bpp, type));
  choices.push(filtered(form.samples, width, height, form.bpp, 'minsum'));
  const rows = Math.max(1, Math.min(16, Math.floor(32768 / pitch)));
  for (let row = 0; row < height; row += rows) {
    const start = row * pitch;
    const end = Math.min(row + rows, height) * pitch;
    const dictionary = output.subarray(Math.max(0, start - 32768), start);
    let best = choices[0].subarray(start, end);
    let bestLength = Infinity;
    for (const choice of choices) {
      const band = choice.subarray(start, end);
      const length = deflateSync(band, { level: 3, dictionary }).length;
      if (length < bestLength) {
        best = band;
        bestLength = length;
      }
    }
    output.set(best, start);
  }
  return output;
}

async function compress(image) {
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
  let bestInput = { form: screened.form, data: screened.data, size: defaultPng.length };
  if (defaultPng.length < best.length) best = defaultPng;
  for (const { form, data } of ranked) {
    for (const strategy of [constants.Z_DEFAULT_STRATEGY, constants.Z_FILTERED]) {
      for (const memLevel of [8, 9]) {
        const candidate = pngOfForm(width, height, form, deflateSync(data, { level: 9, memLevel, strategy }));
        if (candidate.length < best.length) best = candidate;
        if (candidate.length < bestInput.size) bestInput = { form, data, size: candidate.length };
      }
    }
  }
  let paletteCandidate = screened.form.colourType === 3
    ? { form: screened.form, data: screened.data, bytes: Infinity }
    : null;
  const candidates = [screened.form];
  if (screened.form.colourType === 3) candidates.push(adjacentPalette(screened.form, width));
  for (const form of candidates) {
    const banded = bandFiltered(form, width, height);
    const dataOptions = form === screened.form ? [banded] : [
      banded, filtered(form.samples, width, height, form.bpp, 0),
    ];
    for (const data of dataOptions) {
      const encoded = pngOfForm(width, height, form, deflateSync(data, { level: 9, memLevel: 9 }));
      if (encoded.length < best.length) best = encoded;
      if (encoded.length < bestInput.size) bestInput = { form, data, size: encoded.length };
      if (paletteCandidate && encoded.length < paletteCandidate.bytes) {
        paletteCandidate = { form, data, bytes: encoded.length };
      }
    }
  }
  if (paletteCandidate) {
    const { form, data } = paletteCandidate;
    const stream = await zopfli.zlibAsync(data, { numiterations: 1 });
    const encoded = pngOfForm(width, height, form, stream);
    if (encoded.length < best.length) best = encoded;
  }
  if (!paletteCandidate && bestInput.form.bpp <= 3) {
    const { form, data } = bestInput;
    const stream = await zopfli.zlibAsync(data, { numiterations: 1, blocksplittingmax: 6 });
    const candidate = pngOfForm(width, height, form, stream);
    if (candidate.length < best.length) best = candidate;
  }
  return best;
}

const input = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(input).filter(name => /^i\d{3}$/.test(name)).sort()) {
  const image = decodePng(readFileSync(join(input, id, 'image.png')));
  if (!image.ok) throw new Error(id + ': ' + image.why);
  mkdirSync(join(output, id), { recursive: true });
  writeFileSync(join(output, id, 'image.png'), await compress(image));
}
