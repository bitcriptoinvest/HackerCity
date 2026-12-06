const s=require('../lib/whitelist-social.js');
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'method'})}
 const q=req.query||{};
 if(q.action==='availability')return res.status(200).json({discord:!!s.config('discord'),x:!!s.config('x')});
 const p=q.provider,c=s.config(p);
 if(!c)return res.status(503).json({error:'unavailable'});
 if(q.action==='start'){
  if(!s.ALLOWED.has(q.origin))return res.status(403).json({error:'origin'});
  // All OAuth redirects and state cookies use the canonical host.
  if(req.headers.host!=='www.cyber-city.fun')return res.redirect(302,s.ORIGIN+'/api/whitelist-social?'+new URLSearchParams({action:'start',provider:p,origin:q.origin}));
  const flow=s.authorize(c,q.origin);res.setHeader('Set-Cookie',flow.cookie);return res.redirect(302,flow.url);
 }
 let flow;try{flow=s.readFlow(req,p,q.state)}catch{return res.status(400).send('Invalid or expired verification.')}
 res.setHeader('Set-Cookie',s.cookie(p,'',0));
 let result='unknown';
 if(!q.error)try{const token=await s.exchange(c,q.code,flow.verifier);result=await s.check(c,token)}catch{/* No fabricated confirmations on failures. */}
 return s.finish(res,p,result,flow.origin);
};
