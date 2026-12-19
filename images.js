const fs = require('fs');
const path = './data/plants.json';
const plants = JSON.parse(fs.readFileSync(path, 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getImage(name) {
  const base = name.split('(')[0].split("'")[0].trim().replace(/ spp\.$/, '');
  const tries = [base, base.split(' var.')[0], base.split(' ').slice(0,2).join(' ')];
  for (const clean of [...new Set(tries)]) {
    const url = 'https://en.wikipedia.org/w/api.php?action=query&titles=' + encodeURIComponent(clean) + '&prop=pageimages&format=json&pithumbsize=800&redirects=1';
    for (let i = 0; i < 4; i++) {
      try {
        const res = await fetch(url, {headers: {'User-Agent': 'NabatiFdar/1.0 (nabati-fdar.vercel.app)'}});
        if (res.status === 429) { console.log('...tsna'); await sleep(15000); continue; }
        if (!res.ok) break;
        const data = await res.json();
        const page = Object.values(data.query.pages)[0];
        if (page && page.thumbnail) return page.thumbnail.source;
        break;
      } catch(e) { await sleep(3000); }
    }
    await sleep(1200);
  }
  return null;
}

async function main() {
  let fixed = 0, failed = 0;
  for (const plant of plants) {
    if (plant.image && !plant.image.includes('placeholder')) continue;
    const img = await getImage(plant.scientificName);
    if (img) { plant.image = img; fixed++; console.log('OK', plant.name); }
    else { failed++; console.log('MA L9ITSH', plant.name, plant.scientificName); }
    fs.writeFileSync(path, JSON.stringify(plants, null, 2));
    await sleep(1200);
  }
  console.log('SALINA! Tsel7o', fixed, '| Ba9i bla tswira', failed);
}
main();