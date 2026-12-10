# FirstReply AI

Booking-first assistant for South African businesses. There are two distinct flows:

- **Sales site:** a visitor requests a real contact on their own number. The automated assistant collects the enquiry problem and budget. A person reviews and decides whether to engage; nothing is quoted or sold automatically.
- **Agency pilot:** an authorised integration forwards a recent enquiry and permissions. The assistant calls the lead, offers real calendar slots, and confirms only after an event is saved. If the call does not reach an engaged human, it sends at most one WhatsApp follow-up where permission exists. WhatsApp can also handle the conversation after the prospect replies.

No prerecorded mock conversation or simulated contact option is shown to customers. Automated tests use private provider fixtures and do not send messages or place calls.

## Run locally

Requires Node.js 24 and npm. On Windows PowerShell:

```powershell
npm ci
Copy-Item .env.example .env
New-Item -ItemType Directory -Force data
npm test
npm run build
npm start
```

Open http://localhost:3000. Set `ADMIN_PASSWORD` in `.env` to a long random password (minimum 16 characters); use `ADMIN_USER`, or `owner`, at `/dashboard`. The customer site and dashboard use Next.js App Router and React. The same Node process serves the existing Express APIs and signed callbacks; `npm run dev` starts both in development. Contacts are **off** unless explicitly enabled. The site hides the form when channels are off; the API also refuses submissions. Do not put credentials in GitHub, chat, or frontend code.

## Minimal real-call test

See [the setup and acceptance checklist](docs/live-test.md). You need a Twilio Account SID and Auth Token, a permitted outbound caller number, a verified test destination if using a trial, and a public HTTPS URL for signed callbacks. **No Vapi, OpenAI, or other LLM API key.** Basic Twilio speech recognition and text-to-speech handle the two qualification questions; slot selection is by keypad. Review exact telephony and speech recognition charges before wider use.

## MVP operations

- Use a single Node instance, a persistent volume for SQLite, and TLS at the host/proxy. The Dockerfile runs as non-root. This is not a horizontally scaled, multi-tenant SaaS yet.
- Website lead intake is distinct from agency lead intake. `POST /api/agency/leads` is a trusted bridge for a lead inbox or CRM, not a native Property24 API or inbox access. See the integration example in the checklist.
- A public contact form is gated by Turnstile, channel permission, per-IP and per-number limits and a hard rolling daily cap. Keep private test mode until all live tests pass. Configure billing alerts/limits in the carrier console too.
- One calendar is supported per installation. Give the service account access only to the selected calendar. Only one lead can claim a slot within this installation; changes from other calendar writers between the availability check and insert are possible. Use a dedicated bookable calendar, and block staff commitments on it.
- Call recordings are disabled in the app. Review vendor retention, consent wording, privacy notice and deletion process before processing real leads. Budget and issue are saved as text; use the private dashboard, keep backups restricted, and set an operating retention policy. Dashboard deletion does not delete a remote calendar event or provider logs.
- A provider timeout or process crash during dispatch may need manual reconciliation. The app deliberately avoids automatically retrying ambiguous sends or bookings. Dashboard review and provider logs are the next step.
- The existing ChatGPT Site is separately hosted. This repo does not redeploy it or start calls on publication.
