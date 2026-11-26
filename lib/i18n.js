/**
 * lib/i18n.js — نظام اللغات
 * -------------------------------------------------
 * 4 لغات: الدارجة (الافتراضية)، العربية، الفرنسية، الإنجليزية.
 *
 * - نصوص الواجهة: data/i18n/ui/<lang>.json
 * - ترجمة المحتوى (نباتات، أقسام، مقالات): data/i18n/content/<lang>.json
 * - صفحات كاملة (about/privacy/terms): data/i18n/pages/<lang>.json
 *
 * إلا ما كانتش الترجمة، كنرجعو للدارجة. هادشي كيخلي الموقع خدام
 * حتى قبل ما يتشغل سكريبت الترجمة.
 */

const fs = require('fs');
const path = require('path');

const LOCALES = ['darija', 'ar', 'fr', 'en'];
const DEFAULT_LOCALE = 'darija';

const META = {
  darija: {
    label: 'الدارجة',
    short: 'DA',
    htmlLang: 'ar-MA',
    dir: 'rtl',
    dateLocale: 'ar-MA',
    ogLocale: 'ar_MA',
  },
  ar: {
    label: 'العربية',
    short: 'AR',
    htmlLang: 'ar',
    dir: 'rtl',
    dateLocale: 'ar-MA',
    ogLocale: 'ar_MA',
  },
  fr: {
    label: 'Français',
    short: 'FR',
    htmlLang: 'fr',
    dir: 'ltr',
    dateLocale: 'fr-FR',
    ogLocale: 'fr_FR',
  },
  en: {
    label: 'English',
    short: 'EN',
    htmlLang: 'en',
    dir: 'ltr',
    dateLocale: 'en-GB',
    ogLocale: 'en_GB',
  },
};

const UI_DIR = path.join(__dirname, '..', 'data', 'i18n', 'ui');
const CONTENT_DIR = path.join(__dirname, '..', 'data', 'i18n', 'content');
const PAGES_DIR = path.join(__dirname, '..', 'data', 'i18n', 'pages');

// ===== قراءة الملفات مع cache خفيف (باش ما نقراوش الملف فكل طلب) =====
function makeJsonLoader(dir) {
  const cache = new Map();

  return function load(name) {
    const file = path.join(dir, `${name}.json`);
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      return null;
    }

    const cached = cache.get(file);
    if (cached && cached.mtime === stat.mtimeMs) return cached.data;

    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      cache.set(file, { mtime: stat.mtimeMs, data });
      return data;
    } catch (error) {
      console.error(`⚠️  ملف الترجمة فيه مشكل: ${file}`, error.message);
      return cached ? cached.data : null;
    }
  };
}

const loadUi = makeJsonLoader(UI_DIR);
const loadContent = makeJsonLoader(CONTENT_DIR);
const loadPages = makeJsonLoader(PAGES_DIR);

const uiCache = {};
const contentCache = {};
const pagesCache = {};

function ui(lang) {
  if (!uiCache[lang]) uiCache[lang] = loadUi(lang) || {};
  return uiCache[lang];
}

function content(lang) {
  if (!contentCache[lang]) contentCache[lang] = loadContent(lang) || {};
  return contentCache[lang];
}

function pages(lang) {
  if (!pagesCache[lang]) pagesCache[lang] = loadPages(lang) || {};
  return pagesCache[lang];
}

// باش نقدر نمسح الـ cache من بعد ما يتشغل سكريبت الترجمة
function clearCache() {
  uiCache.darija = undefined;
  for (const lang of LOCALES) {
    delete uiCache[lang];
    delete contentCache[lang];
    delete pagesCache[lang];
  }
}

// ===== الدالة الرئيسية ديال الترجمة =====
function interpolate(text, vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match
  );
}

function t(lang, key, vars) {
  const dict = ui(lang);
  let value = dict[key];

  if (value === undefined && lang !== DEFAULT_LOCALE) {
    value = ui(DEFAULT_LOCALE)[key];
  }

  if (value === undefined) return key;
  return interpolate(value, vars);
}

// ===== اللغة ديال الطلب =====
function resolveLang(req) {
  const fromQuery = String(req.query.lang || '').toLowerCase();
  if (LOCALES.includes(fromQuery)) return fromQuery;

  const cookie = String(req.headers.cookie || '');
  const match = cookie.match(/(?:^|;\s*)lang=([a-zA-Z-]+)/);
  if (match) {
    const fromCookie = match[1].toLowerCase();
    if (LOCALES.includes(fromCookie)) return fromCookie;
  }

  return DEFAULT_LOCALE;
}

function langLinks(req, currentLang) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query || {})) {
    if (key === 'lang' || typeof value !== 'string') continue;
    params.set(key, value);
  }

  return LOCALES.map((code) => {
    const copy = new URLSearchParams(params);
    if (code !== DEFAULT_LOCALE) copy.set('lang', code);
    const qs = copy.toString();
    return {
      code,
      label: META[code].label,
      short: META[code].short,
      htmlLang: META[code].htmlLang,
      dir: META[code].dir,
      href: req.path + (qs ? `?${qs}` : ''),
      active: code === currentLang,
    };
  });
}

// ===== ترجمة المحتوى =====

function hasEntry(lang, group, id) {
  const dict = content(lang);
  return Boolean(dict && dict[group] && dict[group][id]);
}

function mergeProblem(base, translated) {
  return { ...base, ...(translated || {}) };
}

function localizePlant(plant, lang) {
  if (lang === DEFAULT_LOCALE) return { ...plant, isTranslated: true };

  const dict = content(lang);
  const tr = dict && dict.plants ? dict.plants[plant.id] : null;
  if (!tr) return { ...plant, isTranslated: false };

  const out = {
    ...plant,
    ...tr,
    light: { ...plant.light, ...(tr.light || {}) },
    watering: { ...plant.watering, ...(tr.watering || {}) },
    petSafety: { ...plant.petSafety, ...(tr.petSafety || {}) },
    isTranslated: true,
  };

  if (plant.growing) {
    out.growing = { ...plant.growing, ...(tr.growing || {}) };
  }

  if (Array.isArray(tr.problems) && tr.problems.length) {
    out.problems = tr.problems.map((item, index) =>
      mergeProblem((plant.problems || [])[index] || {}, item)
    );
  }

  if (Array.isArray(tr.tips) && tr.tips.length) {
    out.tips = tr.tips;
  }

  return out;
}

function localizeSection(section, lang) {
  if (lang === DEFAULT_LOCALE) return section;
  const dict = content(lang);
  const tr = dict && dict.sections ? dict.sections[section.id] : null;
  return tr ? { ...section, ...tr } : section;
}

function localizeCategory(category, lang) {
  if (lang === DEFAULT_LOCALE) return category;
  const dict = content(lang);
  const tr = dict && dict.categories ? dict.categories[category.id] : null;
  return tr ? { ...category, ...tr } : category;
}

function localizeArticle(article, lang) {
  if (lang === DEFAULT_LOCALE) return { ...article, isTranslated: true };
  const dict = content(lang);
  const tr = dict && dict.articles ? dict.articles[article.slug] : null;
  if (!tr) return { ...article, isTranslated: false };

  const out = { ...article, ...tr, isTranslated: true };
  if (Array.isArray(tr.blocks) && tr.blocks.length) out.blocks = tr.blocks;
  return out;
}

// ===== التواريخ =====
function formatDate(isoDate, lang = DEFAULT_LOCALE) {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';

  try {
    return date.toLocaleDateString(`${META[lang].dateLocale}-u-nu-latn`, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

module.exports = {
  LOCALES,
  DEFAULT_LOCALE,
  META,
  t,
  resolveLang,
  langLinks,
  ui,
  content,
  pages,
  clearCache,
  hasEntry,
  localizePlant,
  localizeSection,
  localizeCategory,
  localizeArticle,
  formatDate,
};
