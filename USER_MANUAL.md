# SecureNet User Manual

**System:** SecureNet, campus network monitoring for DNSC / SmartCampus
**For:** IT Staff and Network Admins
**Website:** [securenet-khaki.vercel.app](https://securenet-khaki.vercel.app/)
**Version:** November 30, 2026

## Contents

1. [What SecureNet does](#1-what-securenet-does)
2. [Roles](#2-roles)
3. [Sign in and your account](#3-sign-in-and-your-account)
4. [Finding your way around](#4-finding-your-way-around)
5. [Monitoring the network](#5-monitoring-the-network)
6. [Alerts](#6-alerts)
7. [Notifications](#7-notifications)
8. [Reports](#8-reports)
9. [Network Admin tasks](#9-network-admin-tasks)
10. [Security practices](#10-security-practices)
11. [Troubleshooting](#11-troubleshooting)

---

## 1. What SecureNet does

A program called the **monitoring agent** runs on a computer connected to the campus network. About every 15 seconds it looks for devices and checks whether they answer. The website shows what the agent reports.

This has two consequences:

- The website never scans or contacts campus devices itself.
- When the agent's computer is off, asleep or on another network, the website shows the last known data. After about a minute, the top bar reads **Agent offline — data not updating**.

### Device statuses

| Status | Meaning |
|---|---|
| **Online** | The device answers. |
| **Warning** | It answers, but slowly. |
| **Unreachable** | It missed one or two checks in a row. |
| **Offline** | It missed three checks in a row. |
| **Unknown** | The agent can't see this device's network right now. |
| **Maintenance** | Monitoring is paused for this device. |

## 2. Roles

| You can… | IT Staff | Network Admin |
|---|:-:|:-:|
| View the dashboard, devices, alerts, topology, floor plans, traffic, SLA and reports | ✓ | ✓ |
| Resolve and reopen alerts | ✓ | ✓ |
| Get notifications | ✓ | ✓ |
| Add, edit or delete devices | | ✓ |
| Change settings, buildings and floor plans | | ✓ |
| Back up device configurations | | ✓ |
| Add and manage users | | ✓ |
| View the activity log | | ✓ |

Pages you can't use are hidden from your menu.

## 3. Sign in and your account

### Sign in

1. Open the SecureNet website.
2. Enter your email address and password.
3. Select **Sign in**.

The eye icon shows your password. Use it only when nobody else can see your screen. To sign out, select **⏻** at the bottom of the menu.

There is no public sign-up. If you need an account, ask a Network Admin.

### Set up a new account

1. Open the invitation email and select its link. The link works once and expires.
2. Select **Verify and continue**. This verifies your email address.
3. Choose a password of at least 8 characters, with letters and numbers, and enter it twice.
4. Select **Save password**, then **Continue to SecureNet**.

You can't open any monitoring page until you finish these steps. No email? Check your spam folder, then ask a Network Admin to resend the invitation.

### Reset a forgotten password

1. On the sign-in page, select **Forgot password?**
2. Enter your email address and select **Send reset link**.
3. Open the newest email, select its link, then select **Continue**.
4. Choose a new password, enter it twice, and select **Save password**.
5. You are signed out everywhere. Sign in with the new password.

SecureNet shows the same message whether or not the address has an account. This protects everyone's privacy.

## 4. Finding your way around

| Menu group | Pages |
|---|---|
| **Monitor** | Dashboard, Devices, Alerts, Topology, Floor Plan |
| **Insights** | Traffic, SLA / Uptime |
| **Operations** | Config Backup (Network Admin), Reports |
| **Admin** | Settings and Audit Log (Network Admin) |

On a phone or tablet, open the menu with **☰**.

The top bar shows the monitoring state (for example **Checked 10:42:15 AM**, **3 down** or **Agent offline**) and the notification bell. Network Admins also see **Maintenance** and **+ Add Device**.

The round button in the bottom corner opens AI-generated insights. Treat them as suggestions and check them against the data.

## 5. Monitoring the network

### Dashboard

A summary: devices online and offline, critical alerts today, network latency, recent alerts, the latest network scan and device health. It updates by itself.

### Devices

Lists every device. It opens on **Today**; choose another period if a device is missing.

- **Find a device:** search, or filter by type, location, status or source (**Added manually** or **Auto-discovered**).
- **See more:** select **Details**.
- **Not registered:** the scanner saw this address, but it isn't in the inventory yet.

New devices on the agent's network are found and added automatically.

> **Scan** loads the agent's latest results. It does not start a scan, and the network box beside it does not choose which network is scanned. The agent scans the networks its computer is connected to.

### Topology

Choose a view: **Connection Tree** (which device connects to which), **Network Tree (by subnet)** or **Buildings View**. Filter by building, device type or status.

### Floor Plan

Shows devices where they are placed in each building. Choose **Real-time Map** or **Floor-based Map**, then a floor. Select a device to see its details.

### Traffic

Inbound and outbound traffic for devices that report through SNMP. If it says **No traffic samples yet**, no SNMP device has reported recently.

### SLA / Uptime

Uptime, downtime and incidents per device against its target, calculated from real monitoring results.

## 6. Alerts

Tabs: **All Alerts**, **Open**, **Critical**, **Warning**, **Back Online** and **Resolved**. The page opens on **Today**; switch to **7 days**, **30 days** or **All time** for older alerts.

### Respond to an alert

1. Read the device, location, time and cause.
2. Check the device, its power and its connection, following your team's procedure.
3. When it is fixed, select **Resolve** and describe what you did. If you leave the notes empty, the suggested fix is saved instead.
4. If the problem returns, open **Resolved** and select **Reopen**.

Many alerts close by themselves. For example, an offline alert is resolved when the device answers again.

### Email alerts

Only the recipients listed in Settings get emails:

- A device that has been offline for 45 minutes. One that comes back sooner is not emailed.
- Other critical alerts, such as high CPU or memory, within about 20 seconds.
- Warnings, for recipients who chose them.
- An incident report when an emailed incident ends, and a daily report each morning.

An email shows the situation when it was sent. Check SecureNet for the current status.

## 7. Notifications

The bell shows how many you haven't read. It includes:

- **Network alerts**, shown to everyone.
- **Your account notifications**, shown only to you, such as a password or role change. Network Admins are also told when a new user finishes setting up.

Select a notification to mark it as read, or use the ✓ and ✕ buttons to mark it as read or clear it. **View alert** opens that alert, and **View all notifications** opens the history. Reading or clearing affects only your own list.

If live updates are interrupted, the bell says so and refreshes every 30 seconds until they return. Alerts older than 7 days count as read.

Your browser may ask to show desktop notifications. They appear only while SecureNet is open.

## 8. Reports

Choose **24 hours**, **7 days**, **30 days** or **Custom**, then filter by location, device type or status. Reports cover availability, downtime, latency, alerts, incidents and SNMP devices.

- **↓ Export CSV** downloads a table.
- **+ Generate Now** saves a snapshot. The agent also saves one every day.

Detailed uptime measurements are kept for 7 days, so a 30-day report has full detail only for the last 7 days.

## 9. Network Admin tasks

### Add a user

1. Open **Settings → Roles & Access** and select **+ Add User**.
2. Enter the name, **check the email address**, and choose a role. Give only the access the person needs.
3. Select **Send Invitation**.

You never see or set their password.

| Status | Meaning | What to do |
|---|---|---|
| **Email not verified** | The invitation hasn't been opened. | **Resend email** if needed |
| **Password not set** | Email verified, setup unfinished. | **Resend email** |
| **Active** | Ready to use. | Nothing |

If the address was wrong, **Remove** the user and add them again. If a message says the account was added but the email could not be sent, fix the email settings and use **Resend email**; don't add the person again.

**Building Access** is a label on the account. It does not limit what the person can see.

### Change or remove a user

Change the role in the list. The person is notified and the change is logged. **Remove** deletes the account. You can't remove yourself or your own admin role.

### Add a device

1. Select **+ Add Device**.
2. Enter the IP address and, if the device uses SNMP, its community and port.
3. Select **Detect Device** and check the result. The agent must be online.
4. Confirm the name, type and location, then select **Add Device**. If the device is already listed, it is updated instead.

### Manage devices, buildings and floor plans

Open **Settings → Manage**:

- **Devices:** name, type, building, room, connection, and **Maintenance**, which pauses monitoring and alerts for that device.
- **Buildings:** add, rename or delete. Deleting a building sets its devices to Unassigned. A building with floor plans can't be deleted until they are removed.
- **Floor plans:** draw floors in **Designer**, or use **Uploaded plans & rooms** (PNG, JPG or WebP, up to 10 MB).

Anyone with the exact link to an uploaded floor plan image can open it. Don't upload drawings that must stay private.

### Maintenance windows

Open **Settings → Maintenance**, or select **Maintenance** in the top bar.

> A maintenance window is a schedule for your team. **It does not pause monitoring or alerts.** To pause a device, set it to Maintenance in **Settings → Manage → Devices**, and set it back afterwards.

### Alert settings and email

In **Settings → Notifications**, manage email recipients, select **Send Test Email**, and set the alert thresholds. The agent uses new thresholds within a minute.

### Config Backup

Select **Backup** for one device or **Backup All**. Use **Download** to save a backup and **Diff** to see what changed.

> A backup is a snapshot of what the device reports through SNMP, such as its description and interfaces. It is **not** a full configuration and can't restore a device. If the device doesn't answer SNMP, the backup holds only its name, address and type. Keep the manufacturer's own backups too.

### Activity log

Open **Audit Log** to see network events and what people did. Filter by type or period, or search by name, address or action. Entries can't be edited or deleted.

## 10. Security practices

- Use your own account and a unique password. Never share either.
- Never forward an invitation or reset link.
- Sign out on shared computers.
- If you are told your password changed and you didn't change it, reset it at once and tell a Network Admin.
- Run the monitoring agent only on networks you are authorized to scan.
- Network Admins: keep at least two admin accounts with inboxes you control, and remove accounts that are no longer needed.

## 11. Troubleshooting

| Problem | What to do |
|---|---|
| **Wrong email or password** | Check the spelling, then use **Forgot password?** |
| **No invitation or reset email** | Check spam. Wait a few minutes before trying again. If it still doesn't arrive, ask a Network Admin to check the email settings. |
| **This link has expired** | Links work once. For a reset, request a new one. For an invitation, ask a Network Admin to resend it. |
| **Open the link in the same browser** | Open the link in the browser where you requested it, or request a new one there. |
| **A valid link is needed** | That page opens only from an email link. Use **Forgot password?** |
| **This account can't be used yet** | Open your newest invitation, or ask a Network Admin to send it. |
| **Sent back to "Choose your password"** | Finish setting your password first. |
| **Agent offline — data not updating** | Ask a Network Admin to check that the agent's computer is on and connected to the campus network. |
| **SecureNet is slow to respond** | The database is busy. You are still signed in, and the page tries again every 10 seconds. If it lasts more than a few minutes, tell a Network Admin. |
| **A device or alert is missing** | Choose a longer period. Both pages open on **Today**. |
| **A device shows Unknown** | The agent isn't on that device's network. Its real status isn't known. |
| **No traffic data** | Check that the device has SNMP turned on and its settings are correct. |
| **Notifications don't update** | Reload the page. If it continues, tell a Network Admin. |
| **A menu item is missing** | Your role doesn't include it. |

Still stuck? Contact a Network Admin with the page name, the time and the exact message.
