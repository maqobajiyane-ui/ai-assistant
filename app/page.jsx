import ContactForm from './ContactForm.jsx';

export const metadata = { title: 'FirstReply AI | Calls and WhatsApp for your business', description: 'A 24/7 assistant for customer enquiries. Request a real call to see whether FirstReply fits your business.' };

export default function Page() {
  return (<>
<a className="skip" href="#main">Skip to content</a>
<header className="top"><nav className="wrap nav" aria-label="Main navigation"><a className="brand" href="/"><span className="mark" aria-hidden="true">≋</span>FirstReply <span className="ai">AI</span></a><div className="navlinks"><a href="#workflow">How it works</a><a href="#fit">Who it’s for</a></div><a href="#contact" className="button small">Try it on my phone</a></nav></header>
<main id="main">
<section className="hero"><div className="wrap hero-grid">
<div className="lead"><p className="eyebrow"><span></span> 24/7 ASSISTANT FOR CUSTOMER ENQUIRIES</p><h1>Reply while the<br />lead is <em>fresh.</em></h1><p className="intro">When a customer leaves their number, your assistant can call, ask the right questions, and book a time that’s actually free. If the call doesn’t go through, it can follow up once on WhatsApp with permission.</p><div className="actions"><a href="#contact" className="button bright">Try it on my phone</a><a href="#workflow" className="quiet">See how it works</a></div><p className="note">Custom workflows for estate agencies and other businesses that rely on enquiries.</p></div>
<section className="demo" id="contact" aria-labelledby="contact-title"><div className="demo-head"><div><p className="eyebrow">REAL CONVERSATION</p><h2 id="contact-title">See if we’re a fit.</h2></div></div>
<p className="demo-note">Tell our automated assistant what’s costing you enquiries and what budget you’ve set aside. A person reviews your answers before we agree to any work or pricing.</p>
<ContactForm />
</section></div></section>
<section className="wrap section" id="workflow"><div className="section-head"><p className="eyebrow">HOW IT WORKS</p><h2>From enquiry to booking.</h2></div>
<div className="steps"><article><h3>Pick up the enquiry</h3><p>Trigger a callback from an enquiry form or an agency’s authorised lead inbox workflow. Callers are told they’re speaking to an automated assistant.</p></article><article><h3>Offer a time that’s free</h3><p>For viewings, the assistant checks the agent’s calendar and confirms only after a booking is saved. For your first conversation with us, it asks about your business and budget instead.</p></article><article><h3>Follow up once, if needed</h3><p>If the call doesn’t reach the person and they agreed to WhatsApp, send one message. They can also choose WhatsApp as their first option.</p></article></div></section>
<section className="industries" id="fit"><div className="wrap section split"><div className="section-head"><p className="eyebrow">WHO IT’S FOR</p><h2>Start with the enquiries you can’t afford to lose.</h2></div><div className="list"><article><div><h3>Estate agencies</h3><p>Respond to listing enquiries while agents are out and offer a viewing time from a connected calendar.</p></div></article><article><div><h3>Workshops and service businesses</h3><p>Capture jobs and appointment requests, with clear rules for when people need to take over.</p></div></article></div></div></section>
</main><footer><div className="wrap bottom"><span>FirstReply AI</span><a href="/privacy">Privacy</a></div></footer>
  </>);
}
