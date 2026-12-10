import { GoogleAuth } from 'google-auth-library';
import { createHash } from 'node:crypto';
const base = 'https://www.googleapis.com/calendar/v3';
const step = 30 * 60_000;
const format = new Intl.DateTimeFormat('en-ZA', { timeZone:'Africa/Johannesburg', weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', hour12:false });
export const slotLabel = ms => format.format(new Date(ms)) + ' South Africa time';
export function makeCalendar(env) {
  if (!env.GOOGLE_CALENDAR_ID || !env.GOOGLE_SERVICE_ACCOUNT_JSON) return null;
  const auth = new GoogleAuth({ credentials: JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON), scopes:['https://www.googleapis.com/auth/calendar'] });
  const id = env.GOOGLE_CALENDAR_ID;
  const events = base + '/calendars/' + encodeURIComponent(id) + '/events';
  async function call(url, method='GET', data) {
    const client = await auth.getClient();
    return (await client.request({url, method, data, timeout:7000, retry:false})).data;
  }
  async function busy(start,end) {
    const data = await call(base+'/freeBusy','POST',{timeMin:new Date(start).toISOString(),timeMax:new Date(end).toISOString(),items:[{id}]});
    const list=data.calendars?.[id];
    if (!list || list.errors?.length || !Array.isArray(list.busy)) throw Error('Calendar availability unavailable');
    return list.busy.map(x=>[Date.parse(x.start),Date.parse(x.end)]);
  }
  return {
    async slots(now=Date.now()) {
      const start=Math.ceil((now+60*60_000)/step)*step;
      const end=start+7*24*60*60_000;
      const occupied=await busy(start,end), result=[];
      for(let at=start; at+step<=end && result.length<3; at+=step) {
        const d=new Date(at+2*60*60_000), hour=d.getUTCHours();
        if(d.getUTCDay()===0||d.getUTCDay()===6||hour<9||hour>=17)continue;
        if (!occupied.some(([a,b])=>a<at+step && b>at))result.push(at);
      }
      return result;
    },
    async book(lead, at) {
      const eventId='fr'+createHash('sha256').update(lead.id).digest('hex').slice(0,30);
      const existing=await call(events+'/'+eventId).catch(e=>{if(e.response?.status===404)return null;throw e;});
      if(existing) {
        if(existing.status==='cancelled'||Date.parse(existing.start?.dateTime)!==at)throw Error('Calendar event mismatch');
        return existing.id;
      }
      if(at<=Date.now() || (await busy(at,at+step)).some(([a,b])=>a<at+step && b>at))return null;
      try {
        return (await call(events,'POST',{
          id:eventId, summary:'Property viewing: '+lead.property,
          description:'FirstReply booking reference: '+lead.id+'\nSee the private dashboard for the contact.',
          start:{dateTime:new Date(at).toISOString()},end:{dateTime:new Date(at+step).toISOString()},
        })).id;
      }catch(e){
        if(e.response?.status!==409)throw e;
        const saved=await call(events+'/'+eventId);
        if(saved.status==='cancelled'||Date.parse(saved.start?.dateTime)!==at)throw Error('Calendar event mismatch');
        return saved.id;
      }
    },
  };
}
