import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReadModelResponse } from './readResponse.ts';

test('parseReadModelResponse parses valid JSON and preserves structured fields', () => {
  const res = parseReadModelResponse(
    JSON.stringify({
      category: 'medicine',
      fields: {
        name: '  Dolo 650  ',
        expiry_raw: 'EXP 08/2026',
        mrp: 34.5,
      },
      confidence: 0.92,
      needs_reframe: false,
    })
  );

  assert.equal(res.category, 'medicine');
  assert.equal(res.fields.name, 'Dolo 650');
  assert.equal(res.fields.expiry_raw, 'EXP 08/2026');
  assert.equal(res.fields.mrp, 34.5);
  assert.equal(res.confidence, 0.92);
  assert.equal(res.needs_reframe, false);
});

test('parseReadModelResponse strips markdown code fences and clamps confidence', () => {
  const res = parseReadModelResponse(
    '```json\n{"category":"currency","fields":{"denomination":500},"confidence":1.4,"needs_reframe":false}\n```'
  );
  assert.equal(res.category, 'currency');
  assert.equal(res.fields.denomination, 500);
  assert.equal(res.confidence, 1);
  assert.equal(res.needs_reframe, false);
});

test('parseReadModelResponse safely falls back on malformed JSON, arrays, and invalid categories', () => {
  const malformed = parseReadModelResponse('{broken json');
  assert.equal(malformed.category, 'unknown');
  assert.equal(malformed.confidence, 0);
  assert.equal(malformed.needs_reframe, true);
  assert.equal(malformed.reframe_hint, 'unreadable');

  const arr = parseReadModelResponse('["currency", 500]');
  assert.equal(arr.category, 'unknown');
  assert.equal(arr.needs_reframe, true);

  const badCat = parseReadModelResponse(
    JSON.stringify({
      category: 'passport',
      fields: {},
      confidence: 0.85,
    })
  );
  assert.equal(badCat.category, 'unknown');
  assert.equal(badCat.needs_reframe, true);
});
