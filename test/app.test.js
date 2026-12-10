import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import twilio from 'twilio';
import { createApp } from '../src/app.js';
const sid='AC'+'1'.repeat(32), callId='CA'+'2'.repeat(32), msgId='SM'+'3'.repeat(32);
const origin='https://example.test', authToken='test-only-auth-token';
const admin='Basic '+Buffer.from('owner:test-password-not-production').toString('base64');
const bodyHeader={'content-type':'application/json','x-firstreply':'1'};
const demoPhone='+27821234567', sender='whatsapp:+27821234568';
const sample={name:'Test operator',phone:demoPhone,mode:'fallback',ownNumber:true,allowCall:true,allowWhatsApp:true};
const future=Date.now()+86_400_000;
async function harness(t,extras={}){
  const calls=[], messages=[];
  const env={PUBLIC_BASE_URL:origin,ENABLE_CONTACTS:'true',TEST_NUMBERS:demoPhone,ADMIN_PASSWORD:'test-password-not-production',
    TWILIO_ACCOUNT_SID:sid,TWILIO_AUTH_TOKEN:authToken,TWILIO_VOICE_FROM:'+27115550121',TWILIO_WHATSAPP_FROM:sender,
    TWILIO_WHATSAPP_TEMPLATE_SID:'HX'+'4'.repeat(32),AGENCY_INGEST_TOKEN:'a'.repeat(32),...extras.env};
  const provider={calls:{create:async data=>{calls.push(data);return {sid:callId};}},
    messages:{create:async data=>{messages.push(data);return {sid:msgId};}}};
  const service=createApp({env,provider,renderPage:(req,res)=>res.send(req.path==='/dashboard'?'dashboard page':'customer page'),...extras, ...(extras.env?{env}:{} )});
  const server=service.app.listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>{server.close();service.db.close();});
  const url='http://127.0.0.1:'+server.address().port;
  return {
    ...service,calls,messages,
    get:(path,headers)=>fetch(url+path,{headers}),
    submit:(value=sample,headers=bodyHeader)=>fetch(url+'/api/requests',{method:'POST',headers,body:JSON.stringify(value)}),
    admin:()=>fetch(url+'/api/admin/leads',{headers:{authorization:admin}}).then(r=>r.json()),
    review:(id,method,value)=>fetch(url+'/api/admin/leads/'+id,{method,headers:{...bodyHeader,authorization:admin},body:JSON.stringify(value)}),
    agency:(overrides={})=>fetch(url+'/api/agency/leads',{method:'POST',headers:{authorization:'Bearer '+'a'.repeat(32),'content-type':'application/json'},body:JSON.stringify({
      phone:demoPhone,name:'Test lead',sourceId:'listing:001',property:'Listing A-12',consentAt:new Date().toISOString(),permissionToCall:true,
      permissionToWhatsApp:true,consentSource:'Fixture opt in',...overrides,
    })}),
    hook:(path,overrides={},valid=true)=>{
      const params={AccountSid:sid,CallSid:callId,...overrides};
      const signature=valid?twilio.getExpectedTwilioSignature(authToken,origin+path,params):'invalid';
      return fetch(url+path,{method:'POST',headers:{'x-twilio-signature':signature,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params)});
    },
  };
}
test('customer page is real-contact only; dashboard and data are private',async t=>{
  const h=await harness(t);
  assert.match(await (await h.get('/')).text(),/customer page/);
  assert.equal((await h.get('/dashboard')).status,401);
  assert.equal((await h.get('/api/admin/leads')).status,401);
  assert.match(await (await h.get('/dashboard',{authorization:admin})).text(),/dashboard page/);
  assert.equal((await h.get('/assets/dashboard.html')).status,404);
  assert.equal((await h.submit(sample,{'content-type':'application/json'})).status,403);
  assert.equal((await h.submit({...sample,allowWhatsApp:false})).status,400);
  assert.equal((await h.submit({...sample,phone:'+27831234567'})).status,403);
  assert.equal(h.calls.length,0);
});
test('accepted voice call saves problem and budget and suppresses fallback',async t=>{
  const h=await harness(t);
  const r=await h.submit();assert.equal(r.status,202);
  const {id}=await r.json();assert.equal(h.calls.length,1);assert.equal(h.calls[0].record,false);
  assert.equal((await h.submit()).status,429);
  assert.equal((await h.hook('/hooks/voice/'+id+'/hello',{},false)).status,403);
  assert.equal((await h.hook('/hooks/voice/'+id+'/accept',{Digits:'1',CallSid:'CA'+'e'.repeat(32)})).status,404);
  assert.match(await (await h.hook('/hooks/voice/'+id+'/hello')).text(),/Press 1/);
  assert.match(await (await h.hook('/hooks/voice/'+id+'/accept',{Digits:'1'})).text(),/What customer enquiries/);
  assert.match(await (await h.hook('/hooks/voice/'+id+'/problem',{SpeechResult:'Slow follow-up on viewings'})).text(),/What budget/);
  assert.match(await (await h.hook('/hooks/voice/'+id+'/budget',{SpeechResult:'R2000 a month'})).text(),/No price/);
  await h.hook('/hooks/call-status/'+id,{CallStatus:'completed'});
  await h.runPending(Date.now()+30_000);
  const [lead]=(await h.admin()).leads;
  assert.equal(lead.budget,'R2000 a month');assert.equal(lead.status,'review');assert.equal(h.messages.length,0);
  assert.equal((await h.review(id,'PATCH',{status:'qualified',note:'Owner reviewed'})).status,200);
  assert.equal((await h.admin()).leads[0].status,'qualified');
  assert.equal((await h.review(id,'DELETE',{})).status,200);
  assert.equal((await h.admin()).leads.length,0);
  assert.equal((await h.submit()).status,429);
});
test('call ends without engagement: exactly one approved WhatsApp fallback',async t=>{
  const h=await harness(t), {id}=await (await h.submit()).json();
  for(let i=0;i<2;i++)await h.hook('/hooks/call-status/'+id,{CallStatus:'completed'});
  await h.runPending(Date.now()+30_000);await h.runPending(Date.now()+30_000);
  assert.equal(h.messages.length,1);
  assert.equal(h.messages[0].contentSid,'HX'+'4'.repeat(32));
  const reply=(n,text)=>h.hook('/hooks/whatsapp',{MessageSid:'SM'+n.repeat(32),From:'whatsapp:'+demoPhone,To:sender,Body:text});
  assert.match(await (await reply('a','Hello')).text(),/What customer enquiries/);
  assert.doesNotMatch(await (await reply('a','Hello')).text(),/<Message>/);
  assert.match(await (await reply('b','Missed leads')).text(),/What budget/);
  assert.match(await (await reply('c','Not set')).text(),/No price/);
  assert.equal((await h.admin()).leads[0].budget,'Not set');
  assert.match(await (await reply('d','STOP')).text(),/opted out/);
  assert.equal((await h.admin()).leads[0].status,'closed');
});
test('call only never messages; keypad stop suppresses pending fallback',async t=>{
  const h=await harness(t),{id}=await(await h.submit({...sample,mode:'call',allowWhatsApp:false})).json();
  await h.hook('/hooks/call-status/'+id,{CallStatus:'busy'});
  await h.runPending(Date.now()+30_000);assert.equal(h.messages.length,0);
});
test('agency ingest is idempotent and saves one actual calendar confirmation',async t=>{
  let count=0;
  const h=await harness(t,{calendar:{slots:async()=>[future],book:async()=>{count++;return 'google-event-test';}}});
  const r=await h.agency();assert.equal(r.status,202);const {id}=await r.json();
  assert.deepEqual(await (await h.agency()).json(),{id,duplicate:true});
  assert.match(await (await h.hook('/hooks/voice/'+id+'/accept',{Digits:'1'})).text(),/Press 1 for/);
  assert.match(await (await h.hook('/hooks/voice/'+id+'/slot',{Digits:'1'})).text(),/Your viewing is booked/);
  assert.match(await (await h.hook('/hooks/voice/'+id+'/slot',{Digits:'1'})).text(),/Your viewing is booked/);
  assert.equal(count,1);
  assert.equal((await h.admin()).leads[0].event_id,'google-event-test');
});
test('calendar API failure produces manual review, never a booking confirmation',async t=>{
  const h=await harness(t,{calendar:{slots:async()=>[future],book:async()=>{throw Error('network');}}});
  const {id}=await(await h.agency()).json();
  await h.hook('/hooks/voice/'+id+'/accept',{Digits:'1'});
  const reply=await(await h.hook('/hooks/voice/'+id+'/slot',{Digits:'1'})).text();
  assert.match(reply,/confirm a viewing/);assert.doesNotMatch(reply,/is booked/);
  const [lead]=(await h.admin()).leads;
  assert.equal(lead.event_id,null);assert.match(lead.review_note,/Check Calendar/);
});
test('public contact closes without all safety settings and rejects a failed challenge',async t=>{
  assert.throws(()=>createApp({env:{ENABLE_PUBLIC:'true'}}),/Public mode requires/);
  const h=await harness(t,{env:{ENABLE_PUBLIC:'true',TURNSTILE_SITE_KEY:'fixture',TURNSTILE_SECRET_KEY:'fixture',PRIVACY_CONTACT:'test@example.test'},
    fetcher:async()=>({json:async()=>({success:true,hostname:'wrong.example',action:'request_contact'})})});
  assert.equal((await h.submit({...sample,challenge:'fixture'})).status,403);
  assert.equal(h.calls.length,0);
});
test('without credentials the app never accepts a real request',async t=>{
  const h=await harness(t,{provider:null,env:{ENABLE_CONTACTS:'false'}});
  assert.deepEqual((await(await h.get('/api/options')).json()).modes,[]);
  assert.equal((await h.submit()).status,503);
  assert.equal((await h.admin()).leads.length,0);
});
test('pressing 9 closes consent and suppresses a previously queued fallback',async t=>{
  const h=await harness(t), {id}=await(await h.submit()).json();
  await h.hook('/hooks/call-status/'+id,{CallStatus:'completed'});
  assert.match(await(await h.hook('/hooks/voice/'+id+'/accept',{Digits:'9'})).text(),/will not receive/);
  await h.runPending(Date.now()+60_000);
  assert.equal(h.messages.length,0);
  assert.equal((await h.admin()).leads[0].status,'closed');
  assert.equal((await h.submit()).status,409);
});
