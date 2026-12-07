const cmod=require('../lib/creators.js'),videoReview=require('../lib/creator-video-review.js'),settlement=require('../lib/creator-settlement.js');

async function evaluatePending(c,id,autoApprove=false){
 const q='?id=eq.'+id+'&status=eq.pending';
 const rows=await cmod.db(c,'GET',q+'&select=wallet,video_id,channel_id,duration_seconds,ai_review');
 if(rows.length!==1)throw Error('not_pending');
 const row=rows[0];if(row.ai_review)return {report:row.ai_review};
 const settings=videoReview.config();if(!settings)throw Error('ai_unavailable');
 // Compare-and-set: concurrent calls cannot start the same review.
 const lock={recommendation:'processing',startedAt:new Date().toISOString()};
 const locked=await cmod.db(c,'PATCH',q+'&ai_review=is.null&select=id',{ai_review:lock});if(locked.length!==1)throw Error('review_busy');
 let report;
 try{
  const verified=await cmod.verifyVideo(c,row.wallet,row.video_id);
  if(row.channel_id&&verified.channel_id!==row.channel_id)throw Error('ownership');
  report=await videoReview.evaluate(settings,row.video_id,verified.duration_seconds);
  const patch={ai_review:report};
  if(autoApprove&&report.recommendation==='candidate_approval'){
   const latest=await cmod.verifyVideo(c,row.wallet,row.video_id);
   if(latest.channel_id!==verified.channel_id||latest.duration_seconds!==verified.duration_seconds)throw Error('ownership');
   Object.assign(patch,latest,{status:'approved',verified_requirements:true,review_method:'gemini_audio',review_note:'Audio criteria checked automatically.',reviewed_at:new Date().toISOString()});
  }
  const done=await cmod.db(c,'PATCH',q+'&ai_review->>recommendation=eq.processing&select='+cmod.fields,patch);
  if(done.length!==1)throw Error('not_pending');
  return {report,submission:done[0]};
 }catch{
  report={recommendation:'uncertain',reason:'Audio review or metadata verification unavailable.',reviewedAt:new Date().toISOString()};
  await cmod.db(c,'PATCH',q+'&ai_review->>recommendation=eq.processing',{ai_review:report});
  return {report};
 }
}

async function settleApproved(c,row){if(!row||row.status!=='approved'||row.review_method!=='gemini_audio'||row.verified_requirements!==true)throw Error('payment_evidence');const pc=await settlement.resolveConfig();if(!pc?.enabled)throw Error('payments_disabled');const prior=await settlement.receipt(pc,settlement.connection(),row);if(prior)return settlement.pay(pc,row);const verified=await cmod.verifyVideo(c,row.wallet,row.video_id);if(verified.channel_id!==row.channel_id)throw Error('ownership');return settlement.pay(pc,row)}
async function paymentStatus(row){if(row?.status!=='approved')return null;const pc=await settlement.resolveConfig();if(!pc)return null;const payment=await settlement.receipt(pc,settlement.connection(),row);if(!payment)return null;return {...payment,epic:await settlement.epicReceipt(new (require('@solana/web3.js').PublicKey)(row.wallet)).catch(()=>null)}}
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');const c=cmod.config();
 const fail=(status,error)=>res.status(status).json({error});const aiReady=!!videoReview.config();const autoApprove=process.env.CREATOR_AUTO_APPROVE==='true';const enabled=!!(c?.enabled&&c.youtubeKey&&c.admins.length&&aiReady);
 if(req.method==='GET'){
  if(req.query?.epic_status==='1'){try{return res.status(200).json(await settlement.epicStatus())}catch{return fail(503,'epic_pool_invalid')}}
  if(req.query?.reserve_status==='1')return res.status(200).json(await settlement.status());
  let s=null;try{s=cmod.session(c,req)}catch{}
  const result={enabled,adminReady:!!c?.admins.length,reviewMode:autoApprove?'automatic_audio':'audio_review_validation',aiReady,autoApprove,youtubeReady:!!c?.youtubeKey,paymentsEnabled:false,epicReady:false,epicRemaining:0,network:'devnet',payment:null,claimReady:false,wallet:s?.wallet||null,affiliate:s?cmod.affiliateLink(s.wallet):null,admin:!!(s&&c.admins.includes(s.wallet)),submission:null};
  try{if(s){const rows=await cmod.db(c,'GET','?wallet=eq.'+s.wallet+'&select='+cmod.fields);result.submission=rows[0]||null;if(result.submission?.status==='approved')result.payment=await paymentStatus(result.submission).catch(()=>null)}const reserve=await settlement.status().catch(()=>null);const epic=await settlement.epicStatus().catch(()=>({ready:false,remaining:0}));result.epicReady=epic.ready;result.epicRemaining=epic.remaining;result.paymentsEnabled=!!reserve?.paymentsEnabled&&epic.ready;result.claimReady=!!(enabled&&autoApprove&&result.paymentsEnabled&&result.submission?.status==='approved'&&result.submission.review_method==='gemini_audio'&&result.submission.verified_requirements===true&&!result.payment?.epic&&epic.remaining>0)}catch{return fail(503,'database')}
  return res.status(200).json(result)
 }
 if(req.method!=='POST')return fail(405,'method');if(![cmod.ORIGIN,'https://cyber-city.fun'].includes(req.headers.origin))return fail(403,'origin');if(!c)return fail(503,'disabled');
 let b;try{b=typeof req.body==='string'?JSON.parse(req.body):req.body;if(!b||JSON.stringify(b).length>26000)throw Error('body')}catch{return fail(400,'request')}
 try{
  if(b.action==='challenge')return res.json(cmod.issue(c,b.wallet));
  if(b.action==='login'){const s=cmod.authenticate(c,b);res.setHeader('Set-Cookie',[cmod.cookie('session',cmod.seal(c,s),1800),cmod.cookie('youtube','',0),cmod.cookie('flow','',0)]);return res.json({wallet:s.wallet})}
  if(b.action==='logout'){res.setHeader('Set-Cookie',['session','youtube','flow'].map(x=>cmod.cookie(x,'',0)));return res.json({ok:true})}
  let s;try{s=cmod.session(c,req)}catch{return fail(401,'session_expired')}
  if(b.action==='submit'){if(!enabled)return fail(503,'disabled');const submission=await cmod.submit(c,s,b);const result=await evaluatePending(c,submission.id,autoApprove).catch(()=>null);const accepted=result?.submission||submission;return res.json({submission:accepted,payment:null,claimReady:accepted.status==='approved'&&accepted.review_method==='gemini_audio'&&accepted.verified_requirements===true})}
  if(b.action==='claim_reward'){if(!enabled||!autoApprove)return fail(503,'disabled');const rows=await cmod.db(c,'GET','?wallet=eq.'+s.wallet+'&status=eq.approved&select='+cmod.fields);if(rows.length!==1)return fail(409,'not_pending');return res.json({payment:await settleApproved(c,rows[0])})}
  if(b.action==='withdraw'){const rows=await cmod.db(c,'DELETE','?wallet=eq.'+s.wallet+'&status=in.(pending,rejected)&select=id');return res.json({removed:rows.length>0})}
  if(!c.admins.includes(s.wallet))return fail(403,'admin');
  if(b.action==='deployment_config'){const p=settlement.config(),digest=process.env.CREATOR_REWARDS_ELF_SHA256||'';return res.json({program:p?.program.toBase58()||'5wvkFxniw8SGspRDzfgU2V691YkqYav6NbZYX6eDuRNJ',sha256:/^[a-f0-9]{64}$/.test(digest)?digest:null,network:'devnet'})}
  if(b.action==='reserve_status')return res.json({reserve:await settlement.status()});
  if(b.action==='admin_list')return res.json({rows:await cmod.db(c,'GET','?select='+cmod.fields+',ai_review&order=created_at.desc&limit=100')});
  if(b.action==='admin_diagnose_video'){const id=cmod.videoId(b.video),metadata=await cmod.diagnoseVideo(c,s.wallet,id);let report=null,audioError=null;if(metadata.publicVideo&&metadata.durationSeconds>0){try{report=await videoReview.evaluate(videoReview.config(),id,metadata.durationSeconds,fetch,true)}catch(e){audioError=/^ai_[a-z_]+$/.test(e.message)?e.message:'ai_provider'}}return res.json({diagnostic:true,metadata,report,audioError,eligible:false,diagnosticOnly:true})}
  if(b.action==='admin_simulate_reward'){return res.json(await settlement.simulateCreator(await settlement.resolveConfig(),s.wallet))}
  // One explicitly authorized Devnet integration test, only the contract owner, only the demonstrated test video.
  // Never create a campaign submission or mark the video as meeting campaign eligibility.
  // The actual program enforces single-use wallet/video/channel receipts and the same reserve limits.
  if(b.action==='admin_real_test_reward'){
   if(s.wallet!==settlement.OWNER.toBase58()||b.confirm!=='DEVNET_TEST_25000')return fail(403,'admin');
   const pc=await settlement.resolveConfig();if(!pc?.enabled||pc.program.toBase58()!=='5wvkFxniw8SGspRDzfgU2V691YkqYav6NbZYX6eDuRNJ')throw Error('payments_disabled');
   const id='pz5hs7GNyRk',metadata=await cmod.diagnoseVideo(c,s.wallet,id);if(!metadata.publicVideo||metadata.durationSeconds!==26)throw Error('video_requirements');
   const testRow={id:'owner-devnet-test-20261206',wallet:s.wallet,video_id:id,channel_id:metadata.channelId,status:'approved',verified_requirements:true,reward_cc:25000,reviewed_at:'2026-12-06T22:28:00Z',review_method:'admin_devnet_integration_test',review_note:'Explicit administrator Devnet payment test; not a qualified campaign submission.'};
   const existing=await settlement.receipt(pc,settlement.connection(),testRow);
   const payment=existing||await settlement.pay(pc,testRow);
   return res.json({test:true,amountCC:25000,payment,reserve:await settlement.status(pc)});
  }
  if(b.action==='audio_test'){if(!aiReady)return fail(503,'ai_unavailable');const id='9hE5-98ZeCg',seconds=await cmod.publicVideoDuration(c,id);const report=await videoReview.evaluate(videoReview.config(),id,seconds);return res.json({report})}
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(b.id||''))return fail(400,'id');
  if(b.action==='pay_approved'){const rows=await cmod.db(c,'GET','?id=eq.'+b.id+'&status=eq.approved&select='+cmod.fields);if(rows.length!==1)return fail(409,'not_pending');return res.json({payment:await settleApproved(c,rows[0])})}
  const q='?id=eq.'+b.id+'&status=eq.pending';
  if(b.action==='audio_review')return res.json(await evaluatePending(c,b.id,autoApprove));
  if(b.action==='decision'){if(!['approved','rejected'].includes(b.status)||typeof b.note!=='string'||!b.note.trim()||b.note.length>2000)return fail(400,'review_required');let verified={};if(b.status==='approved'){const pending=await cmod.db(c,'GET',q+'&select=wallet,channel_id,video_id');if(pending.length!==1)return fail(409,'not_pending');cmod.contentReview(b);verified={...await cmod.verifyVideo(c,pending[0].wallet,pending[0].video_id),verified_requirements:true};if(pending[0].channel_id&&verified.channel_id!==pending[0].channel_id)return fail(409,'ownership')}const rows=await cmod.db(c,'PATCH',q+'&select='+cmod.fields,{...verified,status:b.status,review_note:b.note.trim(),reviewer_wallet:s.wallet,reviewed_at:new Date().toISOString()});if(rows.length!==1)return fail(409,'not_pending');return res.json({submission:rows[0]})}
  return fail(400,'action');
 }catch(e){const allowed=['epic_pool_unavailable','epic_pool_invalid','epic_receipt_invalid','payment_evidence','payment_signer','payments_disabled','reserve_unavailable','payment_unconfirmed','receipt_conflict','program_not_deployed','program_authority','reserve_mint','reserve_invalid','ai_auth','ai_model','ai_quota','ai_bad_request','ai_timeout','session_expired','wallet','proof','signature','expired','video_url','subscribers','ownership','video_requirements','declarations','duplicate','affiliate_missing','review_required','youtube_unavailable','provider','database','ai_unavailable','ai_provider','ai_invalid','ai_incomplete','review_busy','not_pending'];const code=allowed.includes(e.message)?e.message:'request_failed';console.warn('creator action failed',String(b.action||'').slice(0,40),code);return fail(400,code)}
};