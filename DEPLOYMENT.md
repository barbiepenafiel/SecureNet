# SmartCampus SecureNet — Deployment

How SecureNet runs with **no terminal and no `npm run dev`**.

```
                 Internet                                │            Campus network (private)
                                                         │
  Browser ──HTTPS──► Vercel (dashboard, API routes)      │
                        │  reads / writes                │
                        ▼                                │
                    Supabase  ◄──── outbound HTTPS ──────┼──── SecureNet agent (pm2, starts at login)
            (database, login, realtime)                  │        on the monitoring laptop
                        │                                │            │  ICMP · ARP · SNMP
                        └── realtime push ──► Browser    │            ▼
                                                         │     MikroTik hEX, switches, servers, clients
```

- **Vercel** hosts the dashboard at https://netwatch-nms.vercel.app. It can never reach `192.168.x.x`, so it
  never pings or polls anything — it only shows what is in Supabase.
- **The agent** (`poller/agent.js`) is the only part that touches the campus network. It runs on the
  monitoring laptop and only makes *outbound* HTTPS connections to Supabase — no ports are opened into the
  campus and no VPN is needed.
- **Supabase** sits between them: the agent writes, the dashboard reads and receives live updates.
- When the dashboard needs something from the LAN (Add Device detection, Config Backup), it leaves a
  request in the `agent_jobs` table; the agent runs it within ~2 seconds and writes the answer back.

Vercel Cron and Supabase Edge Functions cannot replace the agent: they run in the cloud and have no route
to private campus addresses (and ARP only works from inside the same network).

---

## Setup

### 1. Database (Supabase → SQL Editor)

Each file is safe to run more than once.

| File | Purpose |
|---|---|
| `supabase/migration_agent_jobs.sql` | **Required.** Request queue for Add Device / Config Backup on the hosted dashboard. |
| `supabase/migration_snmp_status.sql` | Shows why a device isn't answering SNMP: unreachable, disabled, authentication failed or timeout. |
| `supabase/migration_agent_watchdog.sql` | Optional. Raises a critical alert if the agent stops reporting for 3 minutes. |
| `supabase/migration_objectives.sql` | **Required for:** alert thresholds (CPU, memory, flapping, grace period), topology links, email recipients and delivery tracking, fast availability reports. |
| `supabase/migration_accounts.sql` | **Required.** Only Network Admins can create accounts; account states (email verified, password set), user notifications, activity log links, row-level security on alerts and the activity log. Run after `roles.sql`, `migration_notifications.sql` and `migration_objectives.sql`. |
| `supabase/migration_lockdown.sql` | **Required.** Row-level security on the remaining tables (config backups, status events, reports, scans, traffic, maintenance …). Run after `migration_accounts.sql`. |
| `supabase/migration_events.sql` | **Required.** One event catalog for the activity log and the notifications, retry-safe event writing, append-only activity log. Run after `migration_lockdown.sql`. |
| `supabase/migration_performance.sql` | Recommended. Indexes for the agent's alert lookups. |
| `supabase/migration_signins.sql` | Sign-ins and sign-outs in the Audit Log (Sign-ins tab). Run after `migration_events.sql`. |
| `supabase/migration_mark_unread.sql` | **Mark as unread** for notifications (bell and Notifications page). Run after `migration_events.sql`; run it again whenever `migration_accounts.sql` or `migration_events.sql` is run again. |

### 1b. Account emails (Supabase → Authentication)

Invitations (which verify the email) and password resets are sent by Supabase Auth, not by the agent.

| Setting | Value |
|---|---|
| Emails → SMTP Settings | Turn on custom SMTP. (Supabase's built-in sender only delivers to members of the Supabase project, a few per hour.) For Gmail: host `smtp.gmail.com`, port `587`, an App Password, sender name `SecureNet`. |
| URL Configuration → Site URL | `https://securenet-khaki.vercel.app` (no slash at the end; the email links use it) |
| URL Configuration → Redirect URLs | `https://securenet-khaki.vercel.app/**` and, for development, `http://localhost:3001/**` |
| Sign In / Providers | **Allow new users to sign up** off (the database refuses them anyway). Email: **Confirm email** on. Minimum password length `8`, letters and digits. **Secure password change** on. |
| Emails → Templates | Paste the two files in `supabase/email-templates/`. With Supabase's default templates the pages still work, but a link must be opened in the browser that requested it, and mail scanners can use it up. |

The links go to the Site URL. To try one on `localhost`, change the start of its address to
`http://localhost:3001` before opening it.

Who gets in: only people a Network Admin adds in Settings → Roles & Access. They verify their email with the
invitation link and choose a password; until then the database refuses them the network data. Accounts cannot
be added in the Supabase dashboard either: the database rejects anyone who was not invited here.

**Also check in the dashboard** (cannot be set from code): Authentication → Emails → *Email link expiration* (1 hour or less);
Database → Publications → `supabase_realtime` contains `alerts`, `notifications`, `audit_log`, `notification_reads`
and `notification_cursor` (the migrations add them).

Optional: `NEXT_PUBLIC_SITE_URL` on Vercel fixes the address used in invitations (otherwise it is the address
the admin is using).

### 2. Dashboard (Vercel)

The project `netwatch-nms` has these Production variables:
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`.

To publish new code, run in the project folder:

```powershell
vercel --prod
```

### 3. Agent (monitoring laptop, Windows)

The agent runs under pm2 as `securenet` and starts by itself at login: a script in the Windows Startup
folder (`start-securenet.bat`) runs `pm2 resurrect`, which restores the saved pm2 list.

It reads the Supabase URL and service-role key from `.env` in the project folder. To set it up again from
scratch:

```powershell
pm2 start C:\Projects\NMS\poller\agent.js --name securenet --cwd C:\Projects\NMS\poller
pm2 save
```

---

## Day-to-day

| | |
|---|---|
| Is the agent running? | `pm2 list` |
| Live log | `pm2 logs securenet` |
| Restart (after changing agent code or `.env`) | `pm2 restart securenet` |
| Stop | `pm2 stop securenet` |

In the dashboard, the indicator at the top right turns red and reads **"Agent offline — data not
updating"** when the agent has not reported for a minute. With the watchdog installed you also get a
critical alert.

Optional settings in `poller/.env` (or the project `.env`):

| Setting | Default | Meaning |
|---|---|---|
| `SCAN_INTERVAL_MS` | `15000` | Device check / network sweep interval |
| `POLL_INTERVAL_MS` | `60000` | Generic SNMP poll interval |
| `MIKROTIK_POLL_MS` | `15000` | MikroTik SNMP poll interval |
| `JOB_POLL_MS` | `2000` | How often dashboard requests are picked up |
| `AGENT_PRIORITY` | `0` | If the agent is ever started on a second computer, the higher priority one monitors and the other stands by |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | — / `587` | Email for alerts, incident reports and the daily report (sent by the agent). For Gmail use an App Password. |
| `SMTP_FROM` | `SMTP_USER` | Sender address |
| `SMTP_TO` | — | Fallback recipients (comma-separated) when none are set in Settings → Email Notifications |
| `REPORT_HOUR` | `7` | Hour of the day (local) from which the daily report is made and emailed |
| `OFFLINE_EMAIL_DELAY_MIN` | `45` | Minutes a device must stay offline / not responding before it is emailed (`0` = at once). The dashboard alert still appears immediately. |

---

## Security

- **No inbound access to campus.** The agent only makes outbound HTTPS connections to Supabase.
- **The service_role key** gives full database access. It lives only in the local `.env` file and in
  Vercel's encrypted environment variables. It is never sent to browsers and must never be committed to Git.
- **Requests to the agent** (`agent_jobs`) can only be created by the server-side API after checking the
  signed-in user's permission (`devices.manage` / `config.manage`); dashboard users have no direct access
  to that table. The agent validates every request again before running it, and finished requests are
  deleted after an hour.
- **SNMP is read-only** (v2c). Keep each device's community restricted to the monitoring laptop's IP address.

---

## What runs where

| Function | Where it runs |
|---|---|
| Network sweep, discovery, online/offline status, alerts (ICMP + ARP) | Agent |
| Topology links (routers' ARP / bridge tables over SNMP, gateway segment) | Agent |
| CPU / memory / flapping alerts, grace period | Agent |
| Alert emails, incident reports, daily report snapshot + email | Agent |
| MikroTik SNMP (system, CPU, memory, interfaces, traffic) | Agent |
| SNMP for other devices (uptime, CPU, memory, model, firmware, traffic) | Agent |
| Add Device live detection, Config Backup snapshots | Agent, on request from the dashboard |
| Dashboard pages, login, roles, reports, AI insights | Vercel |
| Data, realtime updates, agent watchdog | Supabase |

Running the dashboard locally (`npm run dev`) still works for development. When the agent is reporting,
the local server leaves all monitoring to it; with no agent running, the local server falls back to doing
the checks itself.

---

## Limits to know about

- **Monitoring runs only while the laptop is on, signed in and on the campus network.** When it is off or
  asleep, device statuses stop updating; the dashboard stays reachable, shows the last data and says the
  agent is offline.
- **On another network** (home, hotspot) the agent scans that network instead: it would add that network's
  devices and could mark manually added campus devices offline.
- **Email notifications and the daily report** are sent by the agent, so they need the laptop on (no
  dashboard tab needed). Email needs the `SMTP_*` settings in the agent's `.env`.
- **Uptime history** (latency_samples) is kept for 7 days, so 30-day availability covers the last 7 days.
- **Devices on other subnets** (for example behind the hEX) are only reachable if the laptop has a route to
  them, and ARP/MAC detection only works on the laptop's own subnet.

---

## Tests

`npm test` runs the migrations on an in-memory Postgres (nothing touches Supabase) and checks access rules,
account states, event recording, live-notification merging and email-link handling. Needs Node 22.18 or newer.
