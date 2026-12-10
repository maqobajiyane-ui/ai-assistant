'use client';
import { useEffect, useRef, useState } from 'react';

const labels = {
  call: 'AI call',
  whatsapp: 'WhatsApp',
  fallback: 'AI call first, WhatsApp if the call fails',
};

export default function ContactForm() {
  const [settings, setSettings] = useState(null);
  const [availability, setAvailability] = useState('Checking contact options…');
  const [mode, setMode] = useState('');
  const [voice, setVoice] = useState(false);
  const [whatsapp, setWhatsApp] = useState(false);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const challenge = useRef(null);
  const widget = useRef(null);
  const widgetErr = 'Verification could not load. Refresh this page.';

  useEffect(() => {
    const cancel = new AbortController();
    (async () => {
      try {
        const response = await fetch('/api/options', {signal: cancel.signal, cache:'no-store'});
        if (!response.ok) throw Error();
        const data = await response.json();
        setMode(data.modes[0] || '');
        setSettings(data);
        setAvailability(!data.modes.length
          ? 'Live contact isn’t connected yet. This page does not collect your number.'
          : data.privateTest ? 'Private test: only pre-approved numbers can be contacted.'
            : 'Choose the contact method that suits you.');
      } catch {
        if (!cancel.signal.aborted) setAvailability('Contact options could not load. Refresh this page to try again.');
      }
    })();
    return () => cancel.abort();
  }, []);

  useEffect(() => {
    if (!settings?.turnstileKey || !settings.modes.length || !challenge.current || submitted) return;
    let active = true;
    const script = document.createElement('script');
    const render = () => {
      if (!active || widget.current !== null || !challenge.current) return;
      try {
        widget.current = window.turnstile.render(challenge.current, {sitekey:settings.turnstileKey,action:'request_contact'});
      } catch { setStatus(widgetErr); }
    };
    if (window.turnstile?.render) render();
    else {
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.onload = render;
      script.onerror = () => { if(active) setStatus(widgetErr); };
      document.head.append(script);
    }
    return () => {
      active = false;
      script.remove();
      if (widget.current !== null) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [settings, submitted]);

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const token = widget.current === null ? '' : window.turnstile?.getResponse(widget.current) || '';
    if (settings?.turnstileKey && !token) { setStatus('Complete the verification before submitting.'); return; }
    setPending(true);
    setStatus('Submitting…');
    try {
      const response = await fetch('/api/requests', {
        method:'POST', headers:{'Content-Type':'application/json','X-FirstReply':'1'},
        body:JSON.stringify({
          name:values.get('name'), phone:values.get('phone'), mode, ownNumber:values.get('own')==='on',
          allowCall:voice, allowWhatsApp:whatsapp, challenge:token,
        }),
      });
      const data = await response.json();
      setStatus(data.message || data.error || 'No result returned.');
      if (response.ok) { form.reset(); setSubmitted(true); }
    } catch { setStatus('Couldn’t confirm the request. Please don’t submit again yet.'); }
    finally {
      setPending(false);
      if (widget.current !== null) window.turnstile?.reset(widget.current);
    }
  }

  return <>
    <p className="notice" role="status">{availability}</p>
    {!!settings?.modes.length && !submitted && <form className="formstack" onSubmit={submit}>
      <label htmlFor="name">Your name</label><input id="name" name="name" maxLength={80} autoComplete="name" required />
      <label htmlFor="phone">South African mobile number</label><input type="tel" id="phone" name="phone" autoComplete="tel" placeholder="082 123 4567" required maxLength={25} />
      <label htmlFor="mode">How should we contact you?</label>
      <select id="mode" name="mode" value={mode} onChange={event => { setMode(event.target.value); setVoice(false); setWhatsApp(false); }}>
        {settings.modes.map(channel => <option key={channel} value={channel}>{labels[channel]}</option>)}
      </select>
      <label className="check"><input type="checkbox" name="own" required /> This is my number.</label>
      {mode !== 'whatsapp' && <label className="check"><input type="checkbox" checked={voice} onChange={event => setVoice(event.target.checked)} required /> I agree to receive one automated call about this request.</label>}
      {mode !== 'call' && <label className="check"><input type="checkbox" checked={whatsapp} onChange={event => setWhatsApp(event.target.checked)} required /> I agree to receive a WhatsApp message about this request. I can reply STOP.</label>}
      <div ref={challenge}></div><button className="button dark" type="submit" disabled={pending}>Request contact</button>
      <p className="demo-note">How we use your answers and contact details: <a href="/privacy">privacy information</a>.</p>
    </form>}
    <p className="notice" role="status">{status}</p>
  </>;
}
