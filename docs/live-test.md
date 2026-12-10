# First live test

Start with your own phone and a new test calendar. Keep public mode off until you
can reproduce all the success and failure paths below. Don't share API tokens,
passwords, or service-account JSON in chat.

| Feature | Credentials and settings |
| --- | --- |
| Dashboard | `ADMIN_USER` and a strong `ADMIN_PASSWORD`; create these, not an API purchase |
| Phone | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VOICE_FROM` |
| WhatsApp | Same Twilio credentials, plus `TWILIO_WHATSAPP_FROM` and `TWILIO_WHATSAPP_TEMPLATE_SID` |
| Calendar | `GOOGLE_CALENDAR_ID` and `GOOGLE_SERVICE_ACCOUNT_JSON` |
| Agency bridge | Your own 32+ character `AGENCY_INGEST_TOKEN`, stored only in the authorised bridge |
| Open public intake | `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, and `PRIVACY_CONTACT` |

No paid language model key is required.

## 1. Voice, private and allowlisted

1. Run the app over a public HTTPS endpoint you control. Set `PUBLIC_BASE_URL`
   exactly to the HTTPS origin Twilio will call, with no path.
2. Configure Twilio credentials and a permitted caller ID. On a trial, use the
   permitted trial number and a verified recipient. Try a basic Twilio console
   call first. Country and trial restrictions apply; this is not a free public service.
3. Set `TEST_NUMBERS` to your own +27 number, `ENABLE_CONTACTS=true`,
   `ENABLE_PUBLIC=false`, and a low `MAX_DAILY_REQUESTS`. Restart.
4. Open the website, request a call and press **1**. Answer the problem and
   budget questions. Review the two answers in `/dashboard`. Voice uses ordinary
   Twilio text-to-speech and Gather speech in English, with no LLM. Try a
   few South African accents and budget phrasings before judging accuracy.
5. Verify a disconnected or unknown-signature webhook does not enrol leads.
   Use a second agreed, allowlisted test number for another run inside 24 hours,
   rather than weakening the duplicate protection. Never test on an unsuspecting recipient.

[Twilio voice trial](https://www.twilio.com/docs/usage/trials/try-out-voice)
· [Speech Gather](https://www.twilio.com/docs/voice/twiml/gather)
· [South Africa voice pricing](https://www.twilio.com/en-us/voice/pricing/za)

## 2. WhatsApp and fallback

- Add a WhatsApp-enabled Twilio sender and an approved **no-variable** template
  suitable for both requested WhatsApp contact and missed-call follow-up. Example
  wording to submit for approval: “Thanks for your request. This is FirstReply’s
  automated assistant following up. Reply to continue, or reply STOP to opt out.”
  For an agency installation, match the sender identity and template to the agency.
- Set the provider’s inbound WhatsApp webhook to
  `POST PUBLIC_BASE_URL/hooks/whatsapp`. The app uses the template for the first
  business-initiated message and replies after the contact messages back.
- For private testing only, the Twilio Sandbox requires your recipient to join
  and limits templates; use a compatible approved sender/content SID for the actual
  end-to-end trial. No provider configurations or fees have been verified on your account.
- Request **call first, WhatsApp if the call fails**, don't press 1 or answer,
  and verify one message appears after the final call status. Then test a completed
  conversation separately and verify there was no fallback. Reply STOP and verify
  further contact requests are rejected. No provider is called by repository tests.

[Twilio WhatsApp templates](https://www.twilio.com/docs/whatsapp/tutorial/send-whatsapp-notification-messages-templates)

## 3. Booking and inbox bridge

- Enable Google Calendar API in the service account project. Share one dedicated
  test calendar with its service-account email and grant event modification.
  Store compact credential JSON in a secret; when using a dotenv file, follow
  Node’s quoting rules and keep the JSON on one line. Do not add an attendee:
  the event contains a property label and internal reference, not the lead phone.
- Default slots are 30 minutes, weekdays 09:00–17:00 SAST, at least an hour
  ahead, within seven days. The agent must keep this calendar current.
- Connect the agency's permitted notification mailbox workflow separately.
  Map the **actual** Property24 notification format and verify consent rather
  than treating the mere presence of a number as permission. A verified inbox
  flow or CRM posts the following JSON with `Authorization: Bearer <token>`:

```json
{
  "sourceId": "unique-id-from-authorised-inbox",
  "name": "Test prospect",
  "phone": "+27821234567",
  "property": "Viewing ref A-12",
  "permissionToCall": true,
  "permissionToWhatsApp": false,
  "consentAt": "REPLACE-WITH-ACTUAL-RECENT-ISO-TIME",
  "consentSource": "reference-to-recorded-permission"
}
```

Endpoint: `POST /api/agency/leads` with `Content-Type: application/json`.
This adapter does not log into Property24 or poll your mail without setup.
Save a test booking, verify the exact event, then try a competing event and
confirm the assistant does not claim a booking it cannot save. Use a dedicated
calendar; Google availability plus event creation is not an atomic reservation
against unrelated writers. Opt-in checks, role access and privacy obligations
must be reviewed alongside the actual agency workflow.

[Google free/busy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query)
· [Google events insert](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert)

## Before going public

Set Turnstile to the exact public hostname. Verify the proxy hop count if behind
a trusted reverse proxy, configure spend alerts, limit destination countries in
the carrier console, verify caller identity and WhatsApp sender ownership,
finish the operator’s privacy notice/retention policy, and limit initial volume.
Never expose a service account or Twilio token to a browser. If the pilot is
abused, switch `ENABLE_CONTACTS=false` and restart.
