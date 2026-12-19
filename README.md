# paidcoaching.com portal

An agency home plus a full workspace for each client. Static HTML, CSS and JS: no build step, no dependencies.

- Run it: open `index.html`, or host the folder anywhere static.
- Add a client with the + in the left bar. Rename, add a picture, manage the team or delete on the client's Team page.
- `config.js` holds the brand, timezones, playbook links and the clients a new browser starts with.
- Test the maths: `node --test`

## Files

- `calc.js`: projections, dates and sales stats. `metrics.js`: scorecard and funnel definitions, scoring, payment link prices. Neither touches the page.
- `app.js`: shell, storage, charts, Home, Sales boards, Projections, Playbooks.
- `client.js`: the client pages. `funnel.js`: Scorecards and Funnel metrics.

## How numbers are counted

- A call is one record. It has no outcome until it is logged, and logging it feeds every page.
- Calls count on the day they happen, bookings on the day they were booked, cash on the day it was paid.
- Show rates use logged calls only, and leave out cancelled and rescheduled ones.
- Cash collected does not subtract refunds, except in Client Tracker.

## Limits

- Everything is saved in one browser (`localStorage`). It does not sync between people or devices, and clearing site data erases it.
- Logins typed into Client assets are stored there as plain text.
- "Sign out" is only a screen. There is no password.
- No integrations are connected.
