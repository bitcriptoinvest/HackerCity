const {createHmac,timingSafeEqual}=require('node:crypto');
const MAX=65536;
function mac(key,parts){const h=createHmac('sha256',key);for(const p of parts)h.update(p);return h.digest();}
function createHandler(pay=(vote)=>require('../lib/idlehub-reward.js').payVote(vote),game=()=>process.env.IDLEHUB_JOGO){return async function(req,res){
 const deadline=Date.now()+4200;res.setHeader('Cache-Control','no-store');
 const reply=(status,body)=>res.status(status).json(body);
 if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(405,{erro:'metodo'});}
 const key=process.env.IDLEHUB_CHAVE;
 if(!/^ih_[A-Za-z0-9]{40}$/.test(key||''))return reply(500,{erro:'configuracao'});
 const moment=req.headers['x-idlehub-momento'],sig=req.headers['x-idlehub-assinatura'];
 if(typeof moment!=='string'||!/^\d{1,12}$/.test(moment)||Math.abs(Date.now()/1000-Number(moment))>300||typeof sig!=='string'||!/^sha256=[a-fA-F0-9]{64}$/.test(sig))return reply(401,{erro:'assinatura'});
 let raw;
 try{const chunks=[];let size=0;for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>MAX)return reply(413,{erro:'limite'});chunks.push(b);}raw=Buffer.concat(chunks);}
 catch{return reply(500,{erro:'leitura'});}
 if(!timingSafeEqual(mac(key,[moment,'.',raw]),Buffer.from(sig.slice(7),'hex')))return reply(401,{erro:'assinatura'});
 let body;try{body=JSON.parse(raw.toString('utf8'));}catch{return reply(400,{erro:'json'});}
 if(!body||typeof body!=='object'||Array.isArray(body))return reply(400,{erro:'corpo'});
 if(body.tipo==='verificacao'&&body.teste===true&&typeof body.desafio==='string'&&/^vrf_[A-Za-z0-9_-]{1,200}$/.test(body.desafio))return reply(200,{resposta:mac(key,['verificacao.',body.desafio]).toString('hex')});
 if(body.tipo==='teste'&&body.teste===true)return reply(200,{ok:true,teste:true});
 const event=req.headers['x-idlehub-evento'],gameSlug=game();
 if(body.tipo!=='voto'||body.teste!==false)return reply(400,{erro:'evento'});
 if(typeof gameSlug!=='string'||!/^[-a-z0-9]{1,100}$/.test(gameSlug))return reply(500,{erro:'configuracao'});
 if(body.jogo!==gameSlug||typeof event!=='string'||!/^evt_[A-Za-z0-9_-]{1,200}$/.test(event)||event!==body.evento||event!==req.headers['idempotency-key'])return reply(400,{erro:'evento'});
 if(typeof body.jogador!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(body.jogador))return reply(404,{erro:'jogador'});
 if(Date.now()>=deadline)return reply(503,{erro:'tempo'});
 try{const result=await pay({event,jogador:body.jogador,deadline});return reply(result.status,result.body);}catch{return reply(503,{erro:'pagamento_indisponivel'});}
};}
module.exports=createHandler();module.exports.createHandler=createHandler;
module.exports.config={api:{bodyParser:false}};
