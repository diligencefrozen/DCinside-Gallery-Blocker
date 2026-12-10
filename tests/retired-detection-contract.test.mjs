import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const exists = file => fs.existsSync(path.join(root, file));

test('retired expression detector has no shipped model, runtime, or injection entry', () => {
  for (const file of ['models/conflict', 'vendor/detector', 'src/offscreen', 'src/content/detection', 'src/background/text-detection.js', 'src/shared/detection-config.js', 'src/shared/detection-tokenizer.js', 'src/ui/shared/text-detection-ui.js']) assert.equal(exists(file), false, file);
  for (const file of ['manifest.json', 'src/background/background-entry.js', 'src/background/content-script-profiles.js', 'src/content/core/feature-loader.js', 'package.json', 'pnpm-lock.yaml', 'scripts/package-extension.mjs']) assert.doesNotMatch(read(file), /onnx|wasm-unsafe-eval|text-detector|detection-config|dcbTextDetection|vendor\/detector|models\/conflict/i, file);
  const context = {};
  vm.runInNewContext(read('src/background/content-script-profiles.js'), context);
  assert.ok(context.DCBContentScriptProfiles.version > 16);
  for (const family of ['chrome', 'firefox']) for (const profile of context.DCBContentScriptProfiles[family]) {
    for (const file of [...(profile.js || []), ...(profile.css || [])]) assert.ok(exists(file), file);
  }
});

test('both settings pages omit the detector and keep keyword and font controls', () => {
  for (const kind of ['popup', 'options']) {
    const html = read(`src/ui/${kind}/${kind}.html`);
    assert.doesNotMatch(html, /공격적 표현 감지|settingsDetection|data-detection-|data-text-detection|dcb-detection-card|detection-config|text-detection-ui/);
    assert.match(html, /keywordTargetListTitle/);
    assert.match(html, /dcbFontFamily/);
  }
});

test('old backup settings cannot restore the detector', () => {
  const source = read('src/ui/options/options.js');
  const backupKeys = source.slice(source.indexOf('const BACKUP_KEYS'), source.indexOf('const PERSISTENT_LOCAL_BACKUP_KEYS'));
  assert.doesNotMatch(backupKeys, /dcbTextDetection/);
  const start = source.indexOf('function parseBackupPayload');
  const end = source.indexOf('function ', start + 9);
  assert.match(source.slice(start, end), /delete sync\.dcbTextDetection/);
  assert.match(source.slice(source.indexOf('async function exportSettings'), start), /delete sync\.dcbTextDetection/);
});
