const $=id=>document.getElementById(id);
let current=[];
const fields=[['Source','source'],['Phone','phone'],['Property','property'],['Problem','problem'],['Budget','budget'],['Call','call_status'],['WhatsApp','wa_status'],['Consent recorded','consent_at'],['Consent source','consent_version'],['Calendar reference','event_id']];
const statuses={new:'New',review:'Needs review',qualified:'Qualified',closed:'Closed'};
function node(type,txt,cls){const e=document.createElement(type);if(txt)e.textContent=txt;if(cls)e.className=cls;return e;}
function show(){
  const active=$('filter').value;
  $('leads').replaceChildren();
  for(const lead of current.filter(l=>!active||l.status===active)){
    const article=node('article',null,'leadrow'), details=node('dl');
    article.append(node('h2',lead.name),node('p',statuses[lead.status]||lead.status,'pill'));
    for(const [label,k] of fields){if(lead[k])details.append(node('dt',label),node('dd',lead[k]));}
    if(lead.booking_at)details.append(node('dt','Calendar booking'),node('dd',new Date(lead.booking_at).toLocaleString('en-ZA',{timeZone:'Africa/Johannesburg'})+' SAST'));
    article.append(details);
    const form=node('form',null,'formstack'), label=node('label','Review status'), select=node('select');
    for(const [key,val] of Object.entries(statuses)){const opt=node('option',val);opt.value=key;select.append(opt);}
    select.value=lead.status;label.append(select);
    const noteLabel=node('label','Private review note'), note=node('textarea');note.maxLength=500;note.value=lead.review_note;noteLabel.append(note);
    const save=node('button','Save review','button dark'), del=node('button','Delete dashboard record','button');del.type='button';
    form.append(label,noteLabel,save,del);article.append(form);$('leads').append(article);
    form.addEventListener('submit', async e=>{e.preventDefault();await change(lead,'PATCH',{status:select.value,note:note.value});});
    del.addEventListener('click', async()=>{if(confirm('Delete this contact and dashboard record? Any calendar event must be removed separately.'))await change(lead,'DELETE',{});});
  }
  if(!$('leads').children.length)$('leads').append(node('p','No enquiries match this view.'));
}
async function load(){
  try{
    const res=await fetch('/api/admin/leads');if(!res.ok)throw Error();
    const data=await res.json(); current=data.leads;
    const m=data.metrics;
    $('metrics').replaceChildren(...[m.publicMode?'Public enabled':'Private test',m.today+' / '+m.limit+' requests in last 24 hours',m.voice?'Calling ready':'Calls off',m.whatsapp?'WhatsApp ready':'WhatsApp off',m.calendar?'Calendar connected':'Calendar off'].map(t=>node('span',t,'pill')));
    show();
  }catch{$('status').textContent='Could not load the dashboard.';}
}
async function change(lead,method,body){
  try{
    const res=await fetch('/api/admin/leads/'+encodeURIComponent(lead.id),{method,headers:{'Content-Type':'application/json','X-FirstReply':'1'},body:JSON.stringify(body)});
    if(!res.ok)throw Error();
    const result=await res.json();
    $('status').textContent=method==='DELETE'?(result.calendarEventStillExists?'Record deleted. Calendar booking still exists.':'Record deleted.'):'Review saved.';
    await load();
  }catch{$('status').textContent='Could not save the change.';}
}
$('reload').addEventListener('click',load);$('filter').addEventListener('change',show);load();
