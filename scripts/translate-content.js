#!/usr/bin/env node
/**
 * scripts/translate-content.js — توليد ترجمة المحتوى بـ Gemini
 * -----------------------------------------------------------------
 * كيترجم:
 *   - data/plants.json    (كل الحقول اللي كتبان للمستعمل)
 *   - data/articles.json  (العنوان، الوصف، والمحتوى)
 *   - data/sections.json  (الاسم والوصف)
 *   - data/categories.json
 *
 * وكتتكتب النتيجة فـ data/i18n/content/<lang>.json
 *
 * أمثلة:
 *   npm run translate                    # ar + fr + en، وكيتخطى الموجود
 *   npm run translate -- --lang=fr       # غير الفرنسية
 *   npm run translate -- --lang=ar,en --force
 *   npm run translate -- --only=plants
 *   npm run translate -- --dry-run       # يشوف شحال من طلب بلا ما يترجم
 *
 * المفتاح: GEMINI_API_KEY فـ .env (نفس المفتاح ديال السكان).
 */

require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');
const gemini = require('../lib/gemini');

const ROOT = path.join(__dirname, '..');
const CONTENT_DIR = path.join(ROOT, 'data', 'i18n', 'content');

const LANGS = ['ar', 'fr', 'en'];
const LANGUAGE_NAMES = {
  ar: 'Modern Standard Arabic (العربية الفصحى)',
  fr: 'French (français)',
  en: 'English',
};

// ===== قراءة الحجج =====

function parseArgs(argv) {
  const args = { langs: LANGS.slice(), only: ['plants', 'articles'], force: false, dryRun: false, batch: 2, delay: 4500 };

  for (const raw of argv) {
    const [key, value] = raw.split('=');
    if (key === '--lang' && value) {
      args.langs = value.split(',').map((item) => item.trim()).filter((item) => LANGS.includes(item));
    } else if (key === '--only' && value) {
      args.only = value.split(',').map((item) => item.trim()).filter((item) => ['plants', 'articles', 'sections', 'categories', 'all'].includes(item));
      if (args.only.includes('all')) args.only = ['plants', 'articles', 'sections', 'categories'];
    } else if (key === '--force') {
      args.force = true;
    } else if (key === '--dry-run') {
      args.dryRun = true;
    } else if (key === '--batch' && value) {
      args.batch = Math.max(1, Math.min(4, Number(value) || 2));
    } else if (key === '--delay' && value) {
      args.delay = Math.max(0, Number(value) || 0);
    }
  }

  if (!args.langs.length) args.langs = LANGS.slice();
  return args;
}

const args = parseArgs(process.argv.slice(2));

// ===== البيانات =====

const plants = require(path.join(ROOT, 'data', 'plants.json'));
const articles = require(path.join(ROOT, 'data', 'articles.json'));
const sections = require(path.join(ROOT, 'data', 'sections.json'));
const categories = require(path.join(ROOT, 'data', 'categories.json'));

function loadTarget(lang) {
  const file = path.join(CONTENT_DIR, `${lang}.json`);
  if (!fs.existsSync(file)) {
    return { sections: {}, categories: {}, plants: {}, articles: {} };
  }
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      sections: data.sections || {},
      categories: data.categories || {},
      plants: data.plants || {},
      articles: data.articles || {},
    };
  } catch (error) {
    console.error(`⚠️  ما قدرناش نقراو ${file}: ${error.message}`);
    return { sections: {}, categories: {}, plants: {}, articles: {} };
  }
}

// كتابة آمنة: نكتبو فملف مؤقت ومن بعد نبدلو
function saveTarget(lang, data) {
  const file = path.join(CONTENT_DIR, `${lang}.json`);
  const tmp = `${file}.tmp`;
  const payload = {
    sections: data.sections || {},
    categories: data.categories || {},
    plants: data.plants || {},
    articles: data.articles || {},
  };
  fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

// ===== أدوات صغيرة =====

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const STR = { type: 'STRING' };
const arrayOf = (items) => ({ type: 'ARRAY', items });
const objectOf = (properties, required) => ({
  type: 'OBJECT',
  properties,
  required: required || Object.keys(properties),
});
const optionalObjectOf = (properties) => ({ type: 'OBJECT', properties });

const PLANT_SCHEMA = objectOf(
  {
    id: STR,
    name: STR,
    type: STR,
    shortDescription: STR,
    imageAlt: STR,
    light: objectOf({ level: STR, short: STR, details: STR }),
    watering: objectOf(
      {
        short: STR,
        summer: STR,
        winter: STR,
        method: STR,
        note: STR,
        labels: optionalObjectOf({ summer: STR, winter: STR }),
      },
      ['short', 'summer', 'winter', 'method', 'note']
    ),
    soil: STR,
    difficultyNote: STR,
    humidity: STR,
    growing: optionalObjectOf({ season: STR, planting: STR, harvest: STR, spacing: STR }),
    problems: arrayOf(objectOf({ problem: STR, solution: STR })),
    tips: arrayOf(STR),
    petSafety: objectOf({ note: STR }),
    edibleNote: STR,
  },
  [
    'id',
    'name',
    'type',
    'shortDescription',
    'imageAlt',
    'light',
    'watering',
    'soil',
    'difficultyNote',
    'humidity',
    'problems',
    'tips',
    'petSafety',
  ]
);

const PLANT_BATCH_SCHEMA = objectOf({ plants: arrayOf(PLANT_SCHEMA) });

const ARTICLE_SCHEMA = objectOf({
  slug: STR,
  title: STR,
  excerpt: STR,
  blocks: arrayOf(
    objectOf({
      type: STR,
      text: STR,
      items: arrayOf(STR),
    })
  ),
});

const ARTICLE_BATCH_SCHEMA = objectOf({ articles: arrayOf(ARTICLE_SCHEMA) });

const SECTION_SCHEMA = objectOf({
  id: STR,
  label: STR,
  description: STR,
});

const SECTION_BATCH_SCHEMA = objectOf({ sections: arrayOf(SECTION_SCHEMA) });

const CATEGORY_SCHEMA = objectOf({
  id: STR,
  label: STR,
  description: STR,
});

const CATEGORY_BATCH_SCHEMA = objectOf({ categories: arrayOf(CATEGORY_SCHEMA) });

// ===== تنظيف الترجمة =====

function str(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function pick(base, translated, key) {
  const value = str(translated && translated[key]);
  return value || str(base && base[key]);
}

function pickObject(base, translated, fields) {
  const out = {};
  for (const field of fields) {
    const value = str(translated && translated[field]);
    if (value) out[field] = value;
  }
  return out;
}

/**
 * كناخدو غير الحقول اللي كاينة فالأصل، باش ما نزيدوش
 * حقول فارغة لنبات ما عندوش growing ولا edibleNote.
 */
function cleanPlantTranslation(base, tr) {
  const out = {
    name: pick(base, tr, 'name'),
    type: pick(base, tr, 'type'),
    shortDescription: pick(base, tr, 'shortDescription'),
    imageAlt: pick(base, tr, 'imageAlt'),
    soil: pick(base, tr, 'soil'),
    difficultyNote: pick(base, tr, 'difficultyNote'),
    humidity: pick(base, tr, 'humidity'),
  };

  if (base.light) out.light = pickObject(base.light, tr && tr.light, ['level', 'short', 'details']);

  if (base.watering) {
    out.watering = pickObject(base.watering, tr && tr.watering, ['short', 'summer', 'winter', 'method', 'note']);
    if (base.watering.labels) {
      const labels = pickObject(base.watering.labels, tr && tr.watering && tr.watering.labels, ['summer', 'winter']);
      if (Object.keys(labels).length) out.watering.labels = labels;
    }
  }

  if (base.growing) {
    const growing = pickObject(base.growing, tr && tr.growing, ['season', 'planting', 'harvest', 'spacing']);
    if (Object.keys(growing).length) out.growing = growing;
  }

  if (Array.isArray(base.problems)) {
    out.problems = base.problems.map((problem, index) => {
      const translated = tr && Array.isArray(tr.problems) ? tr.problems[index] : null;
      return {
        problem: pick(problem, translated, 'problem'),
        solution: pick(problem, translated, 'solution'),
      };
    });
  }

  if (Array.isArray(base.tips)) {
    out.tips = base.tips.map((tip, index) => {
      const translated = tr && Array.isArray(tr.tips) ? tr.tips[index] : null;
      return str(translated) || tip;
    });
  }

  if (base.petSafety) {
    out.petSafety = { note: pick(base.petSafety, tr && tr.petSafety, 'note') };
  }

  if (base.edibleNote) out.edibleNote = pick(base, tr, 'edibleNote');

  return out;
}

function cleanArticleTranslation(base, tr) {
  const out = {
    title: pick(base, tr, 'title'),
    excerpt: pick(base, tr, 'excerpt'),
  };

  const sourceBlocks = base.blocks || [];
  const translatedBlocks = tr && Array.isArray(tr.blocks) ? tr.blocks : [];

  out.blocks = sourceBlocks.map((block, index) => {
    const translated = translatedBlocks[index];
    const sameType = translated && translated.type === block.type;

    if (!sameType) return block;

    if (block.type === 'ul') {
      const items = Array.isArray(translated.items) ? translated.items.map(str).filter(Boolean) : [];
      return items.length === (block.items || []).length ? { type: 'ul', items } : block;
    }

    const text = str(translated.text);
    return text ? { ...block, text } : block;
  });

  return out;
}

// ===== برومبتات =====

function commonRules(lang) {
  return `You are a professional translator and horticulture editor.
Translate the JSON content from Moroccan Darija into ${LANGUAGE_NAMES[lang]}.

Rules:
- Translate meaning, not words. Keep it natural, simple and practical, like a gardening guide.
- Keep the same tone: friendly, direct, no marketing hype and no promises.
- Do NOT add new facts, numbers, warnings or advice. Do NOT remove information.
- Keep scientific plant names (Latin) exactly as they are.
- Keep numbers, units, dates and emoji exactly as they are.
- Keep every string empty if the source string is empty.
- Never claim a plant is pet-safe or give medical/veterinary advice beyond what the source says.
- Return JSON only, matching the requested shape. No markdown, no comments.`;
}

function plantsPrompt(lang, batch) {
  const source = batch.map((plant) => ({
    id: plant.id,
    name: plant.name,
    type: plant.type,
    shortDescription: plant.shortDescription,
    imageAlt: plant.imageAlt,
    light: plant.light,
    watering: plant.watering,
    soil: plant.soil,
    difficultyNote: plant.difficultyNote,
    humidity: plant.humidity,
    growing: plant.growing || null,
    problems: plant.problems,
    tips: plant.tips,
    petSafety: plant.petSafety,
    edibleNote: plant.edibleNote || null,
  }));

  return `${commonRules(lang)}

Translate these plant entries. Return an object: {"plants": [...]}.
Keep the same order and the same "id" values.
For each plant, translate these fields: name, type, shortDescription, imageAlt, light.level, light.short, light.details, watering.short, watering.summer, watering.winter, watering.method, watering.note, soil, difficultyNote, humidity, growing (if not null), problems[].problem, problems[].solution, tips[], petSafety.note, edibleNote (if not null).
If "growing" is null, return it as null.
If "watering.labels" exists, translate labels.summer and labels.winter.
Keep the number of problems and tips identical to the source.

SOURCE JSON:
${JSON.stringify({ plants: source }, null, 2)}`;
}

function articlesPrompt(lang, batch) {
  const source = batch.map((article) => ({
    slug: article.slug,
    title: article.title,
    excerpt: article.excerpt,
    blocks: article.blocks.map((block) => ({
      type: block.type,
      text: block.text || '',
      items: block.items || [],
    })),
  }));

  return `${commonRules(lang)}

Translate these articles. Return an object: {"articles": [...]}.
Keep the same order and the same "slug" values.
Translate title, excerpt, and every block. Keep the same block types and the same number of blocks.
For "ul" blocks, translate every item and keep the same number of items.
For "p", "h2" and "tip" blocks, translate "text" and return "items": [].

SOURCE JSON:
${JSON.stringify({ articles: source }, null, 2)}`;
}

function sectionsPrompt(lang, batch) {
  return `${commonRules(lang)}

Translate these plant section labels and descriptions. Return {"sections": [...]}.
Keep the same order and the same "id" values.

SOURCE JSON:
${JSON.stringify({ sections: batch.map(({ id, label, description }) => ({ id, label, description })) }, null, 2)}`;
}

function categoriesPrompt(lang, batch) {
  return `${commonRules(lang)}

Translate these plant category labels and descriptions. Return {"categories": [...]}.
Keep the same order and the same "id" values.

SOURCE JSON:
${JSON.stringify({ categories: batch.map(({ id, label, description }) => ({ id, label, description })) }, null, 2)}`;
}

// ===== النداء مع إعادة المحاولة =====

async function callGemini({ prompt, schema, lang, label }) {
  const maxAttempts = 4;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await gemini.generateJson({
        prompt,
        schema,
        temperature: 0.25,
        maxOutputTokens: 8192,
        timeoutMs: 120000,
      });
    } catch (error) {
      const retryable = error.code === 'HTTP' && [429, 500, 502, 503, 504].includes(error.status);
      const transient = ['TIMEOUT', 'NETWORK'].includes(error.code);

      if ((retryable || transient) && attempt < maxAttempts) {
        const wait = retryable && error.status === 429 ? 30000 : 5000 * attempt;
        console.warn(`   ↻ ${label}: ${error.message.slice(0, 120)} — كنستناو ${Math.round(wait / 1000)}s (محاولة ${attempt}/${maxAttempts})`);
        await sleep(wait);
        continue;
      }

      throw error;
    }
  }

  throw new Error(`فشلت الترجمة: ${label}`);
}

// ===== المراحل =====

async function translatePlants(lang, target) {
  const pending = plants.filter((plant) => args.force || !target.plants[plant.id]);

  if (!pending.length) {
    console.log(`   ✓ النباتات: كلشي مترجم من قبل (${Object.keys(target.plants).length}/${plants.length})`);
    return { done: 0, skipped: plants.length };
  }

  console.log(`   → النباتات: ${pending.length} خاصهم الترجمة (batch=${args.batch})`);

  let done = 0;

  for (let index = 0; index < pending.length; index += args.batch) {
    const batch = pending.slice(index, index + args.batch);
    const label = `plants[${batch.map((plant) => plant.id).join(', ')}]`;

    if (args.dryRun) {
      console.log(`   · (dry-run) ${label}`);
      done += batch.length;
      continue;
    }

    process.stdout.write(`   … ${label} `);

    try {
      const payload = await callGemini({
        prompt: plantsPrompt(lang, batch),
        schema: PLANT_BATCH_SCHEMA,
        lang,
        label,
      });

      const returned = Array.isArray(payload.plants) ? payload.plants : [];

      for (const plant of batch) {
        const translated = returned.find((item) => item && item.id === plant.id);
        if (!translated) continue;
        target.plants[plant.id] = cleanPlantTranslation(plant, translated);
        done += 1;
      }

      if (done) saveTarget(lang, target);
      process.stdout.write('✓\n');
    } catch (error) {
      console.log('✗');
      console.error(`   ⚠️  ${label}: ${error.message}`);
    }

    if (index + args.batch < pending.length) await sleep(args.delay);
  }

  return { done, skipped: plants.length - pending.length };
}

async function translateArticles(lang, target) {
  const pending = articles.filter((article) => args.force || !target.articles[article.slug]);

  if (!pending.length) {
    console.log(`   ✓ المقالات: كلشي مترجم من قبل (${Object.keys(target.articles).length}/${articles.length})`);
    return { done: 0, skipped: articles.length };
  }

  console.log(`   → المقالات: ${pending.length} خاصهم الترجمة`);

  let done = 0;

  for (const article of pending) {
    const label = `article[${article.slug}]`;

    if (args.dryRun) {
      console.log(`   · (dry-run) ${label}`);
      done += 1;
      continue;
    }

    process.stdout.write(`   … ${label} `);

    try {
      const payload = await callGemini({
        prompt: articlesPrompt(lang, [article]),
        schema: ARTICLE_BATCH_SCHEMA,
        lang,
        label,
      });

      const translated = Array.isArray(payload.articles) ? payload.articles[0] : null;
      target.articles[article.slug] = cleanArticleTranslation(article, translated || {});
      saveTarget(lang, target);
      done += 1;
      process.stdout.write('✓\n');
    } catch (error) {
      console.log('✗');
      console.error(`   ⚠️  ${label}: ${error.message}`);
    }

    await sleep(args.delay);
  }

  return { done, skipped: articles.length - pending.length };
}

async function translateList(lang, target, { group, items, schema, promptFn, cleanFn }) {
  if (!args.only.includes(group)) return { done: 0, skipped: 0 };

  const pending = items.filter((item) => args.force || !target[group][item.id]);

  if (!pending.length) {
    console.log(`   ✓ ${group}: كلشي مترجم من قبل`);
    return { done: 0, skipped: items.length };
  }

  console.log(`   → ${group}: ${pending.length} خاصهم الترجمة`);
  let done = 0;

  for (let index = 0; index < pending.length; index += 4) {
    const batch = pending.slice(index, index + 4);
    const label = `${group}[${batch.map((item) => item.id).join(', ')}]`;

    if (args.dryRun) {
      console.log(`   · (dry-run) ${label}`);
      done += batch.length;
      continue;
    }

    process.stdout.write(`   … ${label} `);

    try {
      const payload = await callGemini({
        prompt: promptFn(lang, batch),
        schema,
        lang,
        label,
      });

      const returned = Array.isArray(payload[group]) ? payload[group] : [];

      for (const item of batch) {
        const translated = returned.find((entry) => entry && entry.id === item.id) || {};
        target[group][item.id] = {
          ...cleanFn(item, translated),
        };
        done += 1;
      }

      saveTarget(lang, target);
      process.stdout.write('✓\n');
    } catch (error) {
      console.log('✗');
      console.error(`   ⚠️  ${label}: ${error.message}`);
    }

    if (index + 4 < pending.length) await sleep(args.delay);
  }

  return { done, skipped: items.length - pending.length };
}

// ===== التشغيل =====

async function main() {
  console.log('🌍 سكريبت ترجمة المحتوى — نباتي فالدار\n');

  if (!gemini.isEnabled() && !args.dryRun) {
    console.error('✗ GEMINI_API_KEY ماشي مضبوط.');
    console.error('  زيدو فـ .env:  GEMINI_API_KEY=...');
    console.error('  وتقدر تاخد مفتاح مجاني من Google AI Studio.');
    process.exit(1);
  }

  console.log(`   اللغات: ${args.langs.join(', ')}`);
  console.log(`   المجموعات: ${args.only.join(', ')}`);
  console.log(`   force: ${args.force ? 'نعم' : 'لا'} · dry-run: ${args.dryRun ? 'نعم' : 'لا'} · model: ${gemini.modelName()}\n`);

  for (const lang of args.langs) {
    console.log(`\n📝 ${lang.toUpperCase()} — ${LANGUAGE_NAMES[lang]}`);
    const target = loadTarget(lang);

    const sectionsResult = await translateList(lang, target, {
      group: 'sections',
      items: sections,
      schema: SECTION_BATCH_SCHEMA,
      promptFn: sectionsPrompt,
      cleanFn: (base, tr) => ({
        label: pick(base, tr, 'label'),
        description: pick(base, tr, 'description'),
      }),
    });

    const categoriesResult = await translateList(lang, target, {
      group: 'categories',
      items: categories,
      schema: CATEGORY_BATCH_SCHEMA,
      promptFn: categoriesPrompt,
      cleanFn: (base, tr) => ({
        label: pick(base, tr, 'label'),
        description: pick(base, tr, 'description'),
      }),
    });

    const plantsResult = args.only.includes('plants')
      ? await translatePlants(lang, target)
      : { done: 0, skipped: 0 };

    const articlesResult = args.only.includes('articles')
      ? await translateArticles(lang, target)
      : { done: 0, skipped: 0 };

    saveTarget(lang, target);

    console.log(
      `   خلاصة: نباتات ${plantsResult.done} مترجمة · مقالات ${articlesResult.done} · أقسام ${sectionsResult.done} · تصنيفات ${categoriesResult.done}`
    );
  }

  console.log('\n✅ سالا. الملفات: data/i18n/content/{ar,fr,en}.json');
  console.log('   عاود شغل السيرفر باش تشوف الترجمة.');
}

main().catch((error) => {
  console.error('\n✗ خطأ غير متوقع:', error);
  process.exit(1);
});
