import Dashboard from './Dashboard.jsx';

export const metadata = { title: 'FirstReply | Private dashboard' };

export default function Page() {
  return (<>
<header className="top"><nav className="wrap nav" aria-label="Navigation"><a className="brand" href="/"><span className="mark" aria-hidden="true">≋</span>FirstReply <span className="ai">AI</span></a><span>Private dashboard</span></nav></header>
<main className="wrap dashboard"><p className="eyebrow">OPERATOR WORKSPACE</p><h1>Enquiries &amp; bookings</h1><p className="muted">Review prospect problems and budgets, or verify property bookings.</p><Dashboard /></main>
  </>);
}
