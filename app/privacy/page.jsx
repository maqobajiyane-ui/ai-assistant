import PrivacyContact from './PrivacyContact.jsx';

export const metadata = { title: 'FirstReply | Contact information' };

export default function Page() {
  return (<>
<main className="wrap section"><a href="/">FirstReply AI</a><h1>How contact requests are handled</h1>
<p>When the pilot is enabled and you request contact, FirstReply uses your name, number and selected permissions to respond to that request. The assistant may convert spoken answers into text. The app stores your responses to the qualification questions, not call audio. Your chosen channel is handled by the connected phone or messaging provider, which may keep its own service records.</p>
<p>Use only your own number. We don’t agree to pricing or services on the call. An operator reviews the information; a viewing request is only confirmed when the calendar booking is saved. You can stop a call using the keypad or opt out by replying STOP on WhatsApp.</p>
<PrivacyContact />
</main>
  </>);
}
