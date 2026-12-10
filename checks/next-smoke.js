import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

test('built Next pages mount alongside the protected Express API', async t=>{
  const probe=createServer().listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const base='http://127.0.0.1:'+port;
  const password='test-only-credentials-2026';
  const proc=spawn(process.execPath,['src/index.js'],{env:{
    ...process.env,PORT:String(port),HOST:'127.0.0.1',DB_PATH:':memory:',
    ENABLE_CONTACTS:'false',ENABLE_PUBLIC:'false',ADMIN_USER:'owner',
    ADMIN_PASSWORD:password,NEXT_TELEMETRY_DISABLED:'1',
    PUBLIC_BASE_URL:'',TWILIO_ACCOUNT_SID:'',TWILIO_AUTH_TOKEN:'',
    GOOGLE_CALENDAR_ID:'',GOOGLE_SERVICE_ACCOUNT_JSON:'',
  },stdio:['ignore','pipe','pipe']});
  let logs='';proc.stdout.on('data',b=>{logs+=b;});proc.stderr.on('data',b=>{logs+=b;});
  t.after(()=>proc.kill('SIGTERM'));
  let found=false;
  for(let n=0;n<60;n++){
    try{if((await fetch(base+'/health')).ok){found=true;break;}}catch{}
    if(proc.exitCode!==null)break;
    await delay(150);
  }
  assert.ok(found,logs);
  const landing=await fetch(base+'/');const body=await landing.text();
  assert.equal(landing.status,200);
  assert.match(body,/See if we’re a fit/);
  assert.match(body,/Checking contact options/);
  const nonce=landing.headers.get('content-security-policy').match(/'nonce-([^']+)'/)[1];
  assert.ok(body.includes('nonce="'+nonce+'"'),'Next hydration inherits route nonce');
  const asset=body.match(/(?:src|href)="(\/_next\/static\/[^"]+\.(?:js|css))"/);
  assert.ok(asset);
  assert.equal((await fetch(base+asset[1])).status,200);
  assert.equal((await fetch(base+'/dashboard')).status,401);
  assert.equal((await fetch(base+'/%64ashboard',{redirect:'manual'})).status,404);
  const auth={authorization:'Basic '+Buffer.from('owner:'+password).toString('base64')};
  const dash=await fetch(base+'/dashboard',{headers:auth});
  assert.equal(dash.status,200);
  assert.match(dash.headers.get('cache-control'),/no-store/);
  assert.match(await dash.text(),/Enquiries &amp; bookings/);
  assert.equal((await fetch(base+'/privacy')).status,200);
  assert.deepEqual((await(await fetch(base+'/api/options')).json()).modes,[]);
  assert.equal((await fetch(base+'/api/admin/leads')).status,401);
  assert.deepEqual((await(await fetch(base+'/api/admin/leads',{headers:auth})).json()).leads,[]);
});
