<div align="center">

<img src="public/nats.svg" alt="NATS Dashboard logo" width="80" height="80" />

# NATS Dashboard

**An open-source web UI to monitor and manage NATS servers, JetStream streams, consumers, Key-Value stores and Object stores. Self-hosted, and running in one Docker command.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Docker Image](https://img.shields.io/docker/v/sahilkhaire/nats-dashboard?label=docker&sort=semver)](https://hub.docker.com/r/sahilkhaire/nats-dashboard)
[![Docker Pulls](https://img.shields.io/docker/pulls/sahilkhaire/nats-dashboard)](https://hub.docker.com/r/sahilkhaire/nats-dashboard)
[![GitHub Stars](https://img.shields.io/github/stars/sahilkhaire/nats-dashboard?style=social)](https://github.com/sahilkhaire/nats-dashboard/stargazers)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#contributing)

[Quick start](#quick-start) · [Screenshots](#screenshots) · [Features](#features) · [Configuration](#configuration) · [FAQ](#faq) · [Contributing](#contributing)

</div>

---

## What is NATS Dashboard?

**NATS Dashboard** is a free, open-source **NATS monitoring and management GUI**. It gives you one browser view of your [NATS](https://nats.io) messaging system: server health, client connections, **JetStream** streams and consumers, consumer lag, cluster routes, gateways, leaf nodes, accounts, **NATS KV** buckets and **NATS Object Store** buckets.

It reads the NATS HTTP monitoring endpoints (`/varz`, `/connz`, `/jsz`, `/routez`, `/gatewayz`, `/leafz`, `/accountz`, `/healthz`) and connects over the NATS protocol for JetStream operations. You do not need Prometheus, Grafana, or the `nats` CLI to use it.

Use it to:

- **Monitor NATS in real time.** Message rates, bytes in and out, CPU, memory, slow consumers.
- **Debug JetStream.** Inspect streams, browse messages, check consumer lag (`num_pending`, `num_ack_pending`), and see ack throughput.
- **Manage JetStream without the CLI.** Create, edit, purge, seal, mirror and duplicate streams. Create and delete consumers. Publish test messages.
- **Work with KV and Object Store.** Browse keys, read and write values, view revision history, watch changes live, and upload or download objects.
- **Watch clusters and superclusters.** Routes, gateways and leaf nodes, for both standalone servers and clustered deployments.

> Works with **NATS Server 2.x** and **JetStream**, standalone or clustered, on Docker, Kubernetes, VMs or your laptop.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/overview-light.png" />
  <img src="docs/screenshots/overview.png" alt="NATS Dashboard overview page showing live NATS server message rates, connections, JetStream streams and consumers" width="100%" />
</picture>

---

## Quick start

### Docker (recommended)

```bash
docker run -d --name nats-dashboard -p 3000:3000 \
  -e NATS_URL=nats://host.docker.internal:4222 \
  -e NATS_MONITORING_URL=http://host.docker.internal:8222 \
  sahilkhaire/nats-dashboard:latest
```

Open **http://localhost:3000**.

Your NATS server needs HTTP monitoring turned on, and JetStream if you want stream features:

```bash
nats-server -js -m 8222
```

### Docker Compose

```bash
git clone https://github.com/sahilkhaire/nats-dashboard.git
cd nats-dashboard
cp .env.example .env      # set NATS_URL, NATS_MONITORING_URL, NATS_TOKEN
docker compose up -d
```

The dashboard runs at **http://localhost:3000**. If you don't have a NATS server yet, this starts one (with JetStream and monitoring) next to the dashboard:

```bash
docker compose -f docker-compose.yml -f docker-compose.nats.yml up -d
```

### From source (Node.js)

Requires **Node.js 20+**.

```bash
git clone https://github.com/sahilkhaire/nats-dashboard.git
cd nats-dashboard
npm install
npm run dev               # development, http://localhost:5173
```

Production build:

```bash
npm run build
npm run start             # http://0.0.0.0:3000
```

The dev server listens on `localhost` only, because it uses your local NATS contexts and their credentials. To open it from other machines on purpose, run `DEV_HOST=0.0.0.0 npm run dev` (and set `DASHBOARD_USERNAME` / `DASHBOARD_PASSWORD`).

---

## Screenshots

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/streams.png" alt="NATS JetStream streams list with message counts, storage size, ingest rate and consumers" />
      <p align="center"><b>JetStream streams</b>: every stream with message count, size and live in/out message rates</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/stream-detail.png" alt="NATS JetStream stream detail page with ingest rate, bandwidth, consumer backlog and redelivery charts" />
      <p align="center"><b>Stream detail</b>: ingest rate, bandwidth, consumer backlog and redeliveries</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/consumers.png" alt="NATS JetStream consumers table showing consumer lag, pending messages, ack rate and lagging status" />
      <p align="center"><b>Consumer lag</b>: pending, unacked, redelivered and ack rate, with lagging consumers flagged</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/stream-messages.png" alt="Browsing and live-tailing messages in a NATS JetStream stream from the web UI" />
      <p align="center"><b>Message browser</b>: live-tail or browse messages in any stream</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/kv.png" alt="NATS Key-Value store UI listing KV buckets, keys and revisions" />
      <p align="center"><b>Key-Value store</b>: browse buckets, edit keys, view history and watch changes</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/object-store.png" alt="NATS Object Store UI listing objects with size and chunks, plus upload and download buttons" />
      <p align="center"><b>Object Store</b>: upload, download and manage objects</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/connections.png" alt="NATS client connections table with client name, address, library version and message counts" />
      <p align="center"><b>Connections</b>: every client with address, library, traffic and subscriptions</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/overview-light.png" alt="NATS Dashboard overview page in light theme" />
      <p align="center"><b>Light theme</b>: dark and light themes built in</p>
    </td>
  </tr>
</table>

---

## Features

### Monitoring

| Page | What it shows |
|------|---------------|
| **Overview** | Server stats, live message and byte rates, connections, JetStream usage, health |
| **Connections** | Client connections, subscriptions per client, pending bytes, slow consumer alerts |
| **JetStream** | Memory and storage usage, stream and consumer totals, API stats |
| **Streams** | All streams with message counts, bytes, subjects, retention, and traffic sparklines |
| **Consumers** | Consumer lag (`num_pending`, `num_ack_pending`, redelivered), incoming and outgoing rates, ack throughput |
| **Subscriptions** | Subject routing stats and fanout |
| **Cluster** | Route connections between cluster nodes |
| **Gateways** | Supercluster gateway connections |
| **Leaf Nodes** | Leaf node connections |
| **Accounts** | Multi-account (multi-tenant) stats |
| **Health** | `/healthz` status for the server and JetStream |

### JetStream stream management

The streams list shows live **In msg/s** (messages stored, from `last_seq`) and **Out msg/s** (deliveries to consumers, summed across each stream's consumers, including redeliveries) per stream, with totals at the top. Rates compare each refresh with the previous one; there is no averaging window.

Each stream has a detail page with these tabs:

- **Properties.** View and edit stream config.
- **Messages.** Browse and delete individual messages.
- **Consumers.** Lag, rates and ack throughput per consumer. Create and delete consumers.
- **Publish.** Send messages with headers, a message ID or a per-message TTL, or schedule them for later.
- **Schedule.** Purge a stream once or on a recurring schedule.
- **Analytics.** Traffic charts over time.
- **Relations.** Mirrors and sources.

Stream actions: **create, update, purge, delete, duplicate, mirror, seal, leader step-down, remove follower**. You can also export any stream's config as a **`nats` CLI command** or **Terraform** resource.

### Key-Value and Object Store

- **NATS KV:** create and delete buckets, list keys, get, put, delete and purge values, view revision history, and watch a bucket live (server-sent events).
- **NATS Object Store:** create buckets, then upload, download, inspect and delete objects.

These run through the dashboard server using `nats.js`, so you don't need the `nats` CLI installed. See the [KV / Object Store API contract](docs/kv-object-api-contract.md).

### Alerts and notifications

The dashboard server checks alert rules in the background, even when nobody has the dashboard open, and sends alerts to your team's channels.

- **Channels:** Slack (incoming webhook), Google Chat (space webhook) and a generic JSON webhook with custom headers and an optional HMAC signature (`X-Signature-256`). Each channel has a **Send test** button. Saved secrets are never sent back to the browser.
- **Rules:** stream storage size or % of max bytes, message count or % of max messages, pending messages, no new messages for N minutes, stream missing, replicas not current; consumer pending, ack pending (or at max), no ack progress for N minutes, redeliveries, "stalled" (same as the Consumers page badge), push consumer without subscriber; server unreachable, JetStream storage/memory % of limit, new API errors.
- **Targets:** one stream or consumer, all of them (`*`), or a pattern like `ORDERS_*`. Each matching stream or consumer gets its own alert.
- **Behaviour:** optional "only if it lasts N minutes", reminders every N minutes while firing, a resolved notification, warning/critical severity. Alerts persist across restarts without being re-sent.
- Rules watch the servers configured on the dashboard host (`NATS_URL`, or NATS CLI contexts in dev), not connections saved in a browser.

### Usability

- **Multiple connections.** Save several NATS servers and switch between them. Saved connections stay in your browser's `localStorage`.
- **NATS CLI context support.** Reads your existing `nats context` profiles automatically.
- **Built-in NATS CLI console.** Run `nats` commands from the browser (requires the `nats` binary on the dashboard host). Commands run against the selected connection in an empty sandbox folder, without the dashboard's own credentials. Commands that touch the host's files or run programs are refused: `reply`, `context`, `auth`, `audit`, `schema`, `bench`, `stream`/`account` `backup`/`restore`, `object get`/`put`, `server run`/`generate`, file flags such as `--creds`, `--config`, `--output`, `--dump`, and `@file` arguments.
- **Optional login.** Protect the dashboard with a username and password, checked on the server.
- **Dark and light themes,** sortable tables, regex search, pagination, and configurable refresh intervals.

---

## Configuration

### Environment variables

| Variable | Description | Default |
|----------|-------------|---------|
| `NATS_URL` | NATS protocol URL (port 4222), used for JetStream, KV and Object Store | `nats://localhost:4222` |
| `NATS_MONITORING_URL` | HTTP monitoring URL (port 8222). Derived from `NATS_URL` if unset | `http://<NATS_URL host>:8222` |
| `NATS_TOKEN` | Token, if your NATS server uses token auth | — |
| `NATS_NAME` | Connection name shown in the UI | `docker` |
| `NATS_DESCRIPTION` | Label shown in the connection switcher | `Docker NATS Server` |
| `PORT` | Port the dashboard listens on | `3000` |
| `DASHBOARD_USERNAME` | Enables login when set together with `DASHBOARD_PASSWORD` | — |
| `DASHBOARD_PASSWORD` | Login password | — |
| `SECURE_COOKIES` | Set to `true` to mark the session cookie `Secure` (when served over HTTPS) | `false` |
| `ALLOWED_HOSTS` | Optional. Comma-separated host names, IPs or `*.example.com` patterns the dashboard may connect to (NATS, monitoring and the CLI's `--server`). Configured servers are always allowed. Unset means any host | — |
| `DEV_HOST` | Address the dev server (`npm run dev`) listens on. Set `0.0.0.0` to expose it on your network | `localhost` |
| `VITE_NATS_URL` | Default monitoring URL in dev mode (`npm run dev`) | `http://localhost:8222` |
| `NOTIFY_STORE` | Where alert channels, rules and alert state are kept: `nats-kv`, `memory`, `file`, `redis` or `postgres`. `nats-kv` uses a KV bucket on the first configured NATS server (JetStream required); `memory` is lost on restart | `nats-kv` |
| `NOTIFY_DATA_DIR` | Folder for the `file` store (mount a volume in Docker) | `./data/notifications` |
| `NOTIFY_KV_CONTEXT` | NATS context that holds the KV bucket for the `nats-kv` store | first configured context |
| `NOTIFY_KV_BUCKET` | KV bucket for the `nats-kv` store. Anyone with access to that NATS account can read the stored webhook URLs | `nats_dashboard_notify` |
| `NOTIFY_REDIS_URL` | Redis URL for the `redis` store, e.g. `redis://redis:6379` | — |
| `NOTIFY_POSTGRES_URL` | Connection string for the `postgres` store (creates table `notify_docs`) | — |
| `NOTIFY_INTERVAL_MS` | How often rules are checked (minimum 5000) | `30000` |
| `NOTIFY_ENGINE` | Set to `off` on extra replicas so only one instance sends alerts | `on` |
| `NOTIFY_TIMEZONE` | Time zone used in alert messages | `Asia/Kolkata` |
| `DASHBOARD_PUBLIC_URL` | Public dashboard URL, used for "Open dashboard" links in alerts | — |

See [`.env.example`](.env.example) for a full example.

### Connecting to NATS in Docker

**NATS in another container:** use the service name as the host.

```bash
NATS_URL=nats://nats:4222
NATS_MONITORING_URL=http://nats:8222
```

**NATS on the host machine:** use `host.docker.internal` (Mac and Windows) or the host IP (Linux).

```bash
NATS_URL=nats://host.docker.internal:4222
```

### Enabling NATS monitoring

The dashboard needs the NATS HTTP monitoring port. Start the server with `-m 8222`, or add this to your config:

```conf
http_port: 8222
jetstream: enabled
```

> **Tip:** Add connections with the monitoring URL (`http://host:8222`) to see everything. A `nats://host:4222` URL alone shows JetStream data, but not connections, routes, subscriptions or CPU and memory.

### Standalone vs cluster

| Mode | What you see |
|------|--------------|
| **Standalone** | A single server. Cluster, Gateways and Leaf Nodes pages show empty states. |
| **Cluster** | The header shows `Cluster (N)`. The Cluster page lists routes, and topology shows routes and remotes. |

### NATS CLI context

- **Dev mode:** contexts are read live from `~/.config/nats/context/`.
- **Production:** run `npm run sync-context` before `npm run build` to bundle your contexts into the app.

---

## How it works

```
Browser (React + Vite + Tailwind)
        │  REST + server-sent events
        ▼
Dashboard server (Node.js)  ──HTTP──▶  NATS monitoring  :8222  (/varz /connz /jsz ...)
        │
        └────────NATS protocol────▶  NATS server  :4222  (JetStream, KV, Object Store)
```

- **Frontend:** React 18, React Router, Tailwind CSS, Radix UI, Recharts.
- **Backend:** a small Node.js server that proxies the monitoring endpoints (which avoids CORS problems), runs JetStream, KV and Object Store operations with [`nats.js`](https://github.com/nats-io/nats.js), and handles optional login.

---

## FAQ

### What is the best UI for NATS?

NATS Dashboard is a free, open-source web UI for NATS that covers both **monitoring** (server stats, connections, cluster, accounts) and **management** (JetStream streams, consumers, KV and Object Store). It runs with one `docker run` command.

### How do I monitor NATS JetStream?

Start NATS with `-js -m 8222`, run NATS Dashboard, and open the **JetStream**, **Streams** and **Consumers** pages. You'll see storage usage, message counts, consumer lag and ack rates, refreshed live.

### How do I check NATS consumer lag?

Open the **Consumers** page or a stream's **Consumers** tab. Each consumer shows `num_pending` (messages not yet delivered), `num_ack_pending` (delivered but not acknowledged), redeliveries, and its current processing rate.

### Can I view and edit NATS KV values in a browser?

Yes. The **KV** page lists buckets and keys, shows each key's value and revision history, lets you put, delete and purge keys, and can watch a bucket for live changes.

### Does it work with a NATS cluster or supercluster?

Yes. It supports standalone servers, clusters (routes), superclusters (gateways) and leaf nodes.

### Do I need Prometheus or Grafana?

No. NATS Dashboard reads the NATS monitoring endpoints directly. For long-term metrics storage and alerting, it works alongside Prometheus and Grafana rather than replacing them.

### How is this different from `nats-surveyor` or `nats top`?

`nats-surveyor` exports metrics to Prometheus, and `nats top` is a terminal view. NATS Dashboard is a browser UI that lets you **look at and change** JetStream resources: streams, consumers, messages, KV and objects.

### Is it secure to expose?

Set `DASHBOARD_USERNAME` and `DASHBOARD_PASSWORD` to require login. Credentials are checked on the server and never sent to the browser, and repeated failed logins are rate-limited. For public deployments, also put it behind HTTPS and a reverse proxy, and set `SECURE_COOKIES=true`.

Without login, anyone who can reach the port can manage your NATS servers, and the server logs a warning at startup. Other protections are always on:

- The API refuses cross-site requests: state-changing calls must come from the dashboard's own origin, and POSTs must be `application/json`.
- Credentials configured on the server (`NATS_TOKEN`, NATS contexts) are only sent to the NATS host they belong to, never to a server URL picked in the browser.
- The monitoring proxy only calls the allowed monitoring endpoints on a plain `http(s)://host:port` address and does not follow redirects.
- Responses carry `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.

By default the dashboard connects to any NATS or monitoring address a signed-in user enters. Set `ALLOWED_HOSTS` (for example `ALLOWED_HOSTS=*.nats.internal,10.0.0.5`) to limit it to your configured servers plus those hosts.

### Is it free for commercial use?

Yes. NATS Dashboard is MIT-licensed.

---

## Contributing

Contributions are welcome: bug reports, feature ideas, docs and pull requests.

1. Fork the repo and create a branch: `git checkout -b feat/my-feature`
2. Run it locally: `npm install && npm run dev`
3. Start a local NATS server: `docker run -d -p 4222:4222 -p 8222:8222 nats:latest -js -m 8222`
4. Commit using [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`)
5. Open a pull request

Found a bug or have an idea? [Open an issue](https://github.com/sahilkhaire/nats-dashboard/issues).

If NATS Dashboard is useful to you, **please star the repo**. It helps other people find the project.

---

## License

[MIT](LICENSE) © Sahil Khaire

NATS is a [CNCF](https://www.cncf.io/) project. This dashboard is a community project and is not affiliated with Synadia or the NATS maintainers.

<sub>**Keywords:** NATS dashboard, NATS UI, NATS GUI, NATS web UI, NATS monitoring, NATS JetStream UI, JetStream dashboard, JetStream monitoring, NATS consumer lag, NATS KV UI, NATS key-value browser, NATS Object Store UI, NATS admin panel, NATS management console, NATS cluster monitoring, open-source NATS tool, self-hosted NATS dashboard, Docker NATS dashboard.</sub>
