const multer=require('multer');
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024}});
async function sb(path, opts = {}) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  const r = await fetch(url + '/rest/v1/' + path, { ...opts,
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=representation', ...(opts.headers || {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(text);
  return text ? JSON.parse(text) : null;
}
async function authFetch(path, body) {
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const r = await fetch(process.env.SUPABASE_URL + '/auth/v1/' + path, {
    method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.msg || j.message || 'auth error');
  return j;
}
async function isAdmin(req) {
  const m = (req.headers.cookie || '').match(/admin_token=([^;]+)/);
  if (!m || !process.env.ADMIN_EMAIL) return false;
  try {
    const key = process.env.SUPABASE_PUBLISHABLE_KEY;
    const r = await fetch(process.env.SUPABASE_URL + '/auth/v1/user',
      { headers: { apikey: key, Authorization: 'Bearer ' + decodeURIComponent(m[1]) } });
    if (!r.ok) return false;
    const u = await r.json();
    return (u.email || '').toLowerCase() === process.env.ADMIN_EMAIL.toLowerCase();
  } catch { return false; }
}
module.exports = function adminRoutes(app, reload) {
app.get('/admin', async (req,res)=>res.render('admin',{logged:await isAdmin(req)}));
app.post('/admin/login', async (req,res)=>{
 try{
  const email=String(req.body.email||'').trim().toLowerCase();
  if(email!==(process.env.ADMIN_EMAIL||'').toLowerCase())
   return res.status(401).json({error:'Email wla mot de passe ghalat'});
  const j=await authFetch('token?grant_type=password',{email,password:req.body.password||''});
  res.setHeader('Set-Cookie','admin_token='+encodeURIComponent(j.access_token)+'; HttpOnly; Path=/; Max-Age=604800; SameSite=Lax'+(req.protocol==='https'?'; Secure':''));
  res.json({ok:true});
 }catch(e){res.status(401).json({error:'Email wla mot de passe ghalat'})}
});
app.post('/admin/recover', async (req,res)=>{
 try{
  const email=String(req.body.email||'').trim().toLowerCase();
  if(email===(process.env.ADMIN_EMAIL||'').toLowerCase()){
   const base=(req.get('host').includes('localhost')?'http':'https')+'://'+req.get('host');
   await authFetch('recover?redirect_to='+encodeURIComponent(base+'/admin'),{email});
  }
 }catch(e){}
 res.json({ok:true});
});
app.post('/admin/reset', async (req,res)=>{
 try{
  const key=process.env.SUPABASE_PUBLISHABLE_KEY;
  const r=await fetch(process.env.SUPABASE_URL+'/auth/v1/user',{method:'PUT',
   headers:{apikey:key,Authorization:'Bearer '+req.body.token,'Content-Type':'application/json'},
   body:JSON.stringify({password:req.body.password})});
  if(!r.ok)throw new Error('lien sala wla ghalat');
  res.json({ok:true});
 }catch(e){res.status(400).json({error:e.message})}
});
app.post('/admin/logout',(req,res)=>{
 res.setHeader('Set-Cookie','admin_token=; HttpOnly; Path=/; Max-Age=0');
 res.json({ok:true});
});
const guard=async(req,res,next)=>(await isAdmin(req))?next():res.status(401).json({error:'dkhol l admin'});

app.post('/admin/api/upload',guard,upload.single('image'),async(req,res)=>{
 try{
  if(!req.file)throw new Error('ma kaynach tsawira');
  const ext=(req.file.originalname.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'');
  const name=Date.now()+'-'+Math.random().toString(36).slice(2,8)+'.'+ext;
  const key=process.env.SUPABASE_SECRET_KEY;
  const r=await fetch(process.env.SUPABASE_URL+'/storage/v1/object/plant-images/'+name,{
   method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':req.file.mimetype,'x-upsert':'true'},
   body:req.file.buffer});
  if(!r.ok)throw new Error(await r.text());
  res.json({ok:true,url:process.env.SUPABASE_URL+'/storage/v1/object/public/plant-images/'+name});
 }catch(e){res.status(500).json({error:e.message})}
});
app.get('/admin/api/data',guard,async(req,res)=>{
 try{
  const [plants,categories,settings,pages]=await Promise.all([
   sb('plants?select=*&order=sort'),sb('categories?select=*&order=sort'),
   sb('settings?select=*'),sb('pages?select=*')]);
  res.json({plants,categories,pages,settings:Object.fromEntries(settings.map(s=>[s.key,s.value]))});
 }catch(e){res.status(500).json({error:e.message})}
});
const save=(table,row)=>sb(table,{method:'POST',body:JSON.stringify([row])});
const del=(table,col,val)=>sb(table+'?'+col+'=eq.'+encodeURIComponent(val),{method:'DELETE'});
const wrap=fn=>async(req,res)=>{try{await fn(req.body);reload();res.json({ok:true})}
 catch(e){res.status(500).json({error:e.message})}};
app.post('/admin/api/plant',guard,wrap(async p=>{
 if(!p.id||!p.section||!p.data||!p.data.name)throw new Error('id, section, smiya darouriyin');
 p.data.id=p.id;p.data.section=p.section;
 await save('plants',{id:p.id,section:p.section,data:p.data,published:p.published!==false,sort:p.sort||999});
}));
app.post('/admin/api/plant/delete',guard,wrap(p=>del('plants','id',p.id)));
app.post('/admin/api/category',guard,wrap(c=>save('categories',
 {id:c.id,emoji:c.emoji||'🌿',sort:c.sort||99,label:{ar:c.label,description:c.description||''}})));
app.post('/admin/api/category/delete',guard,wrap(c=>del('categories','id',c.id)));
app.post('/admin/api/settings',guard,wrap(s=>sb('settings',{method:'POST',
 body:JSON.stringify(Object.entries(s).map(([key,value])=>({key,value})))})));
app.post('/admin/api/page',guard,wrap(p=>save('pages',
 {slug:p.slug,title:{ar:p.title},content:{ar:p.content},published:p.published!==false})));
};
