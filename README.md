# paidcoaching.com portal

An agency home plus a full workspace for each client, behind an invite-only sign-in. A small Node server and Postgres, no build step.

- Online: Vercel deploys `main` to https://org.paidcoaching.com. See Hosting.
- On a computer: `npm install`, then `npm start` (Node 24 or newer) and open http://localhost:4100. It keeps its own separate data in `data/`.
- The first start on an empty database creates the king admin from `OWNER_NAME`, `OWNER_EMAIL` and `OWNER_PASSWORD`. They are ignored after that. Never commit them.
- Add someone on a client's Team page, or invite them on the People page. They get an email with a one-time link and choose their own password. Team shows each login as Pending until they do, then Active. Removing someone from a team also closes that client to their login.
- Add a client with the + in the left bar. Rename, add a picture, manage the team or delete on the client's Team page.
- `web/config.js` holds the brand, timezones and playbook links.
- Test the maths, sign-in and access rules: `npm test`

## Files

- `portal.js`: sign-in, invites, and who can see and change what. `db.js`: Postgres. `email.js`: invite emails. `connections.js`: keys and updates for every service. `payments.js` reads Stripe, Whop and Commas; `sources.js` reads everything else; `records.js` merges what they send into calls, leads and numbers; `reader.js` asks Claude to read calls; `common.js` holds web requests and dates. `api/index.js` runs it on Vercel, `server.js` on a computer.
- `web/`: the pages, only sent to people who are signed in (except the sign-in page). `public/` is open to everyone, so keep it to `robots.txt`.
- In `web/`: `login.html` and `login.js` are the sign-in page, `people.js` the People page.
- `calc.js`: projections, dates and sales stats. `metrics.js`: scorecard and funnel definitions, scoring, payment link prices. Neither touches the page.
- `app.js`: shell, storage, charts, Home, Sales boards, Projections, Playbooks.
- `client.js`: the client pages. `funnel.js`: Scorecards and Funnel metrics. `huddles.js`: Daily Huddles, with its feedback rules in `reflect.js`.

## How numbers are counted

- A call is one record. It has no outcome until it is logged, and logging it feeds every page.
- Calls count on the day they happen, bookings on the day they were booked, cash on the day it was paid.
- Show rates use logged calls only, and leave out cancelled and rescheduled ones.
- Cash collected does not subtract refunds, except in Client Tracker.
- Once a client has a payment service connected, its payments are that client's cash, units and revenue. Cash typed by hand is kept but not counted.
- A unit is a person's first payment to that client. Anything they pay later is extra cash. AOV is cash per new sale: the first payments in the period, divided by how many there are. Later payments never change it.
- People are matched to calls by email, then phone. Anyone left over is listed on Integrations to match by hand.
- Close rates count calls logged as Closed, not payments.

## What each service fills in

The king admin connects them per client on Integrations. Claude is connected once for every client.

- Calendly, GoHighLevel or Close: booked calls on Today. Only one calendar is used per client, in that order, so no call is added twice. Calls hosted by a setter are left out. For Calendly, Edit lists the account’s events to tick. Calls from unticked events are taken off unless someone has worked on them.
- GoHighLevel or Close: leads, whether each was called, and the setter scorecard. A conversation is an answered call of two minutes or more. A new-lead dial is to someone who came in that day. GoHighLevel calls count as answered from 30 seconds, because it marks voicemail as completed.
- Today turns a booked call red, with Unconfirmed ticked, until its handoff has been sent (to Discord or Slack, or copied) or someone ticks a Handoff box or unticks Unconfirmed. The portal can post to Discord but not read it, so a handoff typed straight into Discord needs the tick.
- Today lists leads from the last 24 hours that nobody has called, from qualified countries only (by phone code; Edit countries changes them per client). A dial in the CRM clears one by itself, or press Mark as called. Open in CRM goes to the person's page there.
- The setter leaderboard is a podium for the calendar month (New York time), ranked by cash collected from each setter's calls, then units closed, then calls booked. The first-place reward is `PRIZE` in `funnel.js`.
- The Offers table on the home page has a To-do column for the king admin. Click a client’s cell to add to-dos for that client. Ticking one off removes it. Members don’t see it.
- Team roles are Closer, Setter or Admin. An admin can log in and see the client but isn’t counted anywhere: no stats, commission, leaderboards, huddles or end-of-day.
- Scorecards shows the leaderboards, the team's totals and one card per setter, for today, the past 3, 7, 30 or 90 days, or chosen dates. Show rate is shown calls ÷ calls with an outcome, close rate is units closed ÷ shown calls. Each setter's card shows their KPIs (daily goals for dials, connections, booked calls and commission, times the days picked) with a bar towards each; Edit KPIs sets them per person, and Daily Huddles uses the same ones. Calls with no setter count for the team only. With no CRM connected, dials are typed in with Add dials.
- Daily Huddles fills in each rep's day, KPIs, feedback and tomorrow's calls from the portal's own numbers. KPIs come from Edit KPIs, and a commitment made in a huddle replaces them for the next one. Typed text replaces the automatic text; emptying the box brings it back.
- Fathom with Claude: finds the recording of a booked call and logs the outcome, offer, deal value and plan. With no calendar connected, the recording itself becomes the call. Calls Claude can't judge are left for a person.
- No-shows: with a calendar connected, a booked call with no Fathom recording three hours after it started is marked No-Show, and so is one whose recording has fewer than 40 words. It is left blank if none of that closer's recordings reach the portal, if the calendar hasn't been read since the call began, or if an unmatched recording of theirs is within 90 minutes. A late recording, a cancellation or a new time undoes it, and a person's change is kept.
- GoHighLevel, Close or Fathom with Claude: the setter's call is turned into the handoff and posted once to Slack or Discord.
- A booked call belongs to the setter who booked it, else the one who last spoke to that person (a minute or more) or dialled them in GoHighLevel in the two weeks before. Anyone can pick the setter on Today, and that choice is never overwritten.
- With one closer, Scorecards shows their commission for the calendar month, on all the cash collected. With two or more, it ranks them by cash collected.
- Discord or Slack channels, one webhook each, with the same posts in both: #automated-handoff, #sales-ops (bookings, who each call belongs to, cancellations, no-shows and results), #leaderboard-updates (7 PM ET, new leaders, the month's winner), #tomorrow-calendar (9 AM to 11 PM ET: one or two lines at a time: changes to tomorrow as they happen, and every half hour one reminder to the team or to the next setter with something left to do), #wins (closes, and setters who hit every KPI) and #eod-sales-overview (7 PM ET). Setters' KPIs in Discord are always today's. The daily posts wait until every service has just been read. A channel starts quiet: what is already in the portal when it is connected is not posted. Discord or Slack IDs on the Team page let posts tag people. `bulletin.js` writes the messages.
- Team KPIs are set on Scorecards, under Overall team. The confirmed-calls one is what #tomorrow-calendar counts towards.
- The Dashboard shows this month’s cash against a target the king admin sets: run rate, on track or not, and what is needed a day. The target stays until it is changed.
- Funnel metrics colours each card against its weekly KPI: green is on KPI, orange is close, red is the priority. The king admin sets them with Set KPIs, one tab at a time. In a week that isn’t over, totals are held to the days finished so far.
- Custom page or form: for a landing page or form on the client’s own site. Connecting makes a site code and a one-line script (web/track.js). The page sends page views, form starts, each question reached and submits to /api/collect, and on submit the options picked (radio buttons, tick boxes, drop-downs) for Lead DNA. Nothing typed is sent. Counts come into Funnel metrics every 10 minutes, with drop-off by question under Application.
- Lead DNA (sidebar): who the marketing brings in. Form answers (Typeform, and a custom form's picked options; questions asking for names, emails, phones or handles are never kept) next to what Claude heard on each sales call: who the prospect is, problems, wants, objections and a 1–10 fit score. Claude also writes a summary of both once a day (or on Read again). Recordings read before this are read once more, only for the prospect.
- Meta Ads, Typeform, VTurb: funnel metrics. Each client has one funnel, so every campaign and form counts towards it. Google spend and email rates are typed: click the card on Funnel metrics.
- People are matched to the Team page by email, then name.
- Someone who books again under the same email (or the same phone, when one booking has no email) has rescheduled, unless their first call took place: then it is a 2nd call. A no-show who books again the same day counts as rescheduled; on a later day the no-show stands.
- In Client Tracker, cash, due and rev can be changed by hand. Cash added by hand only fills what is still owed, so the same payment arriving later isn't counted twice.
- What someone typed always wins: an update only changes a field that is empty or still holds the last value that service sent. Deleted calls stay deleted.
- Disconnecting a payment service removes its payments. Disconnecting anything else keeps what it brought in.

## Who can do what

- King admin: everything.
- Member: sees only the clients picked for them. Can change calls, leads, daily numbers and huddles, not setup, the team or payment links. The server enforces this.

## Hosting

Settings in the Vercel project (Settings, Environment Variables). Redeploy after changing any.

- `STORAGE_POSTGRES_URL`: added by Vercel when the Supabase database is connected under Storage with the name STORAGE. It is used first. Without it the portal uses `DATABASE_URL` or `POSTGRES_URL` (a Neon database, for example). Any Postgres works.
- `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD`: the king admin. They create the account on an empty database. Changing them later and redeploying sets the king admin’s sign-in to the new values, once (this needs `CONNECTIONS_KEY`).
- `RESEND_API_KEY` and `MAIL_FROM` (for example `paidcoaching.com <portal@paidcoaching.com>`): invite emails through Resend. The domain has to be verified there. Without them, the People page shows the link to send yourself.
- `CONNECTIONS_KEY`: at least 32 random characters. Encrypts each client's API keys. The portal suggests a value the first time you press Connect. If it changes, every key has to be connected again.
- `PORTAL_URL`: `https://org.paidcoaching.com`, so emailed links always use that address.

## Limits

- Vercel limits one load or save to 4.5 MB, which is several thousand calls.
- If two people edit the same record at the same moment, the last save wins.
- Logins typed into Client assets are stored unencrypted in the database, and everyone invited to that client can see them.
- Projection numbers and the light or dark choice stay in each browser.
- A calendar's first update brings in booked calls from the last 60 days, so payments already in the processor find their call and setter.
- Services are read, and Discord posts sent, while someone has the portal open, every ten minutes. With it closed, Vercel opens `/api/tick` at about 5 PM and 7 PM Eastern (on the Hobby plan, up to an hour late). To keep everything running all day, have a free service such as cron-job.org open `https://org.paidcoaching.com/api/tick` every ten minutes.
- The first connection goes back two weeks (Fathom four days, payments to the start).
- Transcripts are sent to Claude to be read and are not stored in the portal. Claude's one or two sentence summary is.
- Only US dollar payments are counted. Others are listed on Integrations. Lost disputes are not subtracted.
- Trakyo isn't connected: no public API was found for it.
