# EcoSync

An IoT-based energy monitoring dashboard that helps track electricity consumption and estimated costs across multiple devices.

[![Live Dashboard](https://img.shields.io/badge/LIVE_DASHBOARD-Visit_EcoSync-2ea44f?style=for-the-badge)](https://ecosyncapp.pages.dev)
[![Source Code](https://img.shields.io/badge/SOURCE_CODE-GitHub-181717?style=for-the-badge&logo=github)](https://github.com/gouthamcpmkr/ecosync-dashboard)

---

## Overview

EcoSync is a group startup project focused on monitoring electricity consumption across different devices, rooms, and equipment.

The system uses ESP32-based monitoring nodes to collect electricity usage data and transmit it to a backend server. The dashboard presents this information in a single interface, making it easier to track energy consumption, estimate electricity bills, and identify unusual usage patterns.

This repository contains the **frontend dashboard only**. The backend server and ESP32 firmware are maintained separately and are not included here.

## Features

- **Device monitoring** – View registered rooms, devices, and industrial equipment.
- **Energy tracking** – Monitor electricity consumption in kWh.
- **Cost estimation** – View estimated electricity costs in Indian Rupees.
- **Usage charts** – Explore energy consumption and cost trends across different time ranges.
- **Monthly analytics** – View monthly consumption, estimated bills, and peak loads.
- **Anomaly alerts** – Get notifications about detected unusual energy usage.
- **Device-wise dashboard** – Select individual devices to view their readings and analytics.

## How It Works

The system follows a simple data flow:

```text
ESP32 Monitoring Nodes
         |
         | Electricity readings
         v
    Backend Server
         |
         | API responses
         v
   Cloudflare Worker
         |
         | Dashboard API
         v
    EcoSync Frontend
         |
         v
  Energy & Cost Analytics
```

The ESP32 nodes collect electricity usage data and send it to the backend. The frontend retrieves the processed information through the API and displays it in the dashboard.

## Project Structure

```text
EcoSync/
│
├── css/
│   ├── common.css
│   └── dashboard.css
│
├── js/
│   ├── app.js
│   ├── config.js
│   ├── api.js
│   └── chart.js
│
├── index.html
└── README.md
```

| File | Purpose |
|---|---|
| `index.html` | Main dashboard structure |
| `css/common.css` | Shared styles and UI elements |
| `css/dashboard.css` | Dashboard-specific styling |
| `js/app.js` | Main application logic and dashboard interactions |
| `js/config.js` | API endpoint and application configuration |
| `js/api.js` | Handles communication with the backend API |
| `js/chart.js` | Handles energy and cost charts |

## Technology Stack

- HTML
- CSS
- JavaScript (ES Modules)
- Cloudflare Workers (API access layer)
- Cloudflare Pages (frontend hosting)

## Project Team

EcoSync is developed by a team of nine members.

**My role:** Software and Analytics Lead

---

Maintained by [Goutham C P](https://github.com/gouthamcpmkr).
