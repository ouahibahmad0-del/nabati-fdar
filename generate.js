require('dotenv').config();
const fs = require('fs');

const path = './data/plants.json';
const plants = JSON.parse(fs.readFileSync(path, 'utf8'));
const existing = plants.map(p => p.id + ' | ' + p.name + ' | ' + p.scientificName).join('\n');
async function main() {
  console.log('3ndek daba:', plants.length, 'nebta');
  console.log('Kan-seft l-Gemini bach yzid 30 jdida... tsna chwiya');

  const prompt = `Nta khabir f nbatat l-Maghrib. 3ndi site b Darija.
Hadou l-ids li deja 3ndi, ma t3awdhomch: ${existing}

Zid liya 30 nebta / khodra / fakha / 3ochba / chajra jdida, ma kaynach f l-lista.
Khtar anwa3 jdida kamla, ma kaynach f l-lista l-fo9. Ma t3awd 7ta nebta b nafs l-ism wla nafs scientificName, wlaw b smiya khra.
Rje3 liya GHIr JSON array, bla markdown, bla char7. Kol nebta b had l-format nichan:
{
  "id": "id-b-anglais-sghir",
  "section": "house",
  "name": "الاسم بالعربية",
  "scientificName": "Latin name",
  "type": "نوع النبتة",
  "aliases": ["alias1"],
  "image": "/images/placeholder.svg",
  "imageAlt": "رسم توضيحي",
  "shortDescription": "وصف قصير بالدارجة المغربية",
  "light": {"level":"...","short":"...","details":"..."},
  "watering": {"short":"...","summer":"...","winter":"...","method":"..."},
  "soil": "...",
  "difficulty": 1,
  "difficultyNote": "...",
  "humidity": "...",
  "tags": ["beginner"],
  "problems": [{"problem":"...","solution":"..."}]
}

section khassha tkoun wa7da men: house, vegetables, fruits, herbs, trees
difficulty men 1 l 5.
Kteb kolchi b Darija / 3arbiya sahla.`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        contents: [{parts: [{text: prompt}]}],
        generationConfig: {responseMimeType: 'application/json'}
      })
    }
  );

  const data = await res.json();
  if (!res.ok) { console.log('ERROR:', JSON.stringify(data, null, 2)); return; }

  const text = data.candidates[0].content.parts[0].text;
  const newPlants = JSON.parse(text);

  const clean = newPlants.filter(p => !plants.find(old => old.id === p.id || (old.scientificName && p.scientificName && old.scientificName.toLowerCase() === p.scientificName.toLowerCase())));
  plants.push(...clean);
  fs.writeFileSync(path, JSON.stringify(plants, null, 2));

  console.log('SALINA! Tzado', clean.length, 'nebta jdida');
  console.log('Daba 3ndek total:', plants.length);
  console.log(clean.map(p => p.name).join(' - '));
}
main();
