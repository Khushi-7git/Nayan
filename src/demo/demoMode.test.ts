import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isDemoModeEnabled,
  matchDemoSampleByQuestion,
  parseDemoManifest,
  parseDemoQueryFlag,
  runDemoSamplePipeline,
} from './demoMode';

test('parseDemoQueryFlag and isDemoModeEnabled handle ?demo=1, keyless, offline, and live states', () => {
  assert.equal(parseDemoQueryFlag('?demo=1'), true);
  assert.equal(parseDemoQueryFlag('?foo=bar&demo=true'), true);
  assert.equal(parseDemoQueryFlag('?autostart=1'), false);

  assert.deepEqual(
    isDemoModeEnabled({
      search: '?demo=1',
      keyStatusLoaded: true,
      hasGeminiKey: true,
      isOffline: false,
      userSelectedDemo: false,
    }),
    { enabled: true, reason: 'query_param' }
  );

  assert.deepEqual(
    isDemoModeEnabled({
      search: '',
      keyStatusLoaded: true,
      hasGeminiKey: true,
      isOffline: true,
      userSelectedDemo: false,
    }),
    { enabled: true, reason: 'offline' }
  );

  assert.deepEqual(
    isDemoModeEnabled({
      search: '',
      keyStatusLoaded: true,
      hasGeminiKey: false,
      isOffline: false,
      userSelectedDemo: false,
    }),
    { enabled: true, reason: 'no_gemini_key' }
  );

  assert.deepEqual(
    isDemoModeEnabled({
      search: '',
      keyStatusLoaded: true,
      hasGeminiKey: true,
      isOffline: false,
      userSelectedDemo: false,
    }),
    { enabled: false, reason: null }
  );
});

test('public/demo/manifest.json has all 5 required entries with valid images and runs through validateReadResult + formatReadSpeech', () => {
  const manifestPath = path.resolve(process.cwd(), 'public/demo/manifest.json');
  const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const manifest = parseDemoManifest(raw);

  assert.equal(manifest.items.length, 5);
  assert.deepEqual(
    manifest.items.map((i) => i.id),
    ['note-500', 'note-100', 'medicine-valid', 'medicine-expired', 'food-label']
  );

  const refDate = new Date(2026, 10, 28); // Nov 28, 2026

  for (const item of manifest.items) {
    const assetPath = path.resolve(process.cwd(), 'public', item.image.replace(/^\//, ''));
    assert.equal(fs.existsSync(assetPath), true, `Missing asset file: ${assetPath}`);
    assert.ok(item.questionPhrases.en.length >= 1);
    assert.ok(item.questionPhrases.hi.length >= 1);
    assert.ok(item.questionPhrases.mr.length >= 1);

    for (const lang of ['en', 'hi', 'mr'] as const) {
      const out = runDemoSamplePipeline(item, lang, refDate);
      assert.equal(out.validated.status, 'ok');
      assert.ok(out.speech.length > 5);
      // Confirm word-only speech matches manifest spokenText and contains no ASCII digits
      assert.equal(/\d/.test(out.speech), false, `Digits leaked in ${item.id} (${lang}): ${out.speech}`);
      assert.equal(out.speech, item.spokenText[lang]);
    }
  }

  // Verify medicine expiry distinction (valid vs expired)
  const validMed = runDemoSamplePipeline(manifest.items[2], 'en', refDate);
  assert.equal(validMed.validated.fields.expiry?.status, 'valid');

  const expiredMed = runDemoSamplePipeline(manifest.items[3], 'en', refDate);
  assert.equal(expiredMed.validated.fields.expiry?.status, 'expired');
  assert.match(expiredMed.speech, /expired in January/i);
});

test('matchDemoSampleByQuestion matches phrases across en, hi, mr, and keywords', () => {
  const manifestPath = path.resolve(process.cwd(), 'public/demo/manifest.json');
  const manifest = parseDemoManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
  const items = manifest.items;

  assert.equal(matchDemoSampleByQuestion(items, 'What note is this?', 'en')?.id, 'note-500');
  assert.equal(matchDemoSampleByQuestion(items, 'Read this 100 rupee note', 'en')?.id, 'note-100');
  assert.equal(matchDemoSampleByQuestion(items, 'यह दवा की पट्टी पढ़ो', 'hi')?.id, 'medicine-valid');
  assert.equal(matchDemoSampleByQuestion(items, 'या औषधाची मुदत संपली आहे का?', 'mr')?.id, 'medicine-expired');
  assert.equal(matchDemoSampleByQuestion(items, 'Read this Parle G food label', 'en')?.id, 'food-label');
  assert.equal(matchDemoSampleByQuestion(items, 'Who is the prime minister?', 'en'), null);
});
