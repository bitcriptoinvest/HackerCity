const t=require('../lib/whitelist-telegram.js');
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({error:'method'})}
 const s=t.settings(),url=process.env.WHITELIST_SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'',key=process.env.WHITELIST_SUPABASE_SERVICE_ROLE_KEY||'';
 if(!s||process.env.WHITELIST_ENABLED!=='true'||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)||!key)return res.status(503).json({error:'disabled'});
 if(!t.authorized(req.headers['x-telegram-bot-api-secret-token'],s.secret))return res.status(403).json({error:'forbidden'});
 try{await t.processUpdate({url,key},s,typeof req.body==='string'?JSON.parse(req.body):req.body);return res.status(200).json({ok:true})}catch{return res.status(503).json({error:'unavailable'})}
};
