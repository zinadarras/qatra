import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  azureLocaleOf,
  buildTexts,
  contextFor,
  LANGUAGES,
  numberTexts,
  numbersProviderFor,
  parseKeyList,
  parseModelOverrides,
  parseTone,
  providerFor,
  speechEndSeconds,
  supportsAudioTags,
  truncateMp3,
  withPronunciation,
  withWords,
  type Language,
} from '../../tools/voice/generateVoice.js';

const root = path.resolve(__dirname, '../../..');
const script = JSON.parse(readFileSync(path.join(root, 'backend/tools/voice/voice_script.json'), 'utf8'));
const arb = JSON.parse(readFileSync(path.join(root, 'mobile/lib/l10n/app_ar.arb'), 'utf8'));

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );
}

describe('voice script (Tunisian audio)', () => {
  const texts = buildTexts(script, arb);

  it('every entry reads existing Arabic texts', () => {
    expect(texts.size).toBeGreaterThan(0);
    for (const t of texts.values()) expect(t.length).toBeGreaterThan(1);
  });

  it('covers every voice key of the app', () => {
    const dart = readFileSync(path.join(root, 'mobile/lib/core/voice/voice_keys.dart'), 'utf8');
    const appKeys = [...dart.matchAll(/=\s*'([a-z_]+)'/g)].map((m) => m[1]!);
    for (const p of ['zhar', 'ward', 'atarchia']) appKeys.push(`product_${p}`);
    expect(appKeys.filter((k) => !texts.has(k))).toEqual([]);
  });

  it('covers everything the app lets her hold to hear', () => {
    const dart = filesUnder(path.join(root, 'mobile/lib')).filter((f) => f.endsWith('.dart'));
    const src = dart.map((f) => readFileSync(f, 'utf8')).join('\n');
    const held = [...src.matchAll(/Hear\.text\('([a-zA-Z]+)'/g)].map((m) => `say_${m[1]}`);
    expect(held.length).toBeGreaterThan(20);
    expect(held.filter((k) => !texts.has(k))).toEqual([]);
  });

  it('covers every voice key the backend can send', () => {
    const src = filesUnder(path.join(root, 'backend/src')).filter((f) => f.endsWith('.ts'));
    const sent = new Set(src.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/'(err_[a-z_]+)'/g)].map((m) => m[1]!)));
    expect([...sent].filter((k) => !texts.has(k))).toEqual([]);
  });

  it('every language has every text, so each language folder is complete', () => {
    for (const lang of Object.keys(LANGUAGES) as Language[]) {
      const langArb = JSON.parse(readFileSync(path.join(root, `mobile/lib/l10n/app_${lang}.arb`), 'utf8'));
      expect([...buildTexts(script, langArb).keys()]).toEqual([...texts.keys()]);
    }
  });

  it('number pieces exist in every language and never clash with screen messages', () => {
    const numbers = JSON.parse(readFileSync(path.join(root, 'backend/tools/voice/voice_numbers.json'), 'utf8'));
    for (const lang of Object.keys(LANGUAGES) as Language[]) {
      const pieces = numberTexts(numbers, lang);
      expect(pieces.size).toBeGreaterThan(150);
      for (let n = 0; n < 100; n++) expect(pieces.has(`num_${n}`)).toBe(true);
      expect([...pieces.keys()].filter((k) => texts.has(k))).toEqual([]);
    }
    expect(numberTexts(numbers, 'ar').get('num_21')).toBe('واحد و عشرين');
  });

  it('has a piece for every name the app builds (spoken.dart)', () => {
    const numbers = JSON.parse(readFileSync(path.join(root, 'backend/tools/voice/voice_numbers.json'), 'utf8'));
    const dart = readFileSync(path.join(root, 'mobile/lib/core/voice/spoken.dart'), 'utf8');
    const units = [...dart.matchAll(/'(unit_[a-z]+)'/g)].map((m) => m[1]!);
    const built = [...units, ...units.map((u) => `${u}_and`).filter((u) => u in numbers)];
    for (let i = 1; i <= 9; i++) built.push(`num_h${i}`, `num_h${i}_and`);
    for (let i = 3; i <= 10; i++) built.push(`num_c${i}`);
    for (let i = 1; i <= 7; i++) built.push(`weekday_${i}`);
    for (let i = 1; i <= 12; i++) built.push(`month_${i}`);
    built.push('num_k1', 'num_k1_and', 'num_k2', 'num_k2_and', 'num_thousands', 'num_thousands_and', 'num_thousand', 'num_thousand_and');
    const dartAll = filesUnder(path.join(root, 'mobile/lib'))
      .filter((f) => f.endsWith('.dart'))
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    built.push(...[...dartAll.matchAll(/'(label_[a-z_]+)'/g)].map((m) => m[1]!));
    expect(units.length).toBeGreaterThan(5);
    expect(built.filter((k) => !(k in numbers))).toEqual([]);
  });

  it('each language is read by Azure unless set to ElevenLabs', () => {
    expect(providerFor('fr', {})).toBe('azure');
    expect(providerFor('ar', { VOICE_PROVIDER_AR: 'ElevenLabs ' })).toBe('elevenlabs');
    expect(() => providerFor('en', { VOICE_PROVIDER_EN: 'google' })).toThrow(/VOICE_PROVIDER_EN/);
  });

  it('number pieces can use another provider than the language', () => {
    expect(numbersProviderFor('ar', { VOICE_PROVIDER_AR: 'elevenlabs' })).toBe('elevenlabs');
    expect(numbersProviderFor('ar', { VOICE_PROVIDER_AR: 'elevenlabs', VOICE_PROVIDER_AR_NUMBERS: 'Azure' })).toBe('azure');
    expect(() => numbersProviderFor('ar', { VOICE_PROVIDER_AR_NUMBERS: 'google' })).toThrow(/VOICE_PROVIDER_AR_NUMBERS/);
  });

  it('finds the locale of an Azure voice name', () => {
    expect(azureLocaleOf('ar-LY-ImanNeural')).toBe('ar-LY');
    expect(azureLocaleOf('ar-EG-Hoda:DragonLatestNeural')).toBe('ar-EG');
    expect(() => azureLocaleOf('Iman')).toThrow(/Azure voice name/);
  });

  it('reads per-message model choices', () => {
    expect([...parseModelOverrides(' screen_access=eleven_v3 , order_received = eleven_v4')]).toEqual([
      ['screen_access', 'eleven_v3'],
      ['order_received', 'eleven_v4'],
    ]);
    expect(parseModelOverrides(undefined).size).toBe(0);
    expect(() => parseModelOverrides('screen_access')).toThrow(/voice_key=model_id/);
  });

  it('adds a tone tag only for models that understand it', () => {
    expect(parseTone(' [calm] ')).toBe('[calm]');
    expect(parseTone(undefined)).toBe('');
    expect(() => parseTone('calm')).toThrow(/\[calm\]/);
    expect(supportsAudioTags('eleven_v4')).toBe(true);
    expect(supportsAudioTags('eleven_v3')).toBe(true);
    expect(supportsAudioTags('eleven_multilingual_v2')).toBe(false);
  });

  it('gives a listed message its neighbours as context', () => {
    const t = new Map([['a', 'one.'], ['b', 'two.'], ['c', 'three.']]);
    const keys = parseKeyList(' b , a');
    expect(contextFor('b', t, keys)).toEqual({ previous: 'one.', next: 'three.' });
    expect(contextFor('a', t, keys)).toEqual({ previous: undefined, next: 'two.' });
    expect(contextFor('c', t, keys)).toBeUndefined();
  });

  it('joins several texts with a pause', () => {
    expect(buildTexts({ k: ['a', 'b'] }, { a: 'واحد', b: 'زوز؟' }).get('k')).toBe('واحد. زوز؟');
  });

  it('rejects a text key that does not exist', () => {
    expect(() => buildTexts({ k: ['missing'] }, {})).toThrow(/missing/);
  });

  it('finds where the speech ends in padded audio', () => {
    const rate = 24000;
    const samples = new Int16Array(rate); // 1 s: 0.5 s of sound, then silence
    for (let i = 0; i < rate / 2; i++) samples[i] = Math.round(8000 * Math.sin(i / 5));
    const data = Buffer.from(samples.buffer);
    const header = Buffer.alloc(44);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(36 + data.length, 4);
    header.write('WAVEfmt ', 8, 'ascii');
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(rate, 24);
    header.writeUInt32LE(rate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36, 'ascii');
    header.writeUInt32LE(data.length, 40);
    expect(speechEndSeconds(Buffer.concat([header, data]))).toBeCloseTo(0.5, 2);
  });

  it('cuts an MP3 after whole frames', () => {
    // MPEG-2 layer III, 48 kbit/s, 24 kHz: 144-byte frames of 24 ms.
    const frame = Buffer.alloc(144);
    frame.set([0xff, 0xf3, 0x64, 0xc4]);
    const mp3 = Buffer.concat(Array.from({ length: 10 }, () => frame));
    expect(truncateMp3(mp3, 0.1).length).toBe(5 * 144);
    expect(truncateMp3(mp3, 5).length).toBe(10 * 144);
  });
});

describe('spoken spellings', () => {
  const spoken = JSON.parse(readFileSync(path.join(root, 'backend/tools/voice/voice_pronunciation.json'), 'utf8'));

  it('the voice reads the spoken spelling, the screen keeps its text', () => {
    const texts = buildTexts(script, withPronunciation(arb, spoken, 'ar'));
    expect(texts.get('sell_or_keep')).toBe('تْبِيعْ وَلّا تْخَلِّي؟');
    expect(arb.sellOrKeep).toBe('تبيعي ولا تخلّي؟');
  });

  it('every spoken spelling names a text that exists', () => {
    for (const lang of Object.keys(LANGUAGES) as Language[]) {
      const langArb = JSON.parse(readFileSync(path.join(root, `mobile/lib/l10n/app_${lang}.arb`), 'utf8'));
      expect(() => withPronunciation(langArb, spoken, lang)).not.toThrow();
    }
    expect(() => withPronunciation(arb, { texts: { ar: { noSuchText: 'x' } } }, 'ar')).toThrow(/noSuchText/);
  });
});

describe('word spellings', () => {
  const spoken = JSON.parse(readFileSync(path.join(root, 'backend/tools/voice/voice_pronunciation.json'), 'utf8'));

  it('«قوارير» is spelled for the voice wherever it appears, with or without «ال»', () => {
    expect(withWords('عبّي القوارير', spoken, 'ar')).toBe('عبّي القَوَارِيرْ');
    expect(withWords('قوارير', spoken, 'ar')).toBe('قَوَارِيرْ');
    expect(withWords('bottles', spoken, 'en')).toBe('bottles');
  });
});
