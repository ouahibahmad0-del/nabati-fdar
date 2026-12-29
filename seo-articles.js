require('dotenv').config({quiet:true});
const fs=require('fs');
const topics=[
 ['pothos-yellow-leaves','علاش وراق البوتس كيصفارو؟ الأسباب والحل'],
 ['mint-care-home','كيفاش تزرع النعناع فالدار ويبقى أخضر'],
 ['tomato-balcony','زراعة الطماطم فالبلكونة: من البذرة حتى الحصاد'],
 ['plant-not-growing','النبتة ما كتكبرش؟ 7 أسباب وحلول'],
 ['small-flies-soil','الحشرات الصغيرة فتربة النباتات: كيفاش تحيدهم'],
 ['aloe-vera-care','الألوة فيرا: السقي والضو والأخطاء الشائعة'],
 ['lemon-tree-pot','شجرة الليمون فالأصيص: العناية باش تعطي الثمار'],
 ['basil-care','الحبق فالدار: كيفاش ما يموتش بسرعة'],
 ['repot-plant','إمتى وكيفاش تبدل أصيص النبتة بلا ما تضرها'],
 ['winter-plant-care','العناية بالنباتات فالشتاء فالمغرب']
];
(async()=>{
 const file='data/articles.json';
 const articles=JSON.parse(fs.readFileSync(file,'utf8'));
 const have=new Set(articles.map(a=>a.slug));
 for(const [slug,title] of topics){
  if(have.has(slug)){console.log('deja',slug);continue}
  console.log('kankteb',slug);
  const prompt='Kteb article SEO b Darija maghribiya b 7orouf 3arabiya, 3onwan: "'+title+'". '
   +'Jawb ghir b JSON s7i7 bla markdown: {"excerpt":"...","blocks":[{"type":"p","text":"..."},'
   +'{"type":"h2","text":"..."},{"type":"ul","items":["..."]},{"type":"tip","text":"..."}]} '
   +'Article twil: 10-14 blocks, ma3loumat 3amaliya l dar maghribiya, '
   +'as2ila w ajwiba f l-akher b h2. Ma tktebch ma3loumat tibbiya.';
  const url='https://generativelanguage.googleapis.com/v1beta/models/'
   +'gemini-3.5-flash-lite:generateContent?key='+process.env.GEMINI_API_KEY;
  const r=await fetch(url,{method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({contents:[{parts:[{text:prompt}]}],
    generationConfig:{responseMimeType:'application/json',temperature:0.7}})});
  const j=await r.json();
  if(!r.ok){console.log('error',slug,JSON.stringify(j).slice(0,200));continue}
  try{
   const data=JSON.parse(j.candidates[0].content.parts[0].text);
   articles.push({slug,title,excerpt:data.excerpt,
    date:new Date().toISOString().slice(0,10),blocks:data.blocks});
   fs.writeFileSync(file,JSON.stringify(articles,null,2));
   console.log('OK',slug,data.blocks.length,'blocks');
  }catch(e){console.log('parse error',slug,e.message)}
 }
 console.log('total',articles.length);
})();
