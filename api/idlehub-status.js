// Public readiness only; never returns keys, tokens or private configuration.
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({erro:'metodo'});}
 try{const r=require('../lib/idlehub-reward.js');r.settings();return res.status(200).json({enabled:true,jogo:r.slug(),reward:100});}
 catch{return res.status(200).json({enabled:false,reward:100});}
};
