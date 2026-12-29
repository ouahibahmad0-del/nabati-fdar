require('dotenv').config();
const fs = require('fs');
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) { console.log('na9es SUPABASE f .env'); process.exit(1); }

async function upsert(table, rows) {
  const r = await fetch(`${url}/rest/v1/${table}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates'
    },
    body: JSON.stringify(rows)
  });
  console.log(table, r.status, r.ok ? 'OK ' + rows.length : await r.text());
}

(async () => {
  const sections = JSON.parse(fs.readFileSync('data/sections.json', 'utf8'));
  const plants = JSON.parse(fs.readFileSync('data/plants.json', 'utf8'));
  const tags = JSON.parse(fs.readFileSync('data/categories.json', 'utf8'));

  await upsert('categories', sections.map((s, i) => ({
    id: s.id, emoji: s.emoji, sort: i,
    label: { ar: s.label, description: s.description }
  })));

  await upsert('plants', plants.map((p, i) => ({
    id: p.id, section: p.section, data: p, published: true, sort: i
  })));

  await upsert('settings', [
    { key: 'tags', value: tags },
    { key: 'site', value: { name: 'نباتي فالدار', logo: '🌿', colors: {} } },
    { key: 'codes', value: { analytics: '', adsense: '', adsterra: true } }
  ]);
})();
