# SmartCampus SecureNet

**A Web-Based Device Mapping and Monitoring Dashboard for Network and Security Devices**

SecureNet gives a campus IT team one place to see which network devices are working, where they are, how they connect, and what has gone wrong. A monitoring agent on a computer inside the campus network checks every device about every 15 seconds (ping, ARP and SNMP) and writes the results to Supabase. The web dashboard, hosted on Vercel, shows that data live, raises alerts and notifications, and keeps an audit trail of what people do.

- **Live site:** https://securenet-khaki.vercel.app
- **User manual:** [USER_MANUAL.md](USER_MANUAL.md) (full illustrated edition in `docs/`)
- **Deployment guide:** [DEPLOYMENT.md](DEPLOYMENT.md)

---

## Contents

- [How it works](#how-it-works)
- [Features and modules](#features-and-modules)
- [Technologies and frameworks](#technologies-and-frameworks)
- [System requirements](#system-requirements)
- [Installation and configuration](#installation-and-configuration)
- [Database setup](#database-setup)
- [Environment variables](#environment-variables)
- [Supabase Auth email templates](#supabase-auth-email-templates)
- [Running locally](#running-locally)
- [Running the monitoring agent](#running-the-monitoring-agent)
- [Tests](#tests)
- [Project structure](#project-structure)
- [Development team](#development-team)

---

## How it works

```
  Browser ──HTTPS──► Vercel (Next.js dashboard + API routes)
                         │ reads / writes
                         ▼
                     Supabase  ◄──── outbound HTTPS ──── Monitoring agent (Node.js, pm2)
          (Postgres, Auth, Realtime, Storage)              on a PC in the campus LAN
                         │                                     │ ICMP · ARP · SNMP
                         └── realtime push ──► Browser         ▼
                                                     routers, switches, servers, clients
```

- The **dashboard** never contacts campus devices. It only shows what is in Supabase.
- The **agent** (`poller/agent.js`) is the only part that touches the campus network. It makes outbound connections to Supabase only: no ports are opened into the campus.
- When the dashboard needs something from the LAN (Add Device detection, Config Backup), it leaves a request in the `agent_jobs` table and the agent answers within about 2 seconds.

---

## Features and modules

### Monitoring

| Module | What it does |
|---|---|
| **Dashboard** (`/`) | Network Health cards (devices and clients, online, offline, critical alerts today, discovered hosts), Network Latency for the last 24 hours, Recent Alerts, Device Health, Total Devices by source, Network Discovery (latest scan) and a Device Status table. Updates live. |
| **Network Discovery** | The agent sweeps the networks its computer is connected to with ICMP and ARP, adds new devices automatically (Source: Auto-discovered) and raises a *New Device Discovered* notification. Scan results appear on the Dashboard, on the Devices page (addresses that are *Not registered*) and in Topology → Network Tree. |
| **Devices** (`/devices`) | Device inventory with search, filters (type, location, status, source, *Needs Attention*), period (Today, 7 days, 30 days, All time), paging and **⚡ Check Now**. |
| **Add Device / Detect** | **+ Add Device** in the top bar: enter an IP (and SNMP community/port), **Detect Device** asks the agent to check it by ICMP, ARP (MAC and vendor) and SNMP, then add it, update the existing record, or add it anyway. |
| **Device details, Edit, Delete** | **Details** shows type, IP, MAC, vendor, hostname, network, location, status, first/last seen, source, uptime, CPU and memory. Network Admins can **Edit Device** (name, type, IP, location, status) and delete devices in Settings → Manage → Devices. |
| **Topology** (`/topology`) | Connection Tree (links learned by the agent from routers' ARP/bridge tables, or set by hand), Network Tree by subnet, and Buildings View (Healthy / Degraded / Down). |
| **Floor Plan** (`/floorplan`) and **Floor Plan Designer** | A live map per building and floor with device markers, room lists and status counts. Network Admins draw floors in the Designer (rooms, walls, doors, network symbols, background image tracing, undo/redo, autosave, export to PNG/SVG/PDF) and place devices on them, or upload floor plan images with named rooms. |
| **Traffic / SNMP** (`/traffic`) | SNMP v2c (read-only) polling: MikroTik router card (model, RouterOS, CPU, memory, storage, health, interfaces), inbound/outbound totals, top devices by bandwidth, live interface bandwidth. SNMP status explains why a device does not answer (unreachable, disabled, authentication failed, timeout). |
| **SLA / Uptime** (`/sla`) | Uptime %, downtime and incidents per device over 30 days, compared with a target per device type (for example 99.9% for routers and servers). |

### Alerts and notifications

| Module | What it does |
|---|---|
| **Alerts** (`/alerts`) | Tabs for All, Open, Critical, Warning, Back Online and Resolved; period filter; paging. **Resolve** with a suggested fix and resolution notes; **Reopen**. Alerts for offline/unreachable devices, high latency, flapping, CPU/memory thresholds, SNMP not responding and agent offline. Many close themselves when the device recovers. Escalation Policy card. |
| **Notifications: bell** | Real-time bell in the top bar (Supabase Realtime, with a 30-second fallback poll) with an unread badge, **All** / **Unread** tabs, **mark as read**, **mark as unread**, **clear** and **Mark all as read**. Shows network alerts to everyone and account notifications (role or password changed, new user finished setup) only to their owner. Read state is saved per user. |
| **Notifications page** (`/notifications`) | Full history with All, Unread, Critical, Warning and Information tabs, **Show cleared**, mark as read / unread, clear, Mark all as read and paging. |
| **Desktop notifications** | If the browser allows it, new alerts also appear as desktop notifications while SecureNet is open. |
| **Email alerts and daily report** | Sent by the agent over SMTP (`poller/notify.js`): critical alerts (offline devices after a configurable delay, 45 minutes by default), CPU/memory alerts, incident reports with downtime when a device recovers, and a daily report each morning. Recipients, severities and daily-report opt-in are set in Settings → Notifications, with a **Send Test Email** button. |
| **Maintenance windows** | Network Admins record planned work (devices, start, end, recurrence, note) in Settings → Maintenance or with **🔧 Maintenance** in the top bar. To pause monitoring of a device, set it to *Maintenance* in Settings → Manage → Devices. |

### Operations and reports

| Module | What it does |
|---|---|
| **Config Backup** (`/config`, Network Admin) | Backs up one device or all devices through the agent (an SNMP snapshot of what the device reports), with download and a **Diff** preview of what changed between backups. |
| **Reports** (`/reports`) | Network analytics for 24 hours, 7 days, 30 days or a custom range, filtered by location, type and status: latency trend, alert breakdown, peak failure hours, top problem devices, location health, uptime vs downtime, SNMP traffic and device summary, critical incidents, device performance table. **Export CSV**, **Generate Now** and daily saved snapshots. |
| **AI Network Insights** | The round button in the bottom-right corner opens a generated summary: Network Health Overview, Critical Issues, At-Risk Devices and Recommendations. It is a **rule-based summary** built by `/api/insights` from current device status, open alerts and 30-day availability; it does not call an external AI service. |

### Administration and security

| Module | What it does |
|---|---|
| **Settings** (`/settings`, Network Admin) | Tabs: **Notifications** (email recipients, test email, alert thresholds for CPU, memory, latency, flapping and grace period), **Roles & Access**, **Manage** (buildings, devices, floor plans) and **Maintenance**. |
| **Roles & Access** | Two roles: **Network Admin** (everything) and **IT Staff** (monitor, view reports, resolve alerts, receive notifications). Menu items and pages a role cannot use are hidden and blocked by the middleware and by row-level security in the database. |
| **Account creation by invitation** | No public sign-up. A Network Admin adds a user (name, email, role, building access); Supabase Auth emails an invitation. The person verifies their email and **must choose a password** before any page or data is available (forced password setup). Admins see each account's state: *Email not verified*, *Password not set*, *Active*; they can resend the invitation, change role, or remove the account. |
| **Sign in, Forgot / Reset password** | `/login`, `/forgot-password` and the email-link pages (`/auth/confirm/...`, `/set-password`). A reset signs the user out on every device. |
| **Audit Log** (`/auditlog`, Network Admin) | Append-only activity history (entries cannot be edited or deleted): network events, alert actions, accounts and security, devices, settings, and a **Sign-ins** tab (sign-in/sign-out time, address and browser recorded by the database). Search, category tabs and period filters (24 hours, 7 days, 30 days, all time). |

### Monitoring agent

`poller/agent.js` runs on a Windows PC in the campus LAN under **pm2** (process name `securenet`), restarted at login with `pm2 resurrect`. It sweeps the network (ICMP + ARP), updates device status, records latency, polls SNMP (MikroTik and generic devices), learns topology links, raises and closes alerts, runs dashboard requests (`agent_jobs`), sends email, and builds the daily report. If two agents are started, the one with the higher `AGENT_PRIORITY` monitors and the other stands by.

---

## Technologies and frameworks

| Area | Technology |
|---|---|
| Web app | Next.js 15 (App Router), React 18, TypeScript 5 |
| Charts | Chart.js 4 |
| Backend | Next.js API routes (Node.js runtime), Next.js middleware for access control |
| Database, auth, live updates | Supabase: PostgreSQL with row-level security and SQL functions, Supabase Auth (email invitations, password reset), Realtime, Storage (floor plan images); `@supabase/supabase-js`, `@supabase/ssr` |
| Monitoring agent | Node.js, `net-snmp` (SNMP v2c), system `ping` / `arp`, `nodemailer` (SMTP email), `dotenv`; run by pm2 |
| Hosting | Vercel (dashboard), Supabase (data), campus PC (agent) |
| Tests | `node:test`, PGlite (in-memory PostgreSQL running the real migrations) |

---

## System requirements

**Users (browser):** a current version of Chrome, Edge, Firefox or Safari, desktop or mobile, with internet access to the site. Desktop notifications are optional.

**Monitoring agent PC:**

- Windows 10 or 11 (the agent uses Windows `ping` and `arp`; pm2 start-up at login is set up for Windows).
- Node.js **22.18 or newer** (developed and tested on Node.js 24), npm, and **pm2** (`npm install -g pm2`).
- Connected to the **same LAN** as the devices to monitor (ARP/MAC detection works only on its own subnet; other subnets need a route), and outbound HTTPS to Supabase.
- Must stay on, signed in and on the campus network: monitoring stops while it is off or asleep.
- SNMP v2c read-only enabled on devices you want CPU, memory and traffic for, restricted to this PC's IP.

**Services:** a Supabase project, a Vercel account (for hosting), and an SMTP account (for example Gmail with an App Password) for alert emails and Supabase Auth emails.

**Development:** Node.js 22.18+ and npm. Git.

---

## Installation and configuration

1. **Get the code**

   ```powershell
   git clone https://github.com/barbiepenafiel/SecureNet.git
   cd SecureNet
   npm install
   cd poller
   npm install
   cd ..
   ```

2. **Create a Supabase project** and run the SQL files listed in [Database setup](#database-setup) in the Supabase SQL Editor.

3. **Configure Supabase Auth** (Authentication settings), as described in [DEPLOYMENT.md](DEPLOYMENT.md#1b-account-emails-supabase--authentication):
   - custom SMTP on;
   - Site URL `https://securenet-khaki.vercel.app` (or your own address); Redirect URLs `https://securenet-khaki.vercel.app/**` and `http://localhost:3001/**`;
   - *Allow new users to sign up* off, *Confirm email* on, minimum password length 8;
   - paste the [email templates](#supabase-auth-email-templates).

4. **Create `.env`** at the project root from the example and fill in your own values (never commit it):

   ```powershell
   Copy-Item .env.example .env
   ```

   The agent reads `poller/.env` first and then the project `.env`, so the agent can use the same file. See [Environment variables](#environment-variables).

5. **Deploy the dashboard** to Vercel with the same `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SERVICE_ROLE_KEY` (and optionally `NEXT_PUBLIC_SITE_URL`) as Production environment variables, then `vercel --prod`.

6. **Start the agent** on the campus PC ([Running the monitoring agent](#running-the-monitoring-agent)).

7. **First account:** the very first account on an empty system becomes a Network Admin. After that, only Network Admins can add people (Settings → Roles & Access).

---

## Database setup

Run these files from `supabase/` in the **Supabase SQL Editor**, in this order. Each one is safe to run more than once.

| Step | Files | Purpose |
|---|---|---|
| 1. Base tables | `schema.sql`, `schema_traffic.sql`, `scan_results.sql`, `migration_new_tables.sql` (status events and report snapshots; the same as `status_events.sql` + `report_snapshots.sql`), `alert_enhancements.sql`, `migration_alerts_resolution.sql`, `migration_devices_model_fw.sql` | Devices, alerts, clients, SLA, lifecycle, config backups, audit log, maintenance windows, traffic, scans, status events, report snapshots, alert resolution fields |
| 2. Monitoring | `migration_alert_details.sql`, `migration_alerts_realtime.sql`, `migration_auto_discovery.sql`, `migration_latency_history.sql`, `migration_mikrotik_snmp.sql`, `migration_agent_jobs.sql`, `migration_snmp_status.sql`, `migration_snmp_connection.sql`, `migration_snmp_monitoring.sql`, `migration_uptime_reports.sql`, `migration_pagination.sql` | Alert details and realtime, auto-discovery and agent status, latency history, MikroTik SNMP, dashboard → agent request queue, SNMP status and settings, uptime reports, paging |
| 3. Optional watchdog | `migration_agent_watchdog.sql` | Critical alert if the agent stops reporting for 3 minutes |
| 4. Buildings and floors | `migration_floor_rooms.sql`, `migration_floor_plans.sql`, `migration_buildings.sql`, `migration_floor_designs.sql` | Rooms, uploaded floor plans, buildings list, floor plan designer |
| 5. Roles and objectives | `roles.sql`, `migration_objectives.sql`, `migration_notifications.sql` | Profiles and roles, alert thresholds, topology links, email recipients, availability analytics, notification read state |
| 6. Accounts and security | `migration_accounts.sql`, `migration_lockdown.sql`, `migration_events.sql`, `migration_invite_fix.sql`, `migration_signins.sql` | Invitation-only accounts and forced password setup, user notifications, row-level security on every table, event catalog and append-only audit log, sign-in records |
| 7. Mark as unread | `migration_mark_unread.sql` | *Mark as unread* for notifications. Run after `migration_events.sql`. |
| 8. Performance | `migration_performance.sql` | Indexes for the agent's alert lookups (recommended) |

Notes:

- If you ever run `migration_accounts.sql` again, run `migration_events.sql`, `migration_signins.sql` and `migration_mark_unread.sql` again after it, in that order; if you run `migration_events.sql` again, run `migration_mark_unread.sql` again after it. (Later files replace some of the earlier files' functions.)
- `fix_rls_and_scan.sql` only creates `scan_results` and `traffic_samples` if they are missing (already covered by step 1).
- `poller/migrate.js` is an old helper from the prototype; use the SQL Editor instead.
- Check in Supabase → Database → Publications that `supabase_realtime` contains `alerts`, `notifications`, `audit_log`, `notification_reads` and `notification_cursor` (the migrations add them).

---

## Environment variables

Copy [`.env.example`](.env.example) to `.env` (project root) and, if the agent should have its own settings, [`poller/.env.example`](poller/.env.example) to `poller/.env` and uncomment only the settings you need (an empty value there would hide the project `.env` value). `.env` files are ignored by Git. Never commit real keys or passwords.

### Dashboard (Next.js, local `.env` and Vercel)

| Variable | Required | Purpose | Used in |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL | `lib/supabase.ts`, `lib/auth-server.ts`, `middleware.ts`, API routes, agent |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Supabase publishable (anon) key, used by the browser; row-level security applies | `lib/supabase.ts`, `lib/auth-server.ts`, `middleware.ts`, API routes |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Full database access for server-side API routes and the agent. **Server only, never exposed to the browser.** | API routes (`app/api/*`), `middleware.ts`, `lib/alert-monitor.ts`, agent |
| `NEXT_PUBLIC_SITE_URL` | Optional | Public address used in invitation links (otherwise the Vercel production address, then the address the admin is using) | `lib/auth-links.ts` |
| `NEXT_PUBLIC_DEMO_VIDEO_URL` | Optional | Demo video on the landing page (YouTube, Google Drive or `.mp4` link). The Demo section and *Watch the demo* button appear only when set. | `lib/landing.ts`, `app/about/page.tsx` |
| `NEXT_PUBLIC_MANUAL_URL` | Optional | Link to the PDF user manual for the landing page's *User manual* buttons. | `lib/landing.ts`, `app/about/page.tsx` |

Set automatically by Vercel (do not set them yourself): `VERCEL`, `VERCEL_PROJECT_PRODUCTION_URL`, `NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL`; `NEXT_RUNTIME` is set by Next.js.

### Monitoring agent (`poller/.env`, falls back to the project `.env`)

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | required | Where the agent writes (the service-role key is needed: the agent bypasses row-level security) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | — / `587` | SMTP account for alert emails, incident reports and the daily report (Gmail: use an App Password) |
| `SMTP_FROM` | `SMTP_USER` | Sender address |
| `SMTP_TO` | — | Fallback recipients (comma-separated) when none are set in Settings → Notifications |
| `REPORT_HOUR` | `7` | Hour (local time) from which the daily report is made and emailed |
| `OFFLINE_EMAIL_DELAY_MIN` | `45` | Minutes a device must stay offline before it is emailed (`0` = at once) |
| `SCAN_INTERVAL_MS` | `15000` | Device check / network sweep interval |
| `PING_TIMEOUT_MS` | `1000` | Ping timeout |
| `SCAN_BATCH` | `64` | Addresses pinged at the same time during a sweep |
| `SCAN_MIN_PREFIX` | `22` | Largest network swept (a /22 = 1022 hosts) |
| `POLL_INTERVAL_MS` | `60000` | Generic SNMP poll interval |
| `MIKROTIK_POLL_MS`, `MIKROTIK_HISTORY_MS` | `15000` / `60000` | MikroTik SNMP poll interval and how often history is stored |
| `SNMP_CHECK_MS`, `SNMP_RECHECK_MS`, `SNMP_OFFLINE_AFTER_MS`, `SNMP_FAILS_BEFORE_OFFLINE`, `SNMP_TIMEOUT_MS`, `SNMP_RETRIES` | `10000`, `5000`, `120000`, `3`, `2000`, `1` | SNMP status checks (`poller/snmp-status.js`) |
| `JOB_POLL_MS` | `2000` | How often dashboard requests (`agent_jobs`) are picked up |
| `AGENT_PRIORITY` | `0` | With two agents, the higher one monitors and the other stands by |
| `SNMP_SUBNET` | `192.168.56.` | Only for the legacy `poller/poller.js` lab script |
| `SUPABASE_DB_URL` | — | Only for the legacy `poller/migrate.js` helper |

---

## Supabase Auth email templates

`supabase/email-templates/` holds the HTML for the two emails Supabase Auth sends:

| File | Paste into (Supabase → Authentication → Emails → Templates) |
|---|---|
| `invite.html` | **Invite user** |
| `reset-password.html` | **Reset password** |

They send people to SecureNet's own confirmation pages (`/auth/confirm/invite` and `/auth/confirm/recovery`), so links work in any browser and are not used up by mail scanners. The links use the Site URL from Authentication → URL Configuration.

---

## Running locally

```powershell
npm install
npm run dev
```

Open http://localhost:3001 and sign in. The local server uses the same Supabase project as configured in `.env`.

Other scripts:

| Command | What it does |
|---|---|
| `npm run build` | Production build (stop `npm run dev` first: building in the same folder breaks the running dev server's styles; if that happens, stop it, delete `.next` and start it again) |
| `npm start` | Serve the production build |
| `npm test` | Run the tests |

When an agent is reporting, the local server leaves all monitoring to it; with no agent running, the local server falls back to doing the checks itself.

## Running the monitoring agent

On the campus PC, in the project folder:

```powershell
cd poller
npm install
node agent.js
```

To keep it running in the background and start it at login with pm2:

```powershell
npm install -g pm2
pm2 start C:\Projects\NMS\poller\agent.js --name securenet --cwd C:\Projects\NMS\poller
pm2 save
```

(Use your own project path.) Then put a script in the Windows Startup folder that runs `pm2 resurrect`. Day-to-day:

| | |
|---|---|
| Status | `pm2 list` |
| Live log | `pm2 logs securenet` |
| Restart (after changing agent code or `.env`) | `pm2 restart securenet` |
| Stop | `pm2 stop securenet` |

The top bar of the dashboard reads **Agent offline — data not updating** when the agent has not reported for about a minute.

---

## Tests

```powershell
npm test
```

Runs the real SQL migrations on an in-memory PostgreSQL (PGlite; nothing touches Supabase) and checks access rules, account states, the invitation flow, event recording, the notification feed, unread counts and mark as read / unread, live-notification merging and email-link handling. Needs Node.js 22.18 or newer.

---

## Project structure

```
app/                 Next.js pages and API routes (app/api/*)
components/          React components (shell, bell, charts, topology, floor plan designer…)
lib/                 Supabase clients, roles and route guard, notifications, events, helpers
middleware.ts        Sign-in and role checks for every page and API route
poller/              Monitoring agent (agent.js and its modules)
supabase/            SQL migrations and Auth email templates
tests/               node:test suites and the PGlite test database
docs/                User manual (DOCX/PDF/MD) and demo video scripts
USER_MANUAL.md       User manual
DEPLOYMENT.md        Deployment and operations guide
index.html, css/, js/  Original static HTML/JS prototype (not used by the app)
```

---

## Development team

Capstone project, Bachelor of Science in Information Technology, Institute of Computing, Davao del Norte State College (November 2026).

| Name | Role |
|---|---|
| Barbie T. Peñafiel | System Analyst |
| Kervin P. Remonde | Documentarian |
| Christian Jericho P. Loquillano | Programmer |
