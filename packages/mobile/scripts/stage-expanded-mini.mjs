import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mobile = path.resolve(import.meta.dirname, '..');
export const target = path.resolve(mobile, '../../build/expanded-mini-assets/v05');
const pins = JSON.parse(readFileSync(path.join(mobile, 'src/voice/v05/bundled-integrity.json')));
const models = JSON.parse(readFileSync(path.join(mobile, 'src/voice/v05/data.json'))).models;
const accepted = ['english-rc', 'filipino'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

const planSource = path.join(mobile, 'native/piper-plans');
function executionPlans(write) {
  const recipes = JSON.parse(readFileSync(path.join(planSource, 'plans.json')));
  const hashes = {};
  for (const id of accepted) {
    if (recipes[id].sourceSha256 !== models[id].sha256) throw Error('Piper plan source hash differs: ' + id);
    for (const stage of ['encoder','decoder']) {
      const key = `models/${id}/piper-v3-${stage}.plan`;
      const dest = path.join(target, key);
      const bytes = write ? gunzipSync(readFileSync(path.join(planSource, `${id}-${stage}.plan.gz`))) : readFileSync(dest);
      hashes[key] = recipes[id].plans[stage];
      if (sha(bytes) !== hashes[key]) throw Error('Piper execution plan differs: ' + key);
      if (write) writeFileSync(dest, bytes);
    }
    // A new graph format can be staged over an older checkout's generated assets.
    const dest = path.join(target, 'models', id);
    for (const name of readdirSync(dest)) {
      if (!/^piper-v[0-9]+-(encoder|decoder)\.plan$/.test(name) || hashes[`models/${id}/${name}`]) continue;
      if (!write) throw Error('Unexpected staged Piper plan: ' + name);
      rmSync(path.join(dest, name));
    }
  }
  const file = path.join(target, 'plan-pins.json');
  if (write) writeFileSync(file, JSON.stringify(hashes));
  else if (JSON.stringify(JSON.parse(readFileSync(file))) !== JSON.stringify(hashes)) throw Error('Piper execution plan pins differ');
}

export function verifyExpandedMini() {
  executionPlans(false);
  const actualPins = JSON.parse(readFileSync(path.join(target, 'integrity.json')));
  if (JSON.stringify(actualPins) !== JSON.stringify(pins)) throw Error('Bundled voice integrity manifest differs');
  for (const [name, hash] of Object.entries(pins)) {
    if (sha(readFileSync(path.join(target, name))) !== hash) throw Error(`Expanded-mini input mismatch: ${name}`);
  }
  for (const id of accepted) {
    const bytes = readFileSync(path.join(target, `models/${id}/model.onnx`));
    if (bytes.length !== models[id].bytes || sha(bytes) !== models[id].sha256) throw Error(`Model metadata differs: ${id}`);
  }
  const downloads = JSON.parse(readFileSync(path.join(target, 'downloads.json')));
  if (Object.keys(downloads).length || existsSync(path.join(target, 'models/english-r0')) || existsSync(path.join(target, 'models/filipino-r0'))) throw Error('Bundled edition must not contain downloadable/R0 models');
  if (JSON.parse(readFileSync(path.join(target, 'bundled.json'))).models.join() !== accepted.join()) throw Error('Bundled policy mismatch');
}

export function stageExpandedMini() {
  const frontend = process.env.HIRAIA_V05_FRONTEND_INPUTS;
  const weights = process.env.HIRAIA_V05_MODEL_INPUTS;
  if (!frontend || !weights) throw Error('Set HIRAIA_V05_FRONTEND_INPUTS and HIRAIA_V05_MODEL_INPUTS to the verified v05 asset directories');
  for (const [name, hash] of Object.entries(pins)) {
    const source = path.join(name.startsWith('models/') ? weights : frontend, name);
    if (sha(readFileSync(source)) !== hash) throw Error(`Source voice input mismatch: ${name}`);
    const dest = path.join(target, name);
    mkdirSync(path.dirname(dest), { recursive: true });
    copyFileSync(source, dest);
  }
  executionPlans(true);
  writeFileSync(path.join(target, 'integrity.json'), JSON.stringify(pins));
  writeFileSync(path.join(target, 'downloads.json'), '{}');
  writeFileSync(path.join(target, 'bundled.json'), JSON.stringify({ schema: 1, models: accepted }));
  verifyExpandedMini();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) verifyExpandedMini(); else stageExpandedMini();
  console.log('Both included expanded-mini models and their frontend match the accepted SHA-256 pins.');
}
