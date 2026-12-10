fetch('/api/privacy').then(r=>r.json()).then(({email})=>{
  if(!email)return;
  const link=document.createElement('a');link.href='mailto:'+email;link.textContent=email;
  document.getElementById('privacy-contact').replaceChildren('To ask about, correct or delete your information, contact ',link,'.');
}).catch(()=>{});
