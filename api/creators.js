const cmod=require('../lib/creators.js');
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');const c=cmod.config();
 const fail=(status,error)=>res.status(status).json({error});const enabled=!!(c?.enabled&&c.client&&c.clientSecret&&c.admins.length);
 if(req.method==='GET'&&req.query.oauth==='callback'){
  try{if(!enabled)throw Error('disabled');const s=cmod.session(c,req);const ck=await cmod.completeOAuth(c,req,s);res.setHeader('Set-Cookie',[ck,cmod.cookie('flow','',0)]);return res.redirect(303,'/creators?youtube=connected')}
  catch{res.setHeader('Set-Cookie',cmod.cookie('flow','',0));return res.redirect(303,'/creators?youtube=error')}
 }
 if(req.method==='GET'){
  let s=null;try{s=cmod.session(c,req)}catch{}
  let y=null;if(s)try{y=cmod.youtube(c,req,s)}catch{}
  const result={enabled,adminReady:!!c?.admins.length,aiReady:!!(c?.aiKey&&c?.aiModel),paymentsEnabled:false,wallet:s?.wallet||null,channel:y?.channelId||null,admin:!!(s&&c.admins.includes(s.wallet)),submission:null};
  try{if(s){const rows=await cmod.db(c,'GET','?wallet=eq.'+s.wallet+'&select='+cmod.fields);result.submission=rows[0]||null}}catch{return fail(503,'database')}
  return res.status(200).json(result)
 }
 if(req.method!=='POST')return fail(405,'method');if(req.headers.origin!==cmod.ORIGIN)return fail(403,'origin');if(!c)return fail(503,'disabled');
 let b;try{b=typeof req.body==='string'?JSON.parse(req.body):req.body;if(!b||JSON.stringify(b).length>26000)throw Error('body')}catch{return fail(400,'request')}
 try{
  if(b.action==='challenge')return res.json(cmod.issue(c,b.wallet));
  if(b.action==='login'){const s=cmod.authenticate(c,b);res.setHeader('Set-Cookie',[cmod.cookie('session',cmod.seal(c,s),1800),cmod.cookie('youtube','',0),cmod.cookie('flow','',0)]);return res.json({wallet:s.wallet})}
  if(b.action==='logout'){res.setHeader('Set-Cookie',['session','youtube','flow'].map(x=>cmod.cookie(x,'',0)));return res.json({ok:true})}
  const s=cmod.session(c,req);
  if(b.action==='youtube'){if(!enabled)return fail(503,'disabled');const x=cmod.startOAuth(c,s);res.setHeader('Set-Cookie',x.cookie);return res.json({url:x.url})}
  if(b.action==='submit'){if(!enabled)return fail(503,'disabled');const y=cmod.youtube(c,req,s);return res.json({submission:await cmod.submit(c,s,y,b)})}
  if(b.action==='withdraw'){const rows=await cmod.db(c,'DELETE','?wallet=eq.'+s.wallet+'&status=in.(pending,rejected)&select=id');return res.json({removed:rows.length>0})}
  if(!c.admins.includes(s.wallet))return fail(403,'admin');
  if(b.action==='admin_list')return res.json({rows:await cmod.db(c,'GET','?select='+cmod.fields+'&order=created_at.desc&limit=100')});
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(b.id||''))return fail(400,'id');
  const q='?id=eq.'+b.id+'&status=eq.pending';
  if(b.action==='ai_review'){const rows=await cmod.db(c,'GET',q+'&select=id,transcript,ai_consent,ai_review');if(rows.length!==1)return fail(409,'not_pending');if(rows[0].ai_review)return res.json({review:rows[0].ai_review});const review=await cmod.reviewAI(c,rows[0]);await cmod.db(c,'PATCH',q+'&ai_review=is.null',{ai_review:review});return res.json({review})}
  if(b.action==='decision'){if(!['approved','rejected'].includes(b.status)||typeof b.note!=='string'||!b.note.trim()||b.note.length>2000||b.watched!==true)return fail(400,'review_required');const rows=await cmod.db(c,'PATCH',q+'&select='+cmod.fields,{status:b.status,review_note:b.note.trim(),reviewer_wallet:s.wallet,reviewed_at:new Date().toISOString()});if(rows.length!==1)return fail(409,'not_pending');return res.json({submission:rows[0]})}
  return fail(400,'action');
 }catch(e){const allowed=['wallet','proof','signature','expired','video_url','subscribers','ownership','video_requirements','declarations','transcript_consent','duplicate','channel_selection','ai_unavailable','provider','database'];return fail(400,allowed.includes(e.message)?e.message:'request_failed')}
};