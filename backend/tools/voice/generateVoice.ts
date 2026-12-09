import '../../src/config/loadEnv.js';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Turns the app's texts into audio files, one folder per language, read by a
 * female voice:
 *
 *   ar  Tunisian Arabic  Azure ar-TN-ReemNeural, or ElevenLabs (VOICE_PROVIDER_AR=elevenlabs)
 *   fr  French           Azure fr-FR-DeniseNeural
 *   en  English          Azure en-GB-SoniaNeural
 *
 *   npm run voice:generate                     every language, only changed messages
 *   npm run voice:generate -- --lang ar        one language
 *   npm run voice:generate -- --all            everything again
 *   npm run voice:generate -- --lang ar --only sell_or_keep   just these messages
 *
 * Each language can use either provider: VOICE_PROVIDER_<AR|FR|EN> = azure | elevenlabs.
 * Keys (.env): AZURE_SPEECH_KEY + AZURE_SPEECH_REGION, ELEVENLABS_API_KEY + ELEVENLABS_VOICE_ID.
 * They are used here, at development time only: the app ships the MP3 files
 * and never talks to Azure or ElevenLabs.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');

export type Language = 'ar' | 'fr' | 'en';
export type Provider = 'azure' | 'elevenlabs';

export const LANGUAGES: Record<Language, { azureVoice: string; xmlLang: string }> = {
  ar: { azureVoice: 'ar-TN-ReemNeural', xmlLang: 'ar-TN' },
  fr: { azureVoice: 'fr-FR-DeniseNeural', xmlLang: 'fr-FR' },
  en: { azureVoice: 'en-GB-SoniaNeural', xmlLang: 'en-GB' },
};

/** Which provider reads a language: VOICE_PROVIDER_AR etc., Azure by default. */
export function providerFor(lang: Language, env: NodeJS.ProcessEnv = process.env): Provider {
  const value = (env[`VOICE_PROVIDER_${lang.toUpperCase()}`] ?? 'azure').trim().toLowerCase();
  if (value !== 'azure' && value !== 'elevenlabs') {
    throw new Error(`VOICE_PROVIDER_${lang.toUpperCase()} must be "azure" or "elevenlabs", not "${value}"`);
  }
  return value;
}

/**
 * Which provider reads the number pieces of a language: VOICE_PROVIDER_AR_NUMBERS
 * etc., the language's own provider by default. Every piece of a number uses the
 * same voice, so a number never switches voice halfway through.
 */
export function numbersProviderFor(lang: Language, env: NodeJS.ProcessEnv = process.env): Provider {
  const name = `VOICE_PROVIDER_${lang.toUpperCase()}_NUMBERS`;
  const value = env[name]?.trim().toLowerCase();
  if (!value) return providerFor(lang, env);
  if (value !== 'azure' && value !== 'elevenlabs') throw new Error(`${name} must be "azure" or "elevenlabs", not "${value}"`);
  return value;
}

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function buildTexts(script: Record<string, unknown>, arb: Record<string, unknown>): Map<string, string> {
  const texts = new Map<string, string>();
  for (const [voiceKey, arbKeys] of Object.entries(script)) {
    if (voiceKey.startsWith('_')) continue;
    if (!Array.isArray(arbKeys) || arbKeys.length === 0) throw new Error(`${voiceKey}: expected a list of text keys`);
    const parts = arbKeys.map((k) => {
      const t = arb[k];
      if (typeof t !== 'string') throw new Error(`${voiceKey}: no text "${k}" in the language file`);
      return t.trim();
    });
    // A pause between texts: a full stop unless the text already ends a sentence.
    texts.set(voiceKey, parts.map((p) => (/[.!?؟،]$/.test(p) ? p : `${p}.`)).join(' '));
  }
  return texts;
}

/**
 * Number pieces (voice_numbers.json): words like «واحد و عشرين» or «كيلو و»
 * that the app plays one after another to read a weight, a price or a date.
 * Never shown on screen, so their texts live there rather than in the .arb files.
 */
export function numberTexts(numbers: Record<string, unknown>, lang: Language): Map<string, string> {
  const texts = new Map<string, string>();
  for (const [key, byLang] of Object.entries(numbers)) {
    if (key.startsWith('_')) continue;
    const t = (byLang as Record<string, unknown>)[lang];
    if (typeof t !== 'string' || !t.trim()) throw new Error(`${key}: no ${lang} text in voice_numbers.json`);
    texts.set(key, t.trim()); // no full stop: pieces are joined into one sentence
  }
  return texts;
}

/**
 * Spoken spellings (voice_pronunciation.json) replace the screen texts they
 * name, e.g. «تْبِيعْ وَلّا تْخَلِّي؟» so the voice says "tbi3 walla tkhalli"
 * rather than formal Arabic. Every message using that text is read that way.
 */
export function withPronunciation(arb: Record<string, unknown>, spoken: Pronunciation, lang: Language): Record<string, unknown> {
  const own = (spoken.texts?.[lang] ?? {}) as Record<string, unknown>;
  const out = { ...arb };
  for (const [key, text] of Object.entries(own)) {
    if (typeof arb[key] !== 'string') throw new Error(`voice_pronunciation.json: no text "${key}" in the ${lang} language file`);
    if (typeof text !== 'string' || !text.trim()) throw new Error(`voice_pronunciation.json: ${lang}.${key} should be a text`);
    out[key] = text;
  }
  return out;
}

export interface Pronunciation {
  texts?: Partial<Record<Language, Record<string, unknown>>>;
  words?: Partial<Record<Language, Record<string, unknown>>>;
}

/**
 * Word spellings (voice_pronunciation.json "words"), e.g. «قوارير» → «قَوَارِيرْ»
 * so the voice says "9awarir", not "gawarir". Applied to every spoken text,
 * number pieces included; «القوارير» is covered too.
 */
export function withWords(text: string, spoken: Pronunciation, lang: Language): string {
  let out = text;
  for (const [word, said] of Object.entries(spoken.words?.[lang] ?? {})) {
    if (typeof said !== 'string' || !said.trim()) throw new Error(`voice_pronunciation.json: words.${lang}.${word} should be a text`);
    out = out.split(word).join(said);
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Free tiers throttle bursts: wait and retry when the service asks. */
async function withRetry(name: string, call: () => Promise<Response>): Promise<Buffer> {
  for (let attempt = 0; ; attempt++) {
    const res = await call();
    if ((res.status === 429 || res.status >= 500) && attempt < 6) {
      const waitS = Number(res.headers.get('retry-after')) || 2 ** attempt * 2;
      console.log(`… ${name} is busy (${res.status}), retrying in ${waitS}s`);
      await sleep(waitS * 1000);
      continue;
    }
    if (!res.ok) throw new Error(`${name} answered ${res.status} ${res.statusText}: ${await res.text()}`);
    return Buffer.from(await res.arrayBuffer());
  }
}

export interface SpeechContext {
  previous?: string;
  next?: string;
}

/**
 * Messages read with their neighbours (in voice_script order) as unspoken
 * context, e.g. "screen_scan_card": a short sentence alone is delivered
 * differently than inside a longer reading; the context makes it sound the same.
 */
export function contextFor(voiceKey: string, texts: Map<string, string>, keys: Set<string>): SpeechContext | undefined {
  if (!keys.has(voiceKey)) return undefined;
  const order = [...texts.keys()];
  const i = order.indexOf(voiceKey);
  return { previous: i > 0 ? texts.get(order[i - 1]!) : undefined, next: texts.get(order[i + 1]!) };
}

export const parseKeyList = (value: string | undefined) =>
  new Set((value ?? '').split(',').map((k) => k.trim()).filter(Boolean));

interface Voice {
  /** Identifies provider + voice (+ model) of a message, so changing any regenerates its file. */
  idFor(voiceKey: string): string;
  /** context: the texts around this one, read as unspoken context (ElevenLabs only). */
  synthesize(text: string, voiceKey: string, context?: SpeechContext): Promise<Buffer>;
}

function requireEnv(...names: string[]): string[] {
  const missing = names.filter((n) => !process.env[n]?.trim());
  if (missing.length) throw new Error(`Set ${missing.join(' and ')} in .env`);
  return names.map((n) => process.env[n]!.trim());
}

/** An Azure voice name such as ar-LY-ImanNeural; its locale is the first two parts. */
export function azureLocaleOf(voiceName: string): string {
  const m = /^([a-z]{2,3}-[A-Z]{2})-[A-Za-z]+/.exec(voiceName.trim());
  if (!m) throw new Error(`"${voiceName}" is not an Azure voice name like ar-LY-ImanNeural`);
  return m[1]!;
}

/**
 * Where the speech ends in a 16-bit mono PCM WAV, in seconds: the last moment
 * louder than 3 % of the loudest sample. Azure pads short files to ~1.8 s.
 */
export function speechEndSeconds(wav: Buffer): number {
  let pos = 12;
  let rate = 24000;
  while (pos + 8 <= wav.length) {
    const id = wav.toString('ascii', pos, pos + 4);
    const size = wav.readUInt32LE(pos + 4);
    if (id === 'fmt ') rate = wav.readUInt32LE(pos + 12);
    if (id === 'data') {
      const start = pos + 8;
      const end = Math.min(wav.length, start + size) & ~1;
      let peak = 0;
      for (let i = start; i < end; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
      const floor = peak * 0.03;
      for (let i = end - 2; i >= start; i -= 2) if (Math.abs(wav.readInt16LE(i)) > floor) return (i - start) / 2 / rate;
      return 0;
    }
    pos += 8 + size + (size & 1);
  }
  throw new Error('not a PCM WAV file');
}

const MP3_BITRATES: Record<'1' | '2', number[]> = {
  '1': [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  '2': [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const MP3_RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** Keeps the MP3 frames that cover the first [seconds]; frames are whole ~24 ms blocks. */
export function truncateMp3(mp3: Buffer, seconds: number): Buffer {
  let i = 0;
  if (mp3.toString('ascii', 0, 3) === 'ID3') {
    i = 10 + (((mp3[6]! & 127) << 21) | ((mp3[7]! & 127) << 14) | ((mp3[8]! & 127) << 7) | (mp3[9]! & 127));
  }
  let t = 0;
  while (i + 4 <= mp3.length && t < seconds) {
    if (mp3[i] !== 0xff || (mp3[i + 1]! & 0xe0) !== 0xe0) throw new Error(`unexpected MP3 data at byte ${i}`);
    const version = (mp3[i + 1]! >> 3) & 3; // 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5
    const bitrate = MP3_BITRATES[version === 3 ? '1' : '2'][mp3[i + 2]! >> 4]! * 1000;
    const rate = MP3_RATES[version]![(mp3[i + 2]! >> 2) & 3]!;
    const padding = (mp3[i + 2]! >> 1) & 1;
    const samples = version === 3 ? 1152 : 576;
    i += Math.floor(((version === 3 ? 144 : 72) * bitrate) / rate) + padding;
    t += samples / rate;
  }
  return mp3.subarray(0, Math.min(i, mp3.length));
}

/**
 * tight: no silence before or after the words (Azure pads each file with over
 * a second). Used for number pieces, which are played one after another.
 */
function azureVoice(lang: Language, voiceName?: string, tight = false): Voice {
  const [key, region] = requireEnv('AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION');
  const name = voiceName?.trim() || LANGUAGES[lang].azureVoice;
  const xmlLang = voiceName?.trim() ? azureLocaleOf(name) : LANGUAGES[lang].xmlLang;
  const request = (text: string, format: string) =>
    withRetry('Azure', () =>
      fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': key!,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': format,
          'User-Agent': 'qatra-voice-generator',
        },
        body:
          `<speak version="1.0" xml:lang="${xmlLang}" xmlns="http://www.w3.org/2001/10/synthesis" ` +
          `xmlns:mstts="https://www.w3.org/2001/mstts"><voice name="${name}">` +
          (tight
            ? '<mstts:silence type="Leading-exact" value="0ms"/><mstts:silence type="Tailing-exact" value="0ms"/>'
            : '') +
          `${escapeXml(text)}</voice></speak>`,
      }),
    );
  return {
    idFor: () => `azure:${name}${tight ? ':tight2' : ''}`,
    synthesize: async (text) => {
      const mp3 = await request(text, 'audio-24khz-48kbitrate-mono-mp3');
      if (!tight) return mp3;
      // Azure still pads files of several words to ~1.8 s: find where the
      // speech ends in the same audio as WAV and drop the silent frames after it.
      const end = speechEndSeconds(await request(text, 'riff-24khz-16bit-mono-pcm'));
      return truncateMp3(mp3, end + 0.12);
    },
  };
}

/**
 * Per-message model choice, e.g. "screen_access=eleven_v3,order_received=eleven_v3":
 * some sentences sound better with another model. Messages not listed use the default.
 */
export function parseModelOverrides(value: string | undefined): Map<string, string> {
  const overrides = new Map<string, string>();
  for (const part of (value ?? '').split(',').map((p) => p.trim()).filter(Boolean)) {
    const m = /^([a-z_]+)\s*=\s*([a-z0-9_]+)$/.exec(part);
    if (!m) throw new Error(`ELEVENLA\_MODEL_OVERRIDES: "${part}" should look like voice_key=model_id`);
    overrides.set(m[1]!, m[2]!);
  }
  return overrides;
}

/** Models that read audio tags such as [calm]; older ones would speak them aloud. */
export const supportsAudioTags = (model: string) => /^eleven_v[34]\b/.test(model);

/** ELEVENLABS_TONE: one audio tag in square brackets, e.g. "[calm]", or nothing. */
export function parseTone(value: string | undefined): string {
  const tone = (value ?? '').trim();
  if (tone && !/^\[[^\[\]]+\]$/.test(tone)) throw new Error(`ELEVENLABS_TONE should look like [calm], not "${tone}"`);
  return tone;
}

function elevenLabsVoice(): Voice {
  const [key, voiceId] = requireEnv('ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID');
  const model = process.env.ELEVENLABS_MODEL_ID?.trim() || 'eleven_v4'; // keeps a designed voice's accent
  // Same voice in every message: with default settings each request varies the
  // timbre (short sentences most). High stability, no style, and a fixed seed
  // keep all files sounding like one person. High stability also makes the
  // delivery calm rather than excited; speed below 1 reads slowly (0.7–1.2).
  const num = (name: string, def: number, min: number, max: number) => {
    const v = Number(process.env[name]?.trim() || def);
    if (!Number.isFinite(v) || v < min || v > max) throw new Error(`${name} must be between ${min} and ${max}`);
    return v;
  };
  const voiceSettings = {
    stability: num('ELEVENLABS_STABILITY', 1, 0, 1),
    similarity_boost: 0.9,
    style: 0,
    use_speaker_boost: true,
    speed: num('ELEVENLABS_SPEED', 0.8, 0.7, 1.2),
  };
  const seed = 4242;
  const overrides = parseModelOverrides(process.env.ELEVENLABS_MODEL_OVERRIDES);
  const modelFor = (voiceKey: string) => overrides.get(voiceKey) ?? model;
  // v3/v4 ignore the speed and style settings; their delivery follows an audio
  // tag instead, e.g. ELEVENLABS_TONE="[calm]" for a quieter, less excited read.
  const tone = parseTone(process.env.ELEVENLABS_TONE);
  const toneFor = (voiceKey: string) => (tone && supportsAudioTags(modelFor(voiceKey)) ? tone : '');
  return {
    idFor: (voiceKey) =>
      `elevenlabs:${voiceId}:${modelFor(voiceKey)}:${JSON.stringify(voiceSettings)}:${seed}` +
      (toneFor(voiceKey) ? `:${toneFor(voiceKey)}` : ''),
    synthesize: (text, voiceKey, context) =>
      withRetry('ElevenLabs', () =>
        fetch(
          `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId!)}?output_format=mp3_44100_64`,
          {
            method: 'POST',
            headers: { 'xi-api-key': key!, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
            body: JSON.stringify({
              text: toneFor(voiceKey) ? `${toneFor(voiceKey)} ${text}` : text,
              model_id: modelFor(voiceKey),
              voice_settings: voiceSettings,
              seed,
              previous_text: context?.previous,
              next_text: context?.next,
            }),
          },
        ),
      ),
  };
}

/** Returns the keys that could not be made this time (e.g. quota used up); they are retried on the next run. */
async function generateLanguage(lang: Language, script: Record<string, unknown>, all: boolean, only?: Set<string>): Promise<string[]> {
  const provider = providerFor(lang);
  const numbersProvider = numbersProviderFor(lang);
  // Number pieces may use their own Azure voice: AZURE_VOICE_AR_NUMBERS=ar-LY-ImanNeural.
  const numbersAzureVoice = process.env[`AZURE_VOICE_${lang.toUpperCase()}_NUMBERS`]?.trim() || undefined;
  const voices = new Map<string, Voice>();
  const voiceOf = (p: Provider, forNumbers: boolean) => {
    const id = forNumbers && p === 'azure' ? 'azure-numbers' : p;
    if (!voices.has(id)) {
      voices.set(
        id,
        p === 'azure' ? azureVoice(lang, forNumbers ? numbersAzureVoice : undefined, forNumbers) : elevenLabsVoice(),
      );
    }
    return voices.get(id)!;
  };
  const arb = JSON.parse(readFileSync(path.join(root, `mobile/lib/l10n/app_${lang}.arb`), 'utf8'));
  const spoken = JSON.parse(readFileSync(path.join(here, 'voice_pronunciation.json'), 'utf8'));
  const texts = buildTexts(script, withPronunciation(arb, spoken, lang));
  const numbers = JSON.parse(readFileSync(path.join(here, 'voice_numbers.json'), 'utf8'));
  const numberKeys = new Set<string>();
  for (const [key, text] of numberTexts(numbers, lang)) {
    if (texts.has(key)) throw new Error(`${key} is both in voice_script.json and voice_numbers.json`);
    texts.set(key, text);
    numberKeys.add(key);
  }
  for (const [key, text] of texts) texts.set(key, withWords(text, spoken, lang));

  const outDir = path.join(root, `mobile/assets/voice/${lang}`);
  const manifestPath = path.join(outDir, 'manifest.json');
  mkdirSync(outDir, { recursive: true });
  const previous: Record<string, string> = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
  const manifest: Record<string, string> = {};
  console.log(`— ${lang}: ${provider}${numbersProvider !== provider ? `, numbers: ${numbersProvider}` : ''}`);
  let made = 0;
  const skipped: string[] = [];
  const contextKeys = provider === 'elevenlabs' ? parseKeyList(process.env.ELEVENLABS_CONTEXT) : new Set<string>();
  for (const [voiceKey, text] of texts) {
    const isNumber = numberKeys.has(voiceKey);
    const voice = voiceOf(isNumber ? numbersProvider : provider, isNumber);
    const context = numberKeys.has(voiceKey) ? undefined : contextFor(voiceKey, texts, contextKeys);
    const contextId = context ? `\ncontext:${context.previous ?? ''}|${context.next ?? ''}` : '';
    const hash = createHash('sha256').update(`${voice.idFor(voiceKey)}\n${text}${contextId}`).digest('hex').slice(0, 16);
    const file = path.join(outDir, `${voiceKey}.mp3`);
    // --only: every other message keeps its file as it is, even if it would change.
    if (only && !only.has(voiceKey)) {
      if (previous[voiceKey]) manifest[voiceKey] = previous[voiceKey]!;
      continue;
    }
    if (!all && previous[voiceKey] === hash && existsSync(file)) {
      manifest[voiceKey] = hash;
      continue;
    }
    let audio: Buffer;
    try {
      audio = await voice.synthesize(text, voiceKey, context);
    } catch (e) {
      // One provider failing (quota, outage) must not block every other message.
      // The old file (if any) stays; its old hash makes the next run try again.
      if (previous[voiceKey]) manifest[voiceKey] = previous[voiceKey]!;
      skipped.push(voiceKey);
      console.warn(`✗ ${lang}/${voiceKey}: ${e instanceof Error ? e.message.slice(0, 160) : e}`);
      continue;
    }
    writeFileSync(file, audio);
    manifest[voiceKey] = hash;
    made++;
    console.log(`✓ ${lang}/${voiceKey}: ${text}`);
    // Save progress after each file, so an interrupted run resumes where it stopped.
    writeFileSync(manifestPath, `${JSON.stringify({ ...previous, ...manifest }, null, 2)}\n`);
    await sleep(300);
  }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  if (only) {
    const unknown = [...only].filter((k) => !texts.has(k));
    if (unknown.length) throw new Error(`--only: no message ${unknown.join(', ')} in ${lang}`);
  }
  console.log(
    `${made} file(s) generated, ${(only?.size ?? texts.size) - made - skipped.length} unchanged` +
      `${skipped.length ? `, ${skipped.length} NOT made (${skipped.join(', ')})` : ''} → mobile/assets/voice/${lang}/`,
  );
  return skipped;
}

async function main() {
  const args = process.argv.slice(2);
  const all = args.includes('--all');
  const langArg = args.includes('--lang') ? args[args.indexOf('--lang') + 1] : undefined;
  if (langArg !== undefined && !(langArg in LANGUAGES)) throw new Error(`--lang must be one of ${Object.keys(LANGUAGES).join(', ')}`);
  const langs = langArg ? [langArg as Language] : (Object.keys(LANGUAGES) as Language[]);
  const script = JSON.parse(readFileSync(path.join(here, 'voice_script.json'), 'utf8'));
  // --only sell_or_keep,screen_scan_card: make just these messages, leave every other file alone.
  const only = args.includes('--only') ? parseKeyList(args[args.indexOf('--only') + 1]) : undefined;
  if (only && only.size === 0) throw new Error('--only needs message names, e.g. --only sell_or_keep');
  let missing = 0;
  for (const lang of langs) missing += (await generateLanguage(lang, script, all, only)).length;
  if (missing) {
    console.error(`${missing} message(s) could not be made; run again later to finish them.`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
