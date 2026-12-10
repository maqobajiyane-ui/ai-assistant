const $=id=>document.getElementById(id);
const labels={call:'AI call',whatsapp:'WhatsApp',fallback:'AI call first, WhatsApp if the call fails'};
function consent(){
  const mode=$('mode').value, call=mode!=='whatsapp', wa=mode!=='call';
  $('voice-row').hidden=!call;$('voice').required=call;
  $('wa-row').hidden=!wa;$('wa').required=wa;
}
let widget=null;
function setupChallenge(key){
  const script=document.createElement('script');
  script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.onload=()=>{widget=window.turnstile.render('#challenge',{sitekey:key,action:'request_contact'});};
  script.onerror=()=>{$('outcome').textContent='Verification could not load. Refresh this page.';};
  document.head.append(script);
}
(async()=>{
  try{
    const res=await fetch('/api/options');if(!res.ok)throw Error();
    const settings=await res.json();
    if(!settings.modes.length){$('availability').textContent='Live contact isn’t connected yet. This page does not collect your number.';return;}
    for(const mode of settings.modes){const o=document.createElement('option');o.value=mode;o.textContent=labels[mode];$('mode').append(o);}
    $('availability').textContent=settings.privateTest?'Private test: only pre-approved numbers can be contacted.':'Choose the contact method that suits you.';
    if(settings.turnstileKey)setupChallenge(settings.turnstileKey);
    consent();$('request').hidden=false;
  }catch{$('availability').textContent='Contact options could not load. Refresh this page to try again.';}
})();
$('mode').addEventListener('change',()=>{$('voice').checked=false;$('wa').checked=false;consent();});
$('request').addEventListener('submit',async e=>{
  e.preventDefault();
  $('submit').disabled=true;$('outcome').textContent='Submitting…';
  try{
    const res=await fetch('/api/requests',{method:'POST',headers:{'Content-Type':'application/json','X-FirstReply':'1'},body:JSON.stringify({
      name:$('name').value,phone:$('phone').value,mode:$('mode').value,ownNumber:$('own').checked,
      allowCall:$('voice').checked,allowWhatsApp:$('wa').checked,
      challenge:widget===null?'':window.turnstile.getResponse(widget),
    })});
    const data=await res.json();$('outcome').textContent=data.message||data.error||'No result returned.';
    if(res.ok){$('request').reset();$('request').hidden=true;}
  }catch{$('outcome').textContent='Couldn’t confirm the request. Please don’t submit again yet.';}
  finally{$('submit').disabled=false;if(widget!==null)window.turnstile.reset(widget);}
});
