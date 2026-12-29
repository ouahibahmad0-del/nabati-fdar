/**
 * نباتي فالدار — السيرفر الرئيسي
 * -------------------------------------------------
 * هاد الملف كيدير 5 حوايج:
 * 1. كيشغل Express وكيقرا الملفات اللي فـ public (CSS, JS, الصور).
 * 2. كيحل اللغة (دارجة، عربية، فرنسية، إنجليزية) وكيقرا الترجمة.
 * 3. كيقرا بيانات النباتات والمقالات من مجلد data وكيترجمها حسب اللغة.
 * 4. كيصاوب الصفحات بـ EJS وكيصبغها للمتصفح.
 * 5. كيستقبل فورم التواصل، وكيحلل صور النباتات بـ Gemini (صفحة /scan).
 *
 * باش تشغل السيرفر: npm start
 */

const express = require('express');
const path = require('path');
const fs = require('fs');
const nodemailer = require('nodemailer');
const multer = require('multer');

// قراءة الإعدادات من .env إلا كان موجود (SMTP، إيميل التواصل، Gemini...)
require('dotenv').config({ quiet: true });

const i18n = require('./lib/i18n');
const gemini = require('./lib/gemini');

// البيانات: كل نبتة ومقالة كتزاد هنا كتبان فالموقع أوتوماتيكياً.
let plants = require('./data/plants.json');
let categories = require('./data/categories.json');
let sections = require('./data/sections.json');
let siteSettings = {};
// Supabase: ila kan mربوط, nabatat kayjiw mn base de donnees, w ila wa9a3 mochkil kayب9a fichier
async function loadFromSupabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return;
  try {
    const h = { apikey: key, Authorization: `Bearer ${key}` };
    const [pr, cr, sr] = await Promise.all([
      fetch(`${url}/rest/v1/plants?select=data&published=eq.true&order=sort`, { headers: h }),
      fetch(`${url}/rest/v1/categories?select=*&order=sort`, { headers: h }),
      fetch(`${url}/rest/v1/settings?select=*`, { headers: h })
    ]);
    if (pr.ok) { const rows = await pr.json(); if (rows.length) plants = rows.map(r => r.data); }
    if (cr.ok) { const rows = await cr.json(); if (rows.length) sections = rows.map(r => ({ id: r.id, emoji: r.emoji, label: r.label.ar || r.id, description: r.label.description || '' })); }
    if (sr.ok) { const rows = await sr.json(); siteSettings = Object.fromEntries(rows.map(r => [r.key, r.value])); if (siteSettings.tags) categories = siteSettings.tags; }
    console.log('Supabase OK:', plants.length, 'plants');
  } catch (e) { console.log('Supabase fallback fichier:', e.message); }
}
loadFromSupabase();
setInterval(loadFromSupabase, 60000);

const articles = require('./data/articles.json');

const { LOCALES, DEFAULT_LOCALE, META, t, resolveLang, langLinks, pages, localizePlant, localizeSection, localizeCategory, localizeArticle, formatDate } = i18n;

const app = express();
const PORT = process.env.PORT || 3000;
const MESSAGES_FILE = path.join(__dirname, 'data', 'messages.json');
const CONTACT_EMAIL = process.env.CONTACT_EMAIL || 'gproduct003@gmail.com';

// إيميل اختياري: إلا حطيتي SMTP فـ .env، الرسائل كتوصل مباشرة.
// إلا ما كانش، الرسالة كتتسجل فـ data/messages.json فقط.
let mailer = null;
if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
  mailer = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || 'false') === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

// ما نخليوش Express يعلن على نسخة السيرفر فالهيدر (أحسن للأمان)
app.disable('x-powered-by');

// إعدادات EJS (المحرك اللي كيحول ملفات .ejs لصفحات HTML)
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// الملفات الثابتة (CSS، JavaScript، الصور)
app.use(express.static(path.join(__dirname, 'public')));

// باش نقدر نقرا بيانات الفورم (urlencoded = الفورم العادي)
app.use(express.urlencoded({ extended: true, limit: '64kb' }));
app.use(express.json({ limit: '1mb' }));
require('./lib/admin')(app, loadFromSupabase);

// ===== أدوات صغيرة كنستعملوها فبزاف من البلاصات =====

/**
 * تنظيف النص باش البحث يكون مرن فكل اللغات:
 * - العربية: التشكيل، التطويل، واختلافات الألف/الياء/التاء المربوطة.
 * - اللاتينية: الحروف الكبيرة والتشكيل (é → e).
 */
function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // accents latins
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // التشكيل والتطويل
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeLookups(lang) {
  const localSections = sections.map((section) => localizeSection(section, lang));
  const localCategories = categories.map((category) => localizeCategory(category, lang));

  const sectionLabel = (id) => {
    const section = localSections.find((item) => item.id === id);
    return section ? section.label : id;
  };

  const categoryLabel = (id) => {
    const category = localCategories.find((item) => item.id === id);
    return category ? category.label : id;
  };

  return { localSections, localCategories, sectionLabel, categoryLabel };
}

// نجمعو كل الكلمات اللي ممكن المستعمل يبحث بيها على نبتة
function searchableText(plant, lookups) {
  return normalizeText(
    [
      plant.name,
      plant.scientificName,
      plant.type,
      plant.shortDescription,
      ...(plant.aliases || []),
      ...(plant.tags || []).map(lookups.categoryLabel),
      lookups.sectionLabel(plant.section),
      plant.growing ? plant.growing.season : '',
      plant.growing ? plant.growing.harvest : '',
    ].join(' ')
  );
}

// الفلترة: بحث بالاسم/النوع + تصنيف + قسم (فالنباتات المترجمة)
function findPlants(list, { q = '', tag = '', section = '' } = {}, lookups) {
  const words = normalizeText(q).split(' ').filter(Boolean);

  return list.filter((plant) => {
    const matchesTag = !tag || (plant.tags || []).includes(tag);
    if (!matchesTag) return false;
    if (section && plant.section !== section) return false;
    if (!words.length) return true;
    const haystack = searchableText(plant, lookups);
    return words.every((word) => haystack.includes(word));
  });
}

// وقت القراءة التقريبي ديال المقال (170 كلمة فالدقيقة)
function readingTime(article) {
  const words = (article.blocks || [])
    .map((block) => (block.type === 'ul' ? (block.items || []).join(' ') : block.text || ''))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;

  return Math.max(2, Math.ceil(words / 170));
}

function stripLangParam(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('lang');
    const qs = parsed.searchParams.toString();
    return parsed.origin + parsed.pathname + (qs ? `?${qs}` : '');
  } catch {
    return url;
  }
}

// ===== الوسيط ديال اللغة =====

app.use((req, res, next) => {
  const lang = resolveLang(req);
  const meta = META[lang];
  const lookups = makeLookups(lang);
  const tr = (key, vars) => t(lang, key, vars);

  // إلا جا المستعمل بـ ?lang=...، كنحفظو الاختيار فكوكي صغيرة.
  if (req.query.lang && LOCALES.includes(String(req.query.lang).toLowerCase())) {
    res.cookie('lang', lang, {
      maxAge: 365 * 24 * 60 * 60 * 1000,
      sameSite: 'lax',
      httpOnly: false,
    });
  }

  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const links = langLinks(req, lang);

  res.locals.lang = lang;
  res.locals.dir = meta.dir;
  res.locals.htmlLang = meta.htmlLang;
  res.locals.ogLocale = meta.ogLocale;
  res.locals.localeMeta = meta;
  res.locals.siteName = tr('meta.siteName');
  res.locals.siteSettings = siteSettings;
  res.locals.siteTagline = tr('meta.tagline');
  res.locals.t = tr;
  res.locals.langLinks = links;
  res.locals.baseUrl = baseUrl;
  res.locals.alternates = links.map((link) => ({
    ...link,
    absolute: baseUrl + link.href,
  }));
  res.locals.canonicalUrl = stripLangParam(`${baseUrl}${req.originalUrl}`);
  res.locals.currentPath = req.path;
  res.locals.currentUrl = `${baseUrl}${req.originalUrl}`;
  res.locals.year = new Date().getFullYear();
  res.locals.sections = lookups.localSections;
  res.locals.categories = lookups.localCategories;
  res.locals.sectionLabel = lookups.sectionLabel;
  res.locals.categoryLabel = lookups.categoryLabel;
  const difficultyKeys = { 1: 'difficulty.1', 2: 'difficulty.2', 3: 'difficulty.3' };
  res.locals.difficultyLabel = (level) => tr(difficultyKeys[level] || 'difficulty.unknown');
  res.locals.contactEmail = CONTACT_EMAIL;
  res.locals.mailEnabled = Boolean(mailer);
  res.locals.scanEnabled = gemini.isEnabled();

  next();
});

// ===== الصفحات =====

// الصفحة الرئيسية
app.get('/', (req, res) => {
  const { lang, t: tr, sections: localSections } = res.locals;
  const lookups = makeLookups(lang);
  const localizedPlants = plants.map((plant) => localizePlant(plant, lang));

  // بطاقة لكل قسم مع العدد ومعاينة صغيرة
  const sectionCards = localSections.map((section) => {
    const sectionPlants = localizedPlants.filter((plant) => plant.section === section.id);
    return {
      ...section,
      count: sectionPlants.length,
      preview: sectionPlants.slice(0, 3),
    };
  });

  // مقترحات من كل الأقسام، ماشي غير نباتات الدار
  const suggestedPlants = localSections.flatMap((section) => {
    const sectionPlants = localizedPlants.filter((plant) => plant.section === section.id);
    const beginner = sectionPlants.filter((plant) => (plant.tags || []).includes('beginner'));
    return (beginner.length > 0 ? beginner : sectionPlants).slice(0, 2);
  });

  const latestArticles = articles.slice(0, 3).map((article) => {
    const localized = localizeArticle(article, lang);
    return {
      ...localized,
      minutes: readingTime(localized),
      dateLabel: formatDate(localized.date, lang),
    };
  });

  res.render('home', {
    pageTitle: `${tr('meta.siteName')} — ${tr('meta.tagline')}`,
    pageDescription: tr('meta.siteDescription'),
    plants: suggestedPlants,
    sectionCards,
    totalPlants: localizedPlants.length,
    totalArticles: articles.length,
    articles: latestArticles,
    lookups,
  });
});

// لائحة كل النباتات + البحث والقسم والتصنيفات
app.get('/plants', (req, res) => {
  const { lang, t: tr, sections: localSections, categories: localCategories } = res.locals;
  const lookups = makeLookups(lang);
  const localizedPlants = plants.map((plant) => localizePlant(plant, lang));

  const q = String(req.query.q || '').trim().slice(0, 60);
  const tag = String(req.query.tag || '').trim();
  const section = String(req.query.section || '').trim();
  const results = findPlants(localizedPlants, { q, tag, section }, lookups);
  const activeCategory = localCategories.find((category) => category.id === tag);
  const activeSection = localSections.find((item) => item.id === section);

  let pageTitle = tr('plants.allTitle');
  if (activeSection) pageTitle = tr('plants.sectionTitle', { name: activeSection.label });
  if (activeCategory) pageTitle = tr('plants.tagTitle', { name: activeCategory.label });
  if (q) pageTitle = tr('plants.searchTitle', { q });

  let pageDescription = tr('plants.leadDefault');
  if (activeSection) pageDescription = activeSection.description;
  else if (activeCategory) pageDescription = activeCategory.description;

  res.render('plants', {
    pageTitle,
    pageDescription: pageDescription.slice(0, 160),
    plants: results,
    totalPlants: localizedPlants.length,
    q,
    tag,
    section,
    lookups,
  });
});

// صفحة تفاصيل نبتة
app.get('/plants/:id', (req, res, next) => {
  const { lang, t: tr } = res.locals;
  const basePlant = plants.find((item) => item.id === req.params.id);
  if (!basePlant) return next(); // ما لقيناش النبتة -> صفحة 404

  const plant = localizePlant(basePlant, lang);
  const allLocalized = plants.map((item) => localizePlant(item, lang));

  // نقترحو نباتات أخرى: الأولوية لنفس القسم، ومن بعد للتصنيفات المشتركة
  const related = allLocalized
    .filter((item) => item.id !== plant.id)
    .map((item) => ({
      plant: item,
      score:
        (item.section === plant.section ? 5 : 0) +
        (item.tags || []).filter((tag) => (plant.tags || []).includes(tag)).length,
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((item) => item.plant);


  const articleKeys={
   'pothos-yellow-leaves':['pothos','بوتس'],
   'mint-care-home':['mint','نعناع'],
   'tomato-balcony':['tomato','طماطم'],
   'aloe-vera-care':['aloe','ألوة'],
   'lemon-tree-pot':['lemon','ليمون'],
   'basil-care':['basil','حبق','ريحان']};
  const relatedArticles=articles.map(a=>{
   const keys=articleKeys[a.slug]||[];
   const specific=keys.some(k=>plant.id.includes(k)||plant.name.includes(k));
   return {article:localizeArticle(a,lang),score:specific?10:1};
  }).sort((a,b)=>b.score-a.score).slice(0,3).map(x=>x.article);

  res.render('plant', {
    pageTitle: `${plant.name} — ${tr('plant.quickCare')}`,
    pageDescription: plant.shortDescription.slice(0, 155),
    plant,
    related,
    relatedArticles,
  });
});

// لائحة المقالات
app.get('/articles', (req, res) => {
  const { lang, t: tr } = res.locals;

  const list = articles.map((article) => {
    const localized = localizeArticle(article, lang);
    return {
      ...localized,
      minutes: readingTime(localized),
      dateLabel: formatDate(localized.date, lang),
    };
  });

  res.render('articles', {
    pageTitle: tr('articles.title'),
    pageDescription: tr('articles.lead').slice(0, 155),
    articles: list,
  });
});

// صفحة مقال
app.get('/articles/:slug', (req, res, next) => {
  const { lang, t: tr } = res.locals;
  const baseArticle = articles.find((item) => item.slug === req.params.slug);
  if (!baseArticle) return next();

  const article = localizeArticle(baseArticle, lang);

  const otherArticles = articles
    .filter((item) => item.slug !== article.slug)
    .slice(0, 2)
    .map((item) => {
      const localized = localizeArticle(item, lang);
      return {
        ...localized,
        minutes: readingTime(localized),
        dateLabel: formatDate(localized.date, lang),
      };
    });

  res.render('article', {
    pageTitle: article.title,
    pageDescription: article.excerpt.slice(0, 155),
    article,
    minutes: readingTime(article),
    dateLabel: formatDate(article.date, lang),
    otherArticles,
  });
});

// صفحة على الموقع
app.get('/about', (req, res) => {
  const { lang, t: tr } = res.locals;
  const allPages = pages(lang);
  const page = allPages.about || pages(DEFAULT_LOCALE).about;

  res.render('about', {
    pageTitle: tr('page.about'),
    pageDescription: page.lead ? page.lead.slice(0, 155) : tr('page.about'),
    page,
  });
});

// صفحة تواصل معنا (GET = عرض الفورم)
app.get('/contact', (req, res) => {
  const { t: tr } = res.locals;
  const mailed = req.query.mailed;
  res.render('contact', {
    pageTitle: tr('page.contact'),
    pageDescription: `${tr('contact.lead')} ${CONTACT_EMAIL}`.slice(0, 160),
    errors: [],
    values: {},
    sent: req.query.sent === '1',
    mailed: mailed === '1',
    mailFailed: mailed === '0',
  });
});

// صفحة تواصل معنا (POST = استقبال الفورم)
app.post('/contact', async (req, res) => {
  const { t: tr } = res.locals;
  const values = {
    name: String(req.body.name || '').trim(),
    email: String(req.body.email || '').trim(),
    message: String(req.body.message || '').trim(),
  };
  const honeypot = String(req.body.website || '').trim();

  // حقل مخفي: إلا عمروه، غالباً روبوت. كنردو نجاح بلا ما نسجلو.
  if (honeypot) {
    return res.redirect('/contact?sent=1');
  }

  const errors = [];

  if (values.name.length < 2) {
    errors.push(tr('contact.errName'));
  }
  if (values.name.length > 80) {
    errors.push(tr('contact.errNameLong'));
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(values.email)) {
    errors.push(tr('contact.errEmail'));
  }
  if (values.message.length < 10) {
    errors.push(tr('contact.errMessageShort'));
  }
  if (values.message.length > 2000) {
    errors.push(tr('contact.errMessageLong'));
  }

  const renderForm = (status) =>
    res.status(status).render('contact', {
      pageTitle: tr('page.contact'),
      pageDescription: `${tr('contact.lead')} ${CONTACT_EMAIL}`.slice(0, 160),
      errors,
      values,
      sent: false,
      mailed: false,
      mailFailed: false,
    });

  if (errors.length > 0) {
    return renderForm(400);
  }

  const entry = {
    name: values.name,
    email: values.email,
    message: values.message,
    receivedAt: new Date().toISOString(),
  };

  try {
    saveMessage(entry);
  } catch (error) {
    console.error('ما قدرناش نسجلو الرسالة:', error);
    errors.push(tr('contact.errSave'));
    return renderForm(500);
  }

  // إلا كان SMTP مضبوط، كنحاولو نصيفطو الرسالة للإيميل.
  // إلا ما كانش، الرسالة كتبقى محفوظة فـ data/messages.json.
  if (mailer) {
    try {
      await deliverMessage(entry);
      return res.redirect('/contact?sent=1&mailed=1');
    } catch (error) {
      console.error('تسجلت الرسالة ولكن الإيميل ما تصيفطش:', error.message);
      return res.redirect('/contact?sent=1&mailed=0');
    }
  }

  // POST -> redirect -> GET (باش ما يتعاودش إرسال الفورم إلا عمل المستعمل refresh)
  res.redirect('/contact?sent=1');
});

// ===== شخّص نبتتك بالصورة =====

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 6 },
  fileFilter(req, file, callback) {
    if (!ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
      const error = new Error('UNSUPPORTED_IMAGE_TYPE');
      error.code = 'UNSUPPORTED_IMAGE_TYPE';
      return callback(error);
    }
    return callback(null, true);
  },
});

// حد بسيط لكل IP: 8 تحليلات فالساعة. كيتعمر غير فالذاكرة (بلا قاعدة بيانات).
const SCAN_WINDOW_MS = 60 * 60 * 1000;
const SCAN_MAX_PER_WINDOW = 8;
const scanHits = new Map();

function scanRateLimited(ip) {
  const now = Date.now();
  const key = String(ip || 'unknown');
  const hits = (scanHits.get(key) || []).filter((time) => now - time < SCAN_WINDOW_MS);

  if (hits.length >= SCAN_MAX_PER_WINDOW) {
    scanHits.set(key, hits);
    return true;
  }

  hits.push(now);
  scanHits.set(key, hits);

  // تنظيف بسيط باش الـ Map ما تكبرش بلا حدود
  if (scanHits.size > 5000) {
    for (const [entryKey, times] of scanHits) {
      if (!times.some((time) => now - time < SCAN_WINDOW_MS)) scanHits.delete(entryKey);
    }
  }

  return false;
}

function renderScan(req, res, { status = 200, result = null, errors = [] } = {}) {
  const { t: tr } = res.locals;

  res.status(status).render('scan', {
    pageTitle: tr('scan.title'),
    pageDescription: tr('scan.lead').slice(0, 155),
    result,
    errors,
    analysisLang: tr('scan.analysisLang'),
  });
}

app.get('/scan', (req, res) => {
  renderScan(req, res);
});

app.post('/scan', (req, res, next) => {
  const { t: tr } = res.locals;

  if (!gemini.isEnabled()) {
    return renderScan(req, res, { status: 200 });
  }

  if (scanRateLimited(req.ip)) {
    return renderScan(req, res, {
      status: 429,
      errors: [tr('scan.errorTooMany')],
    });
  }

  return upload.single('photo')(req, res, (error) => {
    if (error) {
      let key = 'scan.errorGeneric';

      if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') key = 'scan.errorSize';
      } else if (error.code === 'UNSUPPORTED_IMAGE_TYPE') {
        key = 'scan.errorType';
      }

      return renderScan(req, res, { status: 400, errors: [tr(key)] });
    }

    return next();
  });
}, async (req, res) => {
  const { lang, t: tr } = res.locals;

  if (!req.file) {
    return renderScan(req, res, { status: 400, errors: [tr('scan.errorNoFile')] });
  }

  try {
    const result = await gemini.analyzePlantImage({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      lang,
    });

    return renderScan(req, res, { result });
  } catch (error) {
    console.error('تحليل الصورة فشل:', error.code || '', error.message);

    if (error.code === 'NO_KEY') {
      return renderScan(req, res, { status: 200 });
    }

    return renderScan(req, res, {
      status: 502,
      errors: [tr('scan.errorGeneric')],
    });
  }
});

// API صغير: كيرجع النباتات فصيغة JSON (مفيد إلا بغيتي تطبيق آخر من بعد)
app.get('/api/plants', (req, res) => {
  res.json(plants.map((plant) => localizePlant(plant, res.locals.lang)));
});

// خريطة الموقع: كتعاون محركات البحث يلقاو الصفحات كاملة أوتوماتيكياً
app.get('/sitemap.xml', (req, res) => {
  const base = `${req.get('host').includes('localhost') ? 'http' : 'https'}://${req.get('host')}`;
  const paths = [
    '/',
    '/plants',
    ...sections.map((section) => `/plants?section=${section.id}`),
    '/articles',
    '/scan',
    '/about',
    '/contact',
    '/privacy',
    '/terms',
    ...plants.map((plant) => `/plants/${plant.id}`),
    ...articles.map((article) => `/articles/${article.slug}`),
  ];

  const withLang = (url, code) => {
    if (code === DEFAULT_LOCALE) return `${base}${url}`;
    return `${base}${url}${url.includes('?') ? '&' : '?'}lang=${code}`;
  };

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${paths
  .map((url) => {
    const alternates = LOCALES.map(
      (code) => `    <xhtml:link rel="alternate" hreflang="${META[code].htmlLang}" href="${escapeXml(withLang(url, code))}" />`
    ).join('\n');
    return `  <url>\n    <loc>${escapeXml(withLang(url, DEFAULT_LOCALE))}</loc>\n${alternates}\n  </url>`;
  })
  .join('\n')}
</urlset>`;

  res.type('application/xml').send(xml);
});

// robots.txt: كيسمح للزوار الآليين يتصفحو الموقع وكيدلهم على خريطة الموقع
app.get('/robots.txt', (req, res) => {
  const base = `${req.get('host').includes('localhost') ? 'http' : 'https'}://${req.get('host')}`;
  res.type('text/plain').send(`User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`);
});

// صفحات قانونية
app.get('/privacy', (req, res) => {
  const { lang, t: tr } = res.locals;
  const allPages = pages(lang);
  const page = allPages.privacy || pages(DEFAULT_LOCALE).privacy;

  res.render('privacy', {
    pageTitle: tr('page.privacy'),
    pageDescription: tr('meta.siteDescription').slice(0, 155),
    page,
  });
});

app.get('/terms', (req, res) => {
  const { lang, t: tr } = res.locals;
  const allPages = pages(lang);
  const page = allPages.terms || pages(DEFAULT_LOCALE).terms;

  res.render('terms', {
    pageTitle: tr('page.terms'),
    pageDescription: tr('meta.siteDescription').slice(0, 155),
    page,
  });
});

// 404: أي رابط ماشي موجود
app.use((req, res) => {
  const { t: tr } = res.locals;
  res.status(404).render('404', {
    pageTitle: tr('notfound.title'),
    pageDescription: tr('notfound.text').slice(0, 155),
  });
});

// ===== أدوات الإيميل والملفات =====

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// صيفط الرسالة للإيميل إلا كان SMTP مضبوط فـ .env
async function deliverMessage(entry) {
  if (!mailer) return false;

  await mailer.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: CONTACT_EMAIL,
    replyTo: entry.email,
    subject: `رسالة جديدة من ${entry.name.replace(/[\r\n]+/g, ' ')} — نباتي فالدار`,
    text: [
      `الاسم: ${entry.name}`,
      `الإيميل: ${entry.email}`,
      `التاريخ: ${entry.receivedAt}`,
      '',
      entry.message,
    ].join('\n'),
  });

  return true;
}

// حفظ رسالة التواصل فملف JSON محلي
function saveMessage(entry) {
  let messages = [];

  if (fs.existsSync(MESSAGES_FILE)) {
    try {
      messages = JSON.parse(fs.readFileSync(MESSAGES_FILE, 'utf8'));
    } catch (error) {
      messages = []; // إلا كان الملف خايب، ما نوقفوش الموقع
    }
  }

  messages.push(entry);
  fs.writeFileSync(MESSAGES_FILE, JSON.stringify(messages, null, 2), 'utf8');
}

// تشغيل السيرفر
app.listen(PORT, () => {
  console.log(`✅ نباتي فالدار خدام: http://localhost:${PORT}`);
  console.log(`   اللغات: ${LOCALES.join(', ')} · السكان: ${gemini.isEnabled() ? 'مفعّل' : 'ماشي مفعّل (GEMINI_API_KEY)'}`);
});
