# MXray

Check if an email address can receive mail before you send to it. MXray is free, runs on your own server, and never sends an email.

Give it one address or a CSV. Each address gets a status, a reason and a score.

| Status | Meaning | Score | Send? |
| --- | --- | --- | --- |
| Valid | The mail server accepts this mailbox and rejects a made-up one | 90–100 | Yes |
| Catch-all | The domain accepts every address, so the mailbox can't be confirmed | 50–70 | Only if you know the pattern |
| Risky | A shared inbox (hr@, careers@), a throwaway domain or a full mailbox | 30–60 | Case by case |
| Unknown | The server gave no clear answer | 20–40 | Check again or skip |
| Invalid | Bad format, dead domain, no mail server, or the mailbox was rejected | 0 | No |

## How it works

Checks run cheapest first, and an address stops at the first one that settles it.

1. **Format:** the address is written correctly, with no common typos such as `gmial.com`.
2. **Domain:** the domain exists and has a mail server (MX record).
3. **Lists:** shared inboxes and throwaway domains are flagged.
4. **Catch-all:** the mail server is asked about a made-up address on the domain.
5. **Mailbox:** the mail server is asked about the real address, then the connection ends.

Steps 4 and 5 use the SMTP commands `EHLO`, `MAIL FROM`, `RCPT TO` and `QUIT`. The code has no `DATA` command, so it can't send a message.

The web app (Next.js) puts addresses in a queue in PostgreSQL. A separate Node.js worker takes them from there and does the checks.

## Run it on your computer

You need Node.js 22.18 or newer, and Docker for the database.

```sh
npm install
cp .env.example .env
docker compose up -d db
npm run db:migrate
```

Then start the web app and the worker in two terminals:

```sh
npm run dev
```

```sh
npm run worker
```

Open http://localhost:3000.

Most home connections block port 25, which steps 4 and 5 need. To test a machine:

```sh
npm run check:port25
```

### If port 25 is blocked

MXray still does steps 1 to 3. For the mailbox itself, it can use [QuickEmailVerification](https://quickemailverification.com), which gives 100 free checks a day (as of December 2026):

1. Create an account there and copy your API key.
2. Set `QEV_API_KEY` in `.env` and restart the worker.

Only addresses that pass steps 1 to 3 are sent to the service. Shared inboxes, saved results and domains known to be catch-all don't use a credit. When the day's credits run out, a list waits and carries on by itself once they renew, as long as the worker is running. If port 25 is open, the service isn't used.

## Run it on a server

1. Rent a small server from a host that allows outbound port 25, or opens it on request. Run `npm run check:port25` there before setting up anything else.
2. Point a hostname you own at the server, and set the server's reverse DNS (PTR) to the same name. Use a domain and IP that you don't send email from, so probing can't hurt your sending reputation.
3. Copy `.env.example` to `.env`. Set `API_KEY` and `HELO_NAME`, and add a `POSTGRES_PASSWORD` made of letters and numbers.
4. Start everything:

   ```sh
   docker compose --profile app up -d --build
   ```

The web app listens on `127.0.0.1:3000` only. Put a reverse proxy with HTTPS in front of it, such as Caddy or nginx. With nginx, add `proxy_set_header Host $host;` or sign-in will be refused.

You can also host the web app somewhere else. The two parts only share a database, and only the worker needs port 25.

## CSV files

Upload up to 1,000 rows. MXray finds the email column by its name or its contents. A `name` column, or `first name` and `last name`, helps it learn address patterns.

The download has your original columns in the same order, plus `status`, `reason`, `score` and `checked_at`.

## API

Send the key as `Authorization: Bearer <API_KEY>`.

| Request | Result |
| --- | --- |
| `POST /api/verify` with `{ "email": "…", "name": "…" }` | The result. `name` is optional. |
| `POST /api/jobs` with a CSV in the form field `file` | `{ jobId, total }` |
| `GET /api/jobs/:id` | Progress, and counts by status |
| `GET /api/jobs/:id/rows` | Every row with its result |
| `GET /api/jobs/:id/export` | The result CSV |
| `POST /api/confirm` with `{ "email": "…", "name": "…" }` | Marks an address as working, for example after a reply |

```sh
curl -X POST http://localhost:3000/api/verify \
  -H "Authorization: Bearer $API_KEY" -H "Content-Type: application/json" \
  -d '{"email":"someone@company.com"}'
```

If a mail server is busy, `/api/verify` answers after about 14 seconds with status 202 and a `jobId`. Get the result from `/api/jobs/:id/rows`.

## Limits and rules

- **Speed:** by default, one probe per domain every 5 seconds and 6 per minute per mail server. All Google-hosted domains count as one mail server, and so do all Microsoft-hosted ones. 300 addresses on Google take about 50 minutes.
- **Reuse:** domain results are kept for 7 days and clear mailbox results for 30. Unknown results are always checked again.
- **Retries:** a "try again later" reply is retried once, 10 minutes later.
- **Patterns:** when an address is confirmed at a domain, others there with the same pattern score 10 points more.
- **Google and Microsoft:** they don't always say whether a mailbox exists. An address they accept is `unknown` unless you set `TRUST_BIG_PROVIDERS=true`. An address they reject is still `invalid`.
- **Accuracy:** a single server can't match paid services. Expect MXray to catch clearly bad addresses, not to be right about every mailbox.

Every setting is explained in [.env.example](.env.example).

## Tests

```sh
docker compose up -d db
npm test
```

The tests use a fake mail server and a temporary database. They don't contact anyone.
