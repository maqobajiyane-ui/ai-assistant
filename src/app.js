import express from 'express';
import helmet from 'helmet';
import twilio from 'twilio';
import { DatabaseSync } from 'node:sqlite';
import { createHash, timingSafeEqual, randomBytes } from 'node:crypto';
import { slotLabel } from './calendar.js';

const states=['new','review','qualified','closed'];
const modes=['call','whatsapp','fallback'];
const fields=['problem','budget'];
const terminal=new Set(['busy','no-answer','failed','canceled','completed']);
const optouts=/^(stop|unsubscribe|cancel|end|quit|opt out)[.! ]*$/i;
const same=(a,b)=>timingSafeEqual(createHash('sha256').update(a).digest(),createHash('sha256').update(b).digest());
const clean=(s,n)=>typeof s==='string'?s.trim().replace(/[\x00-\x1f\x7f]/g,' ').slice(0,n):'';
const channelAddress=/^whatsapp:\+[1-9]\d{7,14}$/;
const date=()=>new Date().toISOString();
function phone(raw){
  const val=clean(raw,32).replace(/[\s()-]/g,'');
  return /^0[1-9]\d{8}$/.test(val)?'+27'+val.slice(1):/^\+27[1-9]\d{8}$/.test(val)?val:'';
}
function run(db,sql,...p){return db.prepare(sql).run(...p);}
function one(db,sql,...p){return db.prepare(sql).get(...p);}
function all(db,sql,...p){return db.prepare(sql).all(...p);}

export function createApp({env={},provider=null,calendar=null,db=new DatabaseSync(env.DB_PATH||':memory:'),fetcher=fetch,renderPage=null,dev=false}={}) {
  const app=express();
  app.disable('x-powered-by');
  app.use(helmet({contentSecurityPolicy:{directives:{'script-src':["'self'",'https://challenges.cloudflare.com'],'frame-src':['https://challenges.cloudflare.com'],'upgrade-insecure-requests':null}}}));
  app.use(express.json({limit:'16kb'}));
  app.use(express.urlencoded({extended:false,limit:'20kb',parameterLimit:45}));
  const base=(env.PUBLIC_BASE_URL||'').replace(/\/$/,'');
  const live=env.ENABLE_CONTACTS==='true';
  const allow=new Set((env.TEST_NUMBERS||'').split(',').map(phone).filter(Boolean));
  const publicMode=env.ENABLE_PUBLIC==='true';
  const privacyEmail=clean(env.PRIVACY_CONTACT,100);
  if(publicMode&&(!live||!base.startsWith('https://')||!env.TURNSTILE_SECRET_KEY||!env.TURNSTILE_SITE_KEY||!env.ADMIN_PASSWORD||env.ADMIN_PASSWORD.length<16||!/^[-+._a-z0-9]+@[-.a-z0-9]+\.[a-z]{2,}$/i.test(privacyEmail)))
    throw Error('Public mode requires HTTPS, Turnstile, live contact, a strong admin password and a privacy contact.');
  const voiceReady=live&&provider&&base.startsWith('https://')&&/^\+[1-9]\d{7,14}$/.test(env.TWILIO_VOICE_FROM||'');
  const waReady=live&&provider&&base.startsWith('https://')&&channelAddress.test(env.TWILIO_WHATSAPP_FROM||'')&&/^HX[\da-f]{32}$/i.test(env.TWILIO_WHATSAPP_TEMPLATE_SID||'');
  const limit=Math.max(1,Math.min(100,Number(env.MAX_DAILY_REQUESTS)||10));
  const trust=env.TRUST_PROXY_HOPS;
  if(trust&&/^\d$/.test(trust))app.set('trust proxy',Number(trust));
  // Never store a recording, raw webhook body or full call transcript.
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS leads (
      id TEXT PRIMARY KEY, created TEXT NOT NULL, source TEXT NOT NULL, ref TEXT UNIQUE,
      name TEXT NOT NULL, phone TEXT NOT NULL, mode TEXT NOT NULL, consent_at TEXT NOT NULL,
      consent_version TEXT NOT NULL, channel_voice INTEGER NOT NULL, channel_wa INTEGER NOT NULL,
      property TEXT NOT NULL DEFAULT '', ip_hash TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new', problem TEXT NOT NULL DEFAULT '', budget TEXT NOT NULL DEFAULT '',
      call_sid TEXT UNIQUE, call_status TEXT NOT NULL DEFAULT '', engaged INTEGER NOT NULL DEFAULT 0,
      fallback_after INTEGER, wa_sid TEXT, wa_status TEXT NOT NULL DEFAULT '', wa_stage TEXT NOT NULL DEFAULT '',
      offer TEXT NOT NULL DEFAULT '[]', booking_at INTEGER, event_id TEXT, review_note TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS request_limits (lead_id TEXT PRIMARY KEY, created TEXT NOT NULL, phone_hash TEXT NOT NULL, ip_hash TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS request_limits_created ON request_limits(created);
    CREATE TABLE IF NOT EXISTS contact_lock (slot INTEGER PRIMARY KEY, lead_id TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS optouts (phone TEXT PRIMARY KEY, updated TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS messages (sid TEXT PRIMARY KEY, response TEXT NOT NULL DEFAULT '', lead_id TEXT);
    CREATE INDEX IF NOT EXISTS leads_phone ON leads(phone,created);
  `);
  const get=id=>one(db,'SELECT * FROM leads WHERE id=?',id);
  const optedOut=number=>!!one(db,'SELECT 1 FROM optouts WHERE phone=?',number);
  const xml=res=>res.set('Cache-Control','no-store').set('Content-Type','text/xml; charset=utf-8');
  const voiceDoc=()=>new twilio.twiml.VoiceResponse();
  const messagingDoc=text=>{const r=new twilio.twiml.MessagingResponse();if(text)r.message(text);return r.toString();};
  const adminAllowed=()=>typeof env.ADMIN_PASSWORD==='string' && env.ADMIN_PASSWORD.length>=16;
  function auth(req,res,next){
    res.set('Cache-Control','no-store');
    if(!adminAllowed())return res.status(503).send('Set a strong ADMIN_PASSWORD to enable the dashboard.');
    const header=req.get('authorization')||'';
    let value='';
    if(header.startsWith('Basic ')) value=Buffer.from(header.slice(6),'base64').toString('utf8');
    if(!same(value,(env.ADMIN_USER||'owner')+':'+env.ADMIN_PASSWORD)) {
      res.set('WWW-Authenticate','Basic realm="FirstReply operator", charset="UTF-8"');
      return res.status(401).send('Sign in to the private dashboard.');
    }
    next();
  }
  function sameOrigin(req,res,next){
    if(!req.is('application/json')||req.get('x-firstreply')!=='1'||
      (req.get('origin')&&req.get('origin')!==(base||req.protocol+'://'+req.get('host'))))
      return res.status(403).json({error:'Submit from this website.'});
    next();
  }
  function signed(req,res,next){
    if(!env.TWILIO_AUTH_TOKEN||req.body?.AccountSid!==env.TWILIO_ACCOUNT_SID) return res.sendStatus(403);
    const sig=req.get('x-twilio-signature')||'';
    if(!twilio.validateRequest(env.TWILIO_AUTH_TOKEN,sig,base+req.originalUrl,req.body))return res.sendStatus(403);
    next();
  }
  function inbound(req,res,next){
    if(!env.AGENCY_INGEST_TOKEN||env.AGENCY_INGEST_TOKEN.length<32||!same(req.get('authorization')||'','Bearer '+env.AGENCY_INGEST_TOKEN))return res.sendStatus(401);
    if(!req.is('application/json'))return res.sendStatus(415);
    next();
  }
  function available(mode){
    return mode==='call'?!!voiceReady:mode==='whatsapp'?!!waReady:!!(voiceReady&&waReady);
  }
  async function challenge(token,ip){
    if(!publicMode)return true;
    if(!env.TURNSTILE_SECRET_KEY||!env.TURNSTILE_SITE_KEY||!token)return false;
    try{
      const res=await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',
        body:new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY,response:token,remoteip:ip}),signal:AbortSignal.timeout(4500)});
      const result=await res.json();
      return result.success===true&&result.action==='request_contact'&&result.hostname===new URL(base).hostname;
    } catch{return false;}
  }
  const rollingDay=()=>new Date(Date.now()-86400000).toISOString();
  const hashNumber=number=>createHash('sha256').update((env.ADMIN_PASSWORD||base||'test')+'|phone|'+number).digest('hex');
  function dayCount(){return one(db,'SELECT COUNT(*) n FROM request_limits WHERE created>=?',rollingDay()).n;}
  function recent(number){return one(db,'SELECT 1 FROM request_limits WHERE phone_hash=? AND created>=?',hashNumber(number),rollingDay());}
  function reserve(data){
    db.exec('BEGIN IMMEDIATE');
    try{
      run(db,'DELETE FROM request_limits WHERE created<?',rollingDay());
      if(dayCount()>=limit||recent(data.phone)){db.exec('ROLLBACK');return null;}
      const id=randomBytes(16).toString('hex');
      run(db,`INSERT INTO leads(id,created,source,ref,name,phone,mode,consent_at,consent_version,channel_voice,channel_wa,property,ip_hash)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,id,date(),data.source,data.ref||null,data.name,data.phone,data.mode,
        data.consent_at,data.consent_version,+data.voice,+data.wa,data.property||'',data.ipHash||'');
      run(db,'INSERT INTO request_limits VALUES(?,?,?,?)',id,date(),hashNumber(data.phone),data.ipHash||'');
      db.exec('COMMIT');return get(id);
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function safeForContact(lead){
    return !optedOut(lead.phone) && (publicMode || allow.has(lead.phone));
  }
  async function sendWhatsApp(lead) {
    const sent=run(db,`UPDATE leads SET wa_status='sending',wa_stage='awaiting_reply'
      WHERE id=? AND channel_wa=1 AND wa_status='' AND engaged=0`,lead.id).changes;
    if(!sent||!waReady||!safeForContact(lead))return false;
    try{
      const out=await provider.messages.create({
        from:env.TWILIO_WHATSAPP_FROM,to:'whatsapp:'+lead.phone,
        contentSid:env.TWILIO_WHATSAPP_TEMPLATE_SID,statusCallback:base+'/hooks/message-status/'+lead.id,
      });
      run(db,`UPDATE leads SET wa_sid=COALESCE(wa_sid,?),wa_status=CASE WHEN wa_status='sending' THEN 'queued' ELSE wa_status END WHERE id=?`,out.sid,lead.id);
      return true;
    }catch{
      run(db,"UPDATE leads SET wa_status='dispatch_uncertain',status='review' WHERE id=? AND wa_status='sending'",lead.id);
      return false;
    }
  }
  async function dispatch(lead) {
    if(!safeForContact(lead))return false;
    if(lead.mode==='whatsapp')return sendWhatsApp(lead);
    run(db,"UPDATE leads SET call_status='sending' WHERE id=?",lead.id);
    try{
      const out=await provider.calls.create({
        url:base+'/hooks/voice/'+lead.id+'/hello',
        to:lead.phone,from:env.TWILIO_VOICE_FROM,method:'POST',
        statusCallback:base+'/hooks/call-status/'+lead.id,statusCallbackMethod:'POST',
        statusCallbackEvent:['initiated','ringing','answered','completed'],
        timeout:20,timeLimit:180,record:false,
      });
      run(db,`UPDATE leads SET call_sid=COALESCE(call_sid,?),call_status=CASE WHEN call_status='sending' THEN 'queued' ELSE call_status END WHERE id=?`,out.sid,lead.id);
      return true;
    }catch(e){
      // A carrier/API timeout may still have created the call. Never resend on an ambiguous outcome.
      const definite=Number(e?.status)>=400&&Number(e?.status)<500&&Number(e?.status)!==429;
      run(db,`UPDATE leads SET call_status=?,fallback_after=?,status='review' WHERE id=? AND call_status='sending'`,
        definite?'rejected':'dispatch_uncertain',definite&&lead.mode==='fallback'?Date.now()+5000:null,lead.id);
      return definite&&lead.mode==='fallback';
    }
  }
  let running=false;
  async function runPending(now=Date.now()){
    if(running)return;
    running=true;
    try{
      for(const lead of all(db,'SELECT * FROM leads WHERE fallback_after<=? AND wa_status=\'\' AND engaged=0 LIMIT 10',now)){
        if(!safeForContact(lead)||!waReady) {
          run(db,"UPDATE leads SET fallback_after=NULL,status='review' WHERE id=?",lead.id);continue;
        }
        await sendWhatsApp(lead);
      }
    }finally{running=false;}
  }
  app.get('/api/options',(_req,res)=>res.set('Cache-Control','no-store').json({
    modes:modes.filter(available),privateTest:!publicMode,
    turnstileKey:publicMode?env.TURNSTILE_SITE_KEY||null:null,
  }));
  app.post('/api/requests',sameOrigin,async(req,res)=>{
    const mode=clean(req.body?.mode,12), number=phone(req.body?.phone), name=clean(req.body?.name,80);
    const voice=mode!=='whatsapp',wa=mode!=='call';
    if(!modes.includes(mode)||!name||!number||req.body?.ownNumber!==true||(voice&&req.body?.allowCall!==true)||(wa&&req.body?.allowWhatsApp!==true))return res.status(400).json({error:'Check your South African number and give permission for your selected channels.'});
    if(!available(mode))return res.status(503).json({error:'That contact option is not connected yet.'});
    if(!publicMode&&!allow.has(number))return res.status(403).json({error:'This setup can contact approved test numbers only.'});
    if(!await challenge(clean(req.body?.challenge,2048),req.ip||''))return res.status(403).json({error:'The verification check did not pass. Refresh and retry.'});
    const ipHash=createHash('sha256').update((env.ADMIN_PASSWORD||base||'test')+'|'+req.ip).digest('hex');
    if(one(db,'SELECT COUNT(*) n FROM request_limits WHERE ip_hash=? AND created>=?',ipHash,new Date(Date.now()-3600000).toISOString()).n>=3)
      return res.status(429).json({error:'The request limit has been reached. Try again later.'});
    if(optedOut(number))return res.status(409).json({error:'Contact could not be started. Please use your existing contact channel.'});
    const lead=reserve({source:'website',name,phone:number,mode,voice,wa,consent_at:date(),consent_version:'website-v1',ipHash});
    if(!lead)return res.status(429).json({error:'A request already exists or the daily limit was reached.'});
    const queued=await dispatch(lead);
    return res.status(queued?202:502).json(queued?{message:'Request received. Keep your phone nearby.',id:lead.id}:{error:'We could not confirm that contact started. Please do not submit again.'});
  });
  app.post('/api/agency/leads',inbound,async(req,res)=>{
    const number=phone(req.body?.phone),name=clean(req.body?.name,80),ref=clean(req.body?.sourceId,120);
    const property=clean(req.body?.property,100), cons=clean(req.body?.consentAt,40);
    const at=Date.parse(cons);
    if(!ref||!property||!name||!number||req.body?.permissionToCall!==true||!Number.isFinite(at)||at<Date.now()-86400000||at>Date.now()+60000||!clean(req.body?.consentSource,120))
      return res.status(400).json({error:'Provide a recent enquiry, property reference, and recorded consent.'});
    const already=one(db,'SELECT id FROM leads WHERE ref=?','agency:'+ref);
    if(already)return res.status(200).json({id:already.id,duplicate:true});
    const wa=req.body?.permissionToWhatsApp===true,mode=wa?'fallback':'call';
    if(!available(mode))return res.status(503).json({error:'Required contact channels are unavailable.'});
    if(!(publicMode||allow.has(number))||optedOut(number))return res.status(403).json({error:'Contact not permitted.'});
    const lead=reserve({source:'agency',ref:'agency:'+ref,property,name,phone:number,mode,voice:true,wa,
      consent_at:new Date(at).toISOString(),consent_version:'agency:'+clean(req.body.consentSource,120)});
    if(!lead)return res.status(429).json({error:'Contact already requested or daily limit reached.'});
    const queued=await dispatch(lead);
    return res.status(queued?202:502).json({id:lead.id,queued});
  });
  app.post('/hooks/call-status/:id',signed,(req,res)=>{
    const lead=get(req.params.id);
    if(!lead||!/^CA[\da-f]{32}$/i.test(req.body.CallSid||'')||(lead.call_sid&&lead.call_sid!==req.body.CallSid))return res.sendStatus(404);
    const status=clean(req.body.CallStatus,20);
    if(!terminal.has(lead.call_status) || lead.call_status===status){
      run(db,`UPDATE leads SET call_sid=COALESCE(call_sid,?),call_status=?,
        fallback_after=COALESCE(fallback_after,?) WHERE id=?`,req.body.CallSid,status,
        terminal.has(status)&&lead.mode==='fallback'&&!lead.engaged?Date.now()+12000:null,lead.id);
    }
    res.sendStatus(204);
  });
  app.post('/hooks/message-status/:id',signed,(req,res)=>{
    const lead=get(req.params.id), sid=req.body.MessageSid;
    if(!lead||!/^SM[\da-f]{32}$/i.test(sid||'')||(lead.wa_sid&&lead.wa_sid!==sid))return res.sendStatus(404);
    const next=clean(req.body.MessageStatus,22);
    const rank={sending:0,queued:1,sending_provider:1,sent:2,delivered:3,read:4,failed:4,undelivered:4};
    const mapped=next==='sending'?'sending_provider':next;
    if(rank[mapped]!==undefined&&(rank[lead.wa_status]??0)<=rank[mapped]){
      run(db,'UPDATE leads SET wa_sid=COALESCE(wa_sid,?),wa_status=? WHERE id=?',sid,mapped,lead.id);
    }
    res.sendStatus(204);
  });
  const choose=(lead,index)=>JSON.parse(lead.offer)[index]??null;
  async function offer(lead){
    if(!calendar)return [];
    try{
      const slots=(await calendar.slots()).filter(at=>!one(db,'SELECT 1 FROM contact_lock WHERE slot=?',at)).slice(0,3);
      run(db,'UPDATE leads SET offer=? WHERE id=?',JSON.stringify(slots),lead.id);
      return slots;
    }catch{return [];}
  }
  async function book(lead,at){
    if(!calendar||!at)return {kind:'unavailable'};
    const current=get(lead.id);
    if(current.event_id)return {kind:'confirmed',at:current.booking_at};
    if(!safeForContact(current))return {kind:'unavailable'};
    if(!run(db,'INSERT OR IGNORE INTO contact_lock(slot,lead_id) VALUES(?,?)',at,lead.id).changes)return {kind:'unavailable'};
    try {
      const event=await calendar.book(lead,at);
      if(!event){run(db,'DELETE FROM contact_lock WHERE lead_id=?',lead.id);return {kind:'unavailable'};}
      run(db,"UPDATE leads SET status='review', booking_at=?,event_id=? WHERE id=?",at,event,lead.id);
      return {kind:'confirmed',at};
    }catch{
      // Booking may exist upstream after a timeout; leave the reservation for manual verification.
      run(db,"UPDATE leads SET status='review',review_note='Check Calendar for a possibly completed booking before offering the slot again.' WHERE id=?",lead.id);
      return {kind:'uncertain'};
    }
  }
  function gather(doc,id,step,text,input='dtmf',count=1){
    const attrs={action:base+'/hooks/voice/'+id+'/'+step,method:'POST',input,timeout:5,actionOnEmptyResult:true};
    if(input==='dtmf')attrs.numDigits=count;
    else {attrs.speechTimeout='auto';attrs.language='en-GB';}
    doc.gather(attrs).say({},text);
  }
  const voiceSay=(doc,text)=>doc.say({},text);
  function speakQuestion(doc,lead,question,retry=false){
    gather(doc,lead.id,question+(retry?'-retry':''),question==='problem'
      ?'What customer enquiries are you missing or spending too much time on?'
      :'What budget have you set aside to fix that? You can also say not set yet.','speech');
  }
  const updateField=(lead,field,value)=>{if(fields.includes(field))run(db,'UPDATE leads SET '+field+"=?, status='review' WHERE id=?",value,lead.id);};
  const slotsText=slots=>slots.map((at,i)=>'Press '+(i+1)+' for '+slotLabel(at)+'.').join(' ');
  const stopLead=lead=>{
    run(db,'INSERT OR IGNORE INTO optouts(phone,updated) VALUES(?,?)',lead.phone,date());
    run(db,"UPDATE leads SET fallback_after=NULL,status='closed' WHERE phone=?",lead.phone);
  };

  app.post('/hooks/voice/:id/:step',signed,async(req,res)=>{
    const lead=get(req.params.id);
    const sid=req.body.CallSid;
    if(!lead||!/^CA[\da-f]{32}$/i.test(sid||'')||(lead.call_sid&&lead.call_sid!==sid))return res.sendStatus(404);
    const doc=voiceDoc(), step=req.params.step, digit=clean(req.body.Digits,3), speech=clean(req.body.SpeechResult,400);
    if(!safeForContact(lead)){doc.hangup();return xml(res).send(doc.toString());}
    run(db,'UPDATE leads SET call_sid=COALESCE(call_sid,?) WHERE id=?',sid,lead.id);
    if(step==='hello'){
      gather(doc,lead.id,'accept','Hello, I’m the FirstReply automated assistant calling about your request. Press 1 to continue or 9 to stop contact.');
    }else if(step==='accept'){
      if(digit==='9'){stopLead(lead);voiceSay(doc,'You will not receive a follow-up. Goodbye.');doc.hangup();}
      else if(digit!=='1'){doc.hangup();}
      else{
        run(db,"UPDATE leads SET engaged=1, fallback_after=NULL, status='review' WHERE id=?",lead.id);
        if(lead.source==='website')speakQuestion(doc,lead,'problem');
        else{
          const slots=await offer(lead);
          if(slots.length)gather(doc,lead.id,'slot','Here are the available viewing times. '+slotsText(slots));
          else {voiceSay(doc,'I can’t confirm a viewing right now. The agency can review your request.');doc.hangup();}
        }
      }
    }else if(!lead.engaged){doc.hangup();}
    else if(/^(problem|budget)(-retry)?$/.test(step)&&lead.source==='website'){
      const field=step.split('-')[0];
      if(optouts.test(speech)){stopLead(lead);voiceSay(doc,'You will not receive a follow-up. Goodbye.');doc.hangup();}
      else if(!speech&&!step.endsWith('-retry'))speakQuestion(doc,lead,field,true);
      else {
        if(speech)updateField(lead,field,speech);
        if(field==='problem')speakQuestion(doc,lead,'budget');
        else{voiceSay(doc,'Thank you. The FirstReply team will review your answers. No price or service has been agreed.');doc.hangup();}
      }
    }else if(step==='slot'&&lead.source==='agency'){
      const selected=/^[123]$/.test(digit)?choose(lead,Number(digit)-1):null;
      const result=await book(lead,selected);
      voiceSay(doc,result.kind==='confirmed'?'Your viewing is booked for '+slotLabel(result.at)+'.':
        'I couldn’t confirm a viewing. The agency can review your request.');
      doc.hangup();
    }else doc.hangup();
    xml(res).send(doc.toString());
  });

  app.post('/hooks/whatsapp',signed,async(req,res)=>{
    const inbound=clean(req.body.From,40),number=phone(inbound.replace(/^whatsapp:/,''));
    const sid=clean(req.body.MessageSid,40),body=clean(req.body.Body,400);
    if(!channelAddress.test(inbound)||!number||req.body.To!==env.TWILIO_WHATSAPP_FROM||!/^SM[\da-f]{32}$/i.test(sid)) return res.sendStatus(400);
    const prior=one(db,'SELECT response FROM messages WHERE sid=?',sid);
    // Return empty on retries so the same inbound webhook can't send a second reply.
    if(prior)return xml(res).send(messagingDoc(''));
    run(db,"INSERT INTO messages(sid) VALUES(?)",sid);
    const lead=one(db,`SELECT * FROM leads WHERE phone=? AND channel_wa=1 AND wa_status IN ('sending','sending_provider','queued','sent','delivered','read')
      AND created>=? ORDER BY created DESC LIMIT 1`,number,new Date(Date.now()-86400000).toISOString());
    let answer='';
    if(optouts.test(body)){
      run(db,'INSERT OR IGNORE INTO optouts(phone,updated) VALUES(?,?)',number,date());
      run(db,"UPDATE leads SET fallback_after=NULL,status='closed' WHERE phone=?",number);
      answer='You’re opted out. No further follow-up will be sent.';
    }else if(lead&&safeForContact(lead)&&body){
      if(lead.wa_stage==='awaiting_reply'){
        const accepted=run(db,"UPDATE leads SET wa_stage='starting', status='review' WHERE id=? AND wa_stage='awaiting_reply'",lead.id).changes;
        if(accepted&&lead.source==='website'){
          run(db,"UPDATE leads SET wa_stage='problem' WHERE id=?",lead.id);
          answer='I’m the FirstReply automated assistant. What customer enquiries are you missing or spending too much time on? Reply STOP to opt out.';
        }else if(accepted){
          const slots=await offer(lead);
          run(db,'UPDATE leads SET wa_stage=? WHERE id=?',slots.length?'slot':'done',lead.id);
          answer=slots.length?'I’m the automated assistant following up on your viewing request. Reply with a number:\n'+
            slots.map((at,i)=>(i+1)+'. '+slotLabel(at)).join('\n')+'\nReply STOP to opt out.'
            :'I couldn’t confirm availability. The agency can review your request.';
        }
      }else if(lead.wa_stage==='problem'){
        if(run(db,"UPDATE leads SET problem=?,wa_stage='budget' WHERE id=? AND wa_stage='problem'",body,lead.id).changes)
          answer='What budget have you set aside to fix that? You can also reply “not set yet”.';
      }else if(lead.wa_stage==='budget'){
        if(run(db,"UPDATE leads SET budget=?,wa_stage='done',status='review' WHERE id=? AND wa_stage='budget'",body,lead.id).changes)
          answer='Thanks. The FirstReply team will review your answers. No price or service has been agreed.';
      }else if(lead.wa_stage==='slot'){
        const slot=/^[123]$/.test(body)?choose(lead,Number(body)-1):null;
        if(!slot)answer='Please reply with one of the numbered viewing times, or STOP to opt out.';
        else if(run(db,"UPDATE leads SET wa_stage='booking' WHERE id=? AND wa_stage='slot'",lead.id).changes){
          const outcome=await book(lead,slot);
          run(db,"UPDATE leads SET wa_stage='done',status='review' WHERE id=?",lead.id);
          answer=outcome.kind==='confirmed'?'Your viewing is booked for '+slotLabel(outcome.at)+'.':'I couldn’t confirm that viewing. The agency can review your request.';
        }
      }
    }
    run(db,'UPDATE messages SET lead_id=? WHERE sid=?',lead?.id||null,sid);
    xml(res).send(messagingDoc(answer));
  });
  function frontend(req,res,next){
    if(!renderPage)return res.sendStatus(503);
    if(!req.path.startsWith('/_next/')){
      const nonce=randomBytes(18).toString('base64');
      const script=["'self'", "'nonce-"+nonce+"'", "'strict-dynamic'", 'https://challenges.cloudflare.com'];
      if(dev)script.push("'unsafe-eval'");
      const csp=[
        "default-src 'self'", "script-src "+script.join(' '),
        "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
        "connect-src 'self' https://challenges.cloudflare.com"+(dev?" ws:":""),
        "frame-src https://challenges.cloudflare.com", "frame-ancestors 'self'",
        "form-action 'self'","base-uri 'self'","object-src 'none'",
      ].join('; ');
      req.headers['x-nonce']=nonce;
      req.headers['content-security-policy']=csp;
      res.set('Content-Security-Policy',csp);
    }
    // Next handles only named page routes and its static assets. APIs and provider webhooks remain Express routes.
    Promise.resolve(renderPage(req,res)).catch(next);
  }
  app.get('/dashboard',auth,frontend);
  app.get('/api/admin/leads',auth,(_req,res)=>res.json({
    metrics:{today:dayCount(),limit,publicMode,calendar:!!calendar,voice:!!voiceReady,whatsapp:!!waReady},
    leads:all(db,`SELECT id,created,name,phone,source,property,mode,consent_at,consent_version,status,problem,
      budget,call_status,engaged,wa_status,booking_at,event_id,review_note FROM leads ORDER BY created DESC LIMIT 100`),
  }));
  app.patch('/api/admin/leads/:id',auth,sameOrigin,(req,res)=>{
    const status=clean(req.body?.status,20), note=clean(req.body?.note,500);
    if(!states.includes(status))return res.status(400).json({error:'Choose a review status.'});
    if(!run(db,'UPDATE leads SET status=?,review_note=? WHERE id=?',status,note,req.params.id).changes)return res.sendStatus(404);
    res.json({ok:true});
  });
  app.delete('/api/admin/leads/:id',auth,sameOrigin,(req,res)=>{
    const lead=get(req.params.id);
    if(!lead)return res.sendStatus(404);
    // Preserve opt-outs and booking reservations; delete contact data and linked message references.
    run(db,'DELETE FROM messages WHERE lead_id=?',lead.id);
    run(db,'DELETE FROM leads WHERE id=?',lead.id);
    res.json({ok:true,calendarEventStillExists:!!lead.event_id});
  });
  app.get('/health',(_req,res)=>res.json({ok:true}));
  app.get('/api/privacy',(_req,res)=>res.json({email:publicMode?privacyEmail:null}));
  app.get(['/privacy','/'],frontend);
  app.get(/^\/_next\/static\//,frontend);
  app.use((err,req,res,_next)=>{
    const status=err?.status===400||err?.status===413?err.status:500;
    if(status===500)console.error('Request failed:',req.method);
    res.status(status).json({error:status===500?'Unable to complete the request.':'Invalid request.'});
  });
  return {app, db, runPending};
}
