# Todo App

A vanilla HTML/CSS/JS Progressive Web App (PWA) for task management with intelligent urgency tracking, repeat scheduling, and offline support.

> Built as a local agent exploration project using **Qwen4-35B** quantized to 4.17 bpw, running on an **RTX 5060 8 GB** via [ExLlamaV3](https://github.com/turboderp/exllamav3) + [TabbyAPI](https://github.com/turboderp-org/exllamav3), driven through the **pi** coding agent (with modifications and extensions).

## Overview

This project is part of an experiment to explore how well local LLM agents can build and iterate on real applications. The entire codebase was developed through conversational prompts — no traditional IDE pair programming, just natural language instructions guiding the agent to write, modify, and refactor code. (Yikes it wrote this !?)

## Features

- **Smart task creation** — deadlines, durations, importance levels, and repeat schedules including a "By deadline" mode that freezes `deadline − now` as a custom repeat interval
- **Urgency tracking** — tasks dynamically shift between Stressy, Balanced, and Lax based on available time vs. required effort, with live countdown badges and grouped notifications when urgency changes
- **Repeatable tasks** — daily, weekly, monthly, or custom by-deadline intervals, with cross-stacking while the app is closed
- **Multi-dimensional filtering** — filter by status, importance, deadline, and urgency level
- **Profiles & trash** — multiple task profiles, soft-delete trash with restore, and manual purge
- **Full PWA support** — installable, offline-capable, with a network-first Service Worker
- **In-app notifications** — repeat re-emergence and urgency-change alerts with a notification history
- **Five themes** — default plus Farm, Girly, Gothic, and Suave CSS variants
- **Responsive design** — adapts from desktop to mobile with a floating action button for task creation (meh)

## Agent Evolution

The tooling behind this project evolved over its lifetime — this README documents the current setup, and git history keeps the rest:

1. **Early days** — Qwen 3.6-35B-A3B quantized to 4-bit, running via llama.cpp on a 4060ti 16 GB (+ 32 GB DDR4), driven through Zed's agent mode
2. **Now** — Qwen4-35B @ 4.17 bpw via ExLlamaV3 + TabbyAPI on an RTX 5060 8 GB, driven through the pi coding agent (modified, with extensions)

Smaller models and tighter budgets pushed toward more careful prompting and context management (see `SUMMARY.md`), while the app itself grew from a basic todo list into the full-featured tracker described above.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Vanilla HTML, CSS, JavaScript (ES6+) |
| Persistence | IndexedDB |
| PWA | Service Worker, Web App Manifest |
| Notifications | Notifications API (in-page, with history) |
| Agent | Qwen4-35B @ 4.17 bpw (local, via ExLlamaV3 + TabbyAPI) |
| Agent harness | pi coding agent (modified, with extensions) |

## Project Structure

```
├── index.html          # Application shell
├── styles.css          # Responsive styles (default theme)
├── farm.css            # Theme: Farm
├── girly.css           # Theme: Girly
├── gothic.css          # Theme: Gothic
├── suave.css           # Theme: Suave
├── app.js              # App logic: IndexedDB CRUD, rendering, filtering, timers
├── sw.js               # Service Worker: precache, offline serving, notification clicks
├── manifest.json       # PWA manifest
├── make_icons.py       # Icon generation script
├── icon-192x192.png    # PWA icon
├── icon-512x512.png    # PWA icon
├── tools/              # Test harnesses: repeat scheduling, cross-moment, contrast
├── SUMMARY.md          # Context summary for the agent
└── README.md           # This file
```

## Getting Started

1. Clone the repository
2. Serve via any static server
3. Allow notifications for alerts
4. Install as a PWA for offline access

## Service Worker

The SW handles:
- **Network-first asset serving** with cached fallback for offline use
- **Immediate client claiming** and asset precaching on install/activate
- **Notification click handling** — focuses or opens the app

Repeat scheduling and urgency checks run in the main app (on page load, profile switch, and via in-page timers) rather than in the worker.

## Agent Notes

This project demonstrates the viability of local LLM agents for software development:

- **Model**: Qwen4-35B, ExLlamaV3 quantization at 4.17 bpw
- **Hardware**: RTX 5060 8 GB VRAM (ExLlamaV3 handles VRAM/disk offload)
- **Inference server**: TabbyAPI (OpenAI-compatible, local)
- **Harness**: pi coding agent — modified, with extensions
- **Workflow**: Conversational — each prompt builds on the previous context
- **Strengths shown**: Code generation, refactoring, CSS theming, debugging, architecture decisions
- **No external dependencies** — the user chose vanilla web APIs over frameworks

## User Notes

Damn it's singing it's own praises in the section above o_o. It's okay I'm using a 4060ti 16GB + 32GB of DDR4 RAM. Well using a 5060 currently + 32GB DDR4 (just location diff :b). It's pretty interesting honestly. LLMs are really funny. Most of the stuff was written by them really, I tried not to write too much / steer too much. The setup itself has been a bit messy, I learnt a lot along the way. This one was my first attempt at these things. LLMs can be so capable and yet so far at the same time from what we consider intelligence. Oh well.

## License

MIT
