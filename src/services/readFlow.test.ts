import test from 'node:test';
import assert from 'node:assert/strict';
import {
  READ_CONFIDENCE_THRESHOLD,
  detectReadIntent,
  detectReadFollowUp,
  validateCurrencyDenomination,
  parseExpiry,
  validateReadResult,
  formatReadSpeech,
  formatReadFollowUpSpeech,
} from './readFlow.ts';

test('detectReadIntent matches English, Hindi, Marathi, and Hinglish read phrases and ignores general Q&A', () => {
  assert.equal(detectReadIntent('Read this', 'en'), true);
  assert.equal(detectReadIntent('What note is this?', 'en'), true);
  assert.equal(detectReadIntent('expiry kab hai', 'hi'), true);
  assert.equal(detectReadIntent('ye kya likha hai', 'hi'), true);
  assert.equal(detectReadIntent('padho', 'hi'), true);
  assert.equal(detectReadIntent('वाचून दाखव', 'mr'), true);
  assert.equal(detectReadIntent('ही कोणती नोट आहे', 'mr'), true);
  assert.equal(detectReadIntent('बिल किती आहे?', 'mr'), true);
  assert.equal(detectReadIntent('यह क्या लिखा है', 'hi'), true);

  // Must stay on normal Q&A
  assert.equal(detectReadIntent("Tell me what's in front of me", 'en'), false);
  assert.equal(detectReadIntent('Is there a door ahead?', 'en'), false);
  assert.equal(detectReadIntent('I am ready to walk now', 'en'), false);
  assert.equal(detectReadIntent('Already passed the stairs', 'en'), false);
});

test('detectReadFollowUp handles capture-free follow-ups when lastRead exists without hijacking fresh read requests', () => {
  assert.deepEqual(detectReadFollowUp('aur expiry kab hai?', true), {
    isFollowUp: true,
    topic: 'expiry',
  });
  assert.deepEqual(detectReadFollowUp('price kitna hai?', true), {
    isFollowUp: true,
    topic: 'price',
  });
  assert.deepEqual(detectReadFollowUp('Yes, read more', true), {
    isFollowUp: true,
    topic: 'more',
  });
  assert.deepEqual(detectReadFollowUp('हाँ और पढ़ो', true), {
    isFollowUp: true,
    topic: 'more',
  });

  // Fresh explicit capture requests stay fresh captures even when a prior read is in memory
  assert.equal(detectReadFollowUp('read this', true).isFollowUp, false);
  assert.equal(detectReadFollowUp('वाचून दाखव', true).isFollowUp, false);
  assert.equal(detectReadFollowUp('ही कोणती नोट आहे', true).isFollowUp, false);

  // When nothing is in memory, follow-up detector stays false
  assert.equal(detectReadFollowUp('expiry kab hai?', false).isFollowUp, false);
});

test('validateCurrencyDenomination strictly allows only Indian rupee denominations 10, 20, 50, 100, 200, 500, 2000', () => {
  for (const valid of [10, 20, 50, 100, 200, 500, 2000]) {
    assert.equal(validateCurrencyDenomination(valid), valid);
    assert.equal(validateCurrencyDenomination(`₹ ${valid}`), valid);
  }
  assert.equal(validateCurrencyDenomination(5), null);
  assert.equal(validateCurrencyDenomination(25), null);
  assert.equal(validateCurrencyDenomination(1000), null);
  assert.equal(validateCurrencyDenomination('5000'), null);
  assert.equal(validateCurrencyDenomination('100 or 500'), null);

  const rejected = validateReadResult({
    category: 'currency',
    fields: { denomination: 1000 },
    confidence: 0.95,
    needs_reframe: false,
  });
  assert.equal(rejected.status, 'uncertain');
  assert.equal(rejected.category, 'unknown');
});

test('parseExpiry handles all required formats and month-end expiration comparison', () => {
  const beforeEndOfAug = new Date(2026, 7, 31); // Aug 31, 2026
  const dayAfterAug = new Date(2026, 8, 1); // Sep 1, 2026

  const formats = ['EXP 08/2026', '08/26', 'AUG 2026', '31/08/2026', '08-2026', 'MFG 01/24 EXP 08/26'];
  for (const raw of formats) {
    const onLastDay = parseExpiry(raw, beforeEndOfAug);
    assert.equal(onLastDay.status, 'valid', `expected valid on Aug 31 for "${raw}"`);
    assert.equal(onLastDay.month, 8);
    assert.equal(onLastDay.year, 2026);

    const after = parseExpiry(raw, dayAfterAug);
    assert.equal(after.status, 'expired', `expected expired on Sep 1 for "${raw}"`);
  }

  assert.equal(parseExpiry('13/2026', beforeEndOfAug).status, 'unknown');
  assert.equal(parseExpiry('31/02/2026', beforeEndOfAug).status, 'unknown');
  assert.equal(parseExpiry('unreadable text', beforeEndOfAug).status, 'unknown');
});

test('confidence below READ_CONFIDENCE_THRESHOLD refuses to assert and asks to retake', () => {
  assert.equal(READ_CONFIDENCE_THRESHOLD, 0.6);
  const lowConf = validateReadResult({
    category: 'currency',
    fields: { denomination: 500 },
    confidence: 0.59,
    needs_reframe: false,
  });
  assert.equal(lowConf.status, 'uncertain');

  for (const lang of ['en', 'hi', 'mr'] as const) {
    const speech = formatReadSpeech(lowConf, lang);
    assert.equal(/\d/.test(speech.text), false);
    assert.equal(/500|five hundred|पाँच सौ|पाचशे/.test(speech.text), false);
    assert.ok(speech.text.length > 10);
  }
});

test('formatReadSpeech renders validated fields as clean words in en, hi, and mr without digits or symbols', () => {
  const refDate = new Date(2026, 4, 10); // May 10, 2026

  const currency = validateReadResult(
    {
      category: 'currency',
      fields: { denomination: 500 },
      confidence: 0.91,
      needs_reframe: false,
    },
    refDate
  );
  assert.equal(formatReadSpeech(currency, 'en').text, 'This is a five hundred rupee note.');
  assert.equal(formatReadSpeech(currency, 'hi').text, 'यह पाँच सौ रुपये का नोट है।');
  assert.equal(formatReadSpeech(currency, 'mr').text, 'ही पाचशे रुपयांची नोट आहे.');

  const medicine = validateReadResult(
    {
      category: 'medicine',
      fields: { name: 'Dolo 650', expiry_raw: 'EXP 08/2026', mrp: 35 },
      confidence: 0.88,
      needs_reframe: false,
    },
    refDate
  );

  for (const lang of ['en', 'hi', 'mr'] as const) {
    const out = formatReadSpeech(medicine, lang);
    assert.equal(out.hasMore, true);
    assert.equal(/\d/.test(out.text), false, `no raw digits in ${lang}: ${out.text}`);
    assert.equal(/[₹$/*#_]/.test(out.text), false, `no raw symbols in ${lang}: ${out.text}`);
    assert.equal(/dosage|take \w+ tablet|twice daily/i.test(out.text), false);
  }
  assert.match(formatReadSpeech(medicine, 'en').text, /pharmacist/i);
  assert.match(formatReadSpeech(medicine, 'en').text, /August two thousand twenty six/i);
  assert.match(formatReadSpeech(medicine, 'en').text, /Should I read more\?/i);
  assert.match(formatReadSpeech(medicine, 'hi').text, /फार्मासिस्ट/);
  assert.match(formatReadSpeech(medicine, 'hi').text, /अगस्त दो हज़ार छब्बीस/);
  assert.match(formatReadSpeech(medicine, 'mr').text, /फार्मसिस्ट/);
  assert.match(formatReadSpeech(medicine, 'mr').text, /ऑगस्ट दोन हजार सव्वीस/);

  // Follow-up from memory works without digits/symbols
  const followPriceEn = formatReadFollowUpSpeech(medicine, 'price', 'en');
  assert.match(followPriceEn, /thirty five rupees/i);
  assert.equal(/\d/.test(followPriceEn), false);

  const followMoreHi = formatReadFollowUpSpeech(medicine, 'more', 'hi');
  assert.match(followMoreHi, /पैंतीस रुपये/);
  assert.match(followMoreHi, /फार्मासिस्ट/);
});

test('formatReadSpeech handles expired labels and bills in all three languages', () => {
  const refDate = new Date(2026, 9, 1); // Oct 1, 2026
  const expiredFood = validateReadResult(
    {
      category: 'food_label',
      fields: { name: 'Marie Gold', expiry_raw: '08/26', mrp: 20 },
      confidence: 0.85,
      needs_reframe: false,
    },
    refDate
  );
  assert.match(formatReadSpeech(expiredFood, 'en').text, /expired in August two thousand twenty six/i);
  assert.match(formatReadSpeech(expiredFood, 'hi').text, /अगस्त दो हज़ार छब्बीस में निकल चुकी है/);
  assert.match(formatReadSpeech(expiredFood, 'mr').text, /ऑगस्ट दोन हजार सव्वीस मध्ये संपली आहे/);

  const bill = validateReadResult(
    {
      category: 'bill',
      fields: { name: 'BEST', amount: 1240, due_date: '15/10/2026' },
      confidence: 0.9,
      needs_reframe: false,
    },
    refDate
  );
  const billEn = formatReadSpeech(bill, 'en');
  assert.match(billEn.text, /one thousand two hundred forty rupees/i);
  assert.equal(billEn.hasMore, true);
  assert.match(formatReadFollowUpSpeech(bill, 'due_date', 'en'), /October two thousand twenty six/i);
});
