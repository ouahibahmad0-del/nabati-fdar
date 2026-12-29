/**
 * lib/gemini.js — الاتصال مع Google Gemini
 * -------------------------------------------------
 * كنستعملوه فجوج بلاصات:
 * 1. تحليل صورة النبتة (vision).
 * 2. سكريبت الترجمة scripts/translate-content.js
 *
 * المفتاح كيتقرا من GEMINI_API_KEY فـ .env
 */

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

function apiKey() {
  return process.env.GEMINI_API_KEY || '';
}

function isEnabled() {
  return Boolean(apiKey());
}

function modelName() {
  return DEFAULT_MODEL;
}

/**
 * نطلب من Gemini يرجع JSON منظم.
 * @param {object} options
 * @param {string} options.prompt
 * @param {{ data: string, mimeType: string }} [options.image] base64
 * @param {object} [options.schema]
 * @param {number} [options.temperature]
 * @param {number} [options.maxOutputTokens]
 * @param {number} [options.timeoutMs]
 */
async function generateJson(options) {
  const key = apiKey();
  if (!key) {
    const error = new Error('GEMINI_API_KEY ماشي مضبوط');
    error.code = 'NO_KEY';
    throw error;
  }

  const parts = [{ text: options.prompt }];
  if (options.image) {
    parts.push({
      inline_data: {
        mime_type: options.image.mimeType,
        data: options.image.data,
      },
    });
  }

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: options.temperature ?? 0.2,
      responseMimeType: 'application/json',
      ...(options.maxOutputTokens ? { maxOutputTokens: options.maxOutputTokens } : {}),
      ...(options.schema ? { responseSchema: options.schema } : {}),
    },
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 45000);

  let response;
  try {
    response = await fetch(`${API_BASE}/${modelName()}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    const wrapped = new Error(
      error.name === 'AbortError' ? 'الطلب طويل بزاف' : `مشكل فالاتصال: ${error.message}`
    );
    wrapped.code = error.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK';
    throw wrapped;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const error = new Error(`Gemini رجع خطأ ${response.status}: ${text.slice(0, 400)}`);
    error.code = 'HTTP';
    error.status = response.status;
    throw error;
  }

  const payload = await response.json();
  const candidate = payload.candidates && payload.candidates[0];
  const text = candidate && candidate.content && candidate.content.parts
    ? candidate.content.parts.map((part) => part.text || '').join('')
    : '';

  if (!text) {
    const error = new Error('Gemini ما رجعش نص');
    error.code = 'EMPTY';
    throw error;
  }

  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');

  try {
    return JSON.parse(cleaned);
  } catch {
    const error = new Error('الجواب ماشي JSON صحيح');
    error.code = 'BAD_JSON';
    error.raw = cleaned.slice(0, 500);
    throw error;
  }
}

// ===== تحليل صورة النبتة =====

const ANALYSIS_SCHEMA = {
  type: 'OBJECT',
  properties: {
    plantName: { type: 'STRING' },
    plantScientificName: { type: 'STRING' },
    confidence: { type: 'STRING', enum: ['low', 'medium', 'high'] },
    health: { type: 'STRING' },
    summary: { type: 'STRING' },
    issues: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          severity: { type: 'STRING', enum: ['low', 'medium', 'high'] },
          signs: { type: 'STRING' },
          cause: { type: 'STRING' },
          fix: { type: 'STRING' },
        },
        required: ['title', 'severity', 'signs', 'cause', 'fix'],
      },
    },
    care: { type: 'ARRAY', items: { type: 'STRING' } },
    warning: { type: 'STRING' },
  },
  required: ['plantName', 'confidence', 'health', 'summary', 'issues', 'care', 'warning'],
};

const LANGUAGE_NAMES = {
  darija: 'Moroccan Darija, written in Arabic script',
  ar: 'Modern Standard Arabic',
  fr: 'French',
  en: 'English',
};

function analysisPrompt(lang) {
  const language = LANGUAGE_NAMES[lang] || LANGUAGE_NAMES.darija;

  return `You are a careful horticulture assistant. Analyse the plant photo and answer in ${language}.

Rules:
- If you are not sure about the plant species, say so in plantName and use confidence "low". Never invent a certainty.
- Describe only what is visible or highly plausible from the image.
- Give practical, low-risk advice: light, watering, soil, drainage, hygiene, isolation of a sick plant.
- Never give medical or veterinary advice. Never give pesticide or fertiliser dosages.
- If the image is not a plant, say it clearly in summary and return an empty issues list.
- Keep every text short (max 2 sentences per field).
- "warning" must be one short sentence telling the user this is an automatic, approximate reading and not a substitute for an expert.

Return JSON only, matching this shape:
{
  "plantName": string,
  "plantScientificName": string,
  "confidence": "low" | "medium" | "high",
  "health": string,
  "summary": string,
  "issues": [{ "title": string, "severity": "low" | "medium" | "high", "signs": string, "cause": string, "fix": string }],
  "care": [string],
  "warning": string
}`;
}

async function analyzePlantImage({ buffer, mimeType, lang }) {
  const data = Buffer.from(buffer).toString('base64');

  const result = await generateJson({
    prompt: analysisPrompt(lang),
    image: { data, mimeType },
    schema: ANALYSIS_SCHEMA,
    temperature: 0.25,
    maxOutputTokens: 1600,
    timeoutMs: 60000,
  });

  return {
    plantName: String(result.plantName || ''),
    plantScientificName: String(result.plantScientificName || ''),
    confidence: ['low', 'medium', 'high'].includes(result.confidence) ? result.confidence : 'low',
    health: String(result.health || ''),
    summary: String(result.summary || ''),
    issues: Array.isArray(result.issues)
      ? result.issues.slice(0, 5).map((issue) => ({
          title: String(issue.title || ''),
          severity: ['low', 'medium', 'high'].includes(issue.severity) ? issue.severity : 'medium',
          signs: String(issue.signs || ''),
          cause: String(issue.cause || ''),
          fix: String(issue.fix || ''),
        }))
      : [],
    care: Array.isArray(result.care) ? result.care.slice(0, 6).map(String) : [],
    warning: String(result.warning || ''),
  };
}

module.exports = {
  isEnabled,
  modelName,
  generateJson,
  analyzePlantImage,
  LANGUAGE_NAMES,
};
