# paidcoaching.com portal

An agency home plus a full workspace for each client, behind an invite-only sign-in. One small Node server, no build step, no dependencies.

- Run it: `npm start` (Node 24 or newer), then open http://localhost:4100.
- The very first start creates the king admin from `OWNER_NAME`, `OWNER_EMAIL` and `OWNER_PASSWORD`. They are ignored after that. Never put them in a file that gets committed.
- Invite people on the People page. It gives you a link to send; they choose their own password.
- Add a client with the + in the left bar. Rename, add a picture, manage the team or delete on the client's Team page.
- `config.js` holds the brand, timezones and playbook links.
- Test the maths, sign-in and access rules: `npm test`

## Files

- `server.js`: sign-in, invites, who can see and change what, and storage. `login.html` and `login.js`: the sign-in page. `people.js`: the People page.
- `calc.js`: projections, dates and sales stats. `metrics.js`: scorecard and funnel definitions, scoring, payment link prices. Neither touches the page.
- `app.js`: shell, storage, charts, Home, Sales boards, Projections, Playbooks.
- `client.js`: the client pages. `funnel.js`: Scorecards and Funnel metrics.

## How numbers are counted

- A call is one record. It has no outcome until it is logged, and logging it feeds every page.
- Calls count on the day they happen, bookings on the day they were booked, cash on the day it was paid.
- Show rates use logged calls only, and leave out cancelled and rescheduled ones.
- Cash collected does not subtract refunds, except in Client Tracker.

## Who can do what

- King admin: everything.
- Member: sees only the clients picked for them. Can change calls, leads, daily numbers and the kill list, not setup, the team or payment links. The server enforces this.

## Hosting

- Everything is stored in `data/portal.db`. Back that folder up. A host needs a disk that survives restarts; point `DATA_DIR` at it.
- Set `HOST=0.0.0.0`, and serve it over HTTPS. If it sits behind a proxy that sets `X-Forwarded-For`, set `TRUST_PROXY=1`.

## Limits

- Invites are links you send yourself; the portal doesn't send email.
- If two people edit the same record at the same moment, the last save wins.
- Logins typed into Client assets are stored unencrypted in the database, and everyone invited to that client can see them.
- Projection numbers and the light or dark choice stay in each browser.
- No integrations are connected.
