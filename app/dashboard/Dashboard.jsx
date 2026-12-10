'use client';
import {useCallback,useEffect,useState} from 'react';
const statuses={new:'New',review:'Needs review',qualified:'Qualified',closed:'Closed'};
const fields=[['Source','source'],['Phone','phone'],['Property','property'],['Problem','problem'],['Budget','budget'],['Call','call_status'],['WhatsApp','wa_status'],['Consent recorded','consent_at'],['Consent source','consent_version'],['Calendar reference','event_id']];

function Lead({lead,change}){
  const [status,setStatus]=useState(lead.status),[note,setNote]=useState(lead.review_note),[pending,setPending]=useState(false);
  async function save(event){
    event.preventDefault();setPending(true);
    try{await change(lead,'PATCH',{status,note});}finally{setPending(false);}
  }
  async function remove(){
    if(!window.confirm('Delete this contact and dashboard record? Any calendar event must be removed separately.')) return;
    setPending(true);
    try{await change(lead,'DELETE',{});}finally{setPending(false);}
  }
  return <article className="leadrow">
    <h2>{lead.name}</h2><p className="pill">{statuses[lead.status]||lead.status}</p>
    <dl>
    {fields.filter(([,key])=>lead[key]).map(([label,key])=><div key={key} className="lead-pair"><dt>{label}</dt><dd>{lead[key]}</dd></div>)}
    {lead.booking_at&&<div className="lead-pair"><dt>Calendar booking</dt><dd>{new Date(lead.booking_at).toLocaleString('en-ZA',{timeZone:'Africa/Johannesburg'})} SAST</dd></div>}
    </dl>
    <form className="formstack" onSubmit={save}>
      <label>Review status<select value={status} onChange={e=>setStatus(e.target.value)}>{Object.entries(statuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      <label>Private review note<textarea maxLength={500} value={note} onChange={e=>setNote(e.target.value)} /></label>
      <button className="button dark" type="submit" disabled={pending}>Save review</button>
      <button className="button" type="button" onClick={remove} disabled={pending}>Delete dashboard record</button>
    </form>
  </article>;
}

export default function Dashboard(){
  const [data,setData]=useState(null),[filter,setFilter]=useState(''),[message,setMessage]=useState('');
  const load=useCallback(async(signal)=>{
    try{
      const response=await fetch('/api/admin/leads',{signal,cache:'no-store'});
      if(!response.ok)throw Error();
      setData(await response.json());
    }catch{if(!signal?.aborted)setMessage('Could not load the dashboard.');}
  },[]);
  useEffect(()=>{const c=new AbortController();load(c.signal);return()=>c.abort();},[load]);
  async function change(lead,method,body){
    try{
      const response=await fetch('/api/admin/leads/'+encodeURIComponent(lead.id),{method,
        headers:{'Content-Type':'application/json','X-FirstReply':'1'},body:JSON.stringify(body)});
      if(!response.ok)throw Error();
      const result=await response.json();
      setMessage(method==='PATCH'?'Review saved.':result.calendarEventStillExists?'Record deleted. Calendar booking still exists.':'Record deleted.');
      await load();
    }catch{setMessage('Could not save the change.');}
  }
  const metrics=data?.metrics;
  const leads=data?.leads.filter(lead=>!filter||lead.status===filter);
  const badges=metrics?[metrics.publicMode?'Public enabled':'Private test',metrics.today+' / '+metrics.limit+' requests in last 24 hours',
    metrics.voice?'Calling ready':'Calls off',metrics.whatsapp?'WhatsApp ready':'WhatsApp off',metrics.calendar?'Calendar connected':'Calendar off']:[];
  return <>
    <div className="tools">{badges.map(label=><span key={label} className="pill">{label}</span>)}</div>
    <div className="tools"><button className="button dark" type="button" onClick={()=>load()}>Refresh</button>
      <select aria-label="Filter enquiry status" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="">All statuses</option>{Object.entries(statuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select></div>
    <p className="notice" role="status">{message}</p>
    <section aria-label="Enquiries">{!leads?<p>Loading enquiries…</p>:leads.length?leads.map(lead=><Lead key={lead.id+':'+lead.status+':'+lead.review_note} lead={lead} change={change} />):<p>No enquiries match this view.</p>}</section>
  </>;
}
