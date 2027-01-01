# WAEC Monitoring & Operations System (WAEC MOS)

[![Next.js](https://img.shields.io/badge/Next.js-16.4.6-black?style=flat&logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-blue?style=flat&logo=react)](https://react.dev/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-v4-38bdf8?style=flat&logo=tailwindcss)](https://tailwindcss.com/)
[![Database](https://img.shields.io/badge/PostgreSQL-Neon-00e599?style=flat&logo=postgresql)](https://neon.tech/)
[![Security](https://img.shields.io/badge/Auth-Better--Auth-indigo?style=flat)](https://www.better-auth.com/)

The **WAEC Monitoring & Operations System (MOS)** is a centralized, role-based operations management and dispatch platform designed for the **West African Examinations Council (WAEC)**. It provides real-time oversight of examination field operations, personnel dispatch, GPS-verified presence, instant incident triage, emergency distress beacons (SOS), and tamper-evident audit logging across national and regional centers.

---

## 🏛 Key Capabilities

- **National & Regional Command Console:** High-altitude situational awareness with interactive telemetry maps, active distress alerts, live fleet counters, and center geofence tracking.
- **Field Officer Terminal (PWA):** Mobile-optimized operational workspace for on-ground officers to perform GPS-verified center check-in, monitor assignments, report incidents with photo attachments, and hold-to-activate emergency SOS beacons.
- **Closed Identity & Access Governance:** Zero self-registration policy. Only Super Administrators and Administrators can provision staff accounts. Compulsory first-login password rotation and instant session invalidation upon account revocation.
- **Incident Escalation Engine:** End-to-end incident management (Malpractice, Security Threat, Logistics, Medical) with severity classification (`LOW` to `CRITICAL`), automated timers, and supervisor resolution workflows.
- **Immutable Audit Trail:** Comprehensive recording of administrative operations, session states, and status changes for legal compliance and post-examination non-repudiation.

---

## 🛠 Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | [Next.js 16.4.6](https://nextjs.org/) (App Router, Server Actions, Route Handlers) |
| **Language & Runtime** | [TypeScript 5.7](https://www.typescriptlang.org/) / Node.js 20.9+ / npm |
| **Frontend & UI** | [React 19](https://react.dev/), [Tailwind CSS v4](https://tailwindcss.com/), [Lucide React](https://lucide.dev/) |
| **Component Primitives**| `@base-ui/react`, Radix UI / shadcn style conventions |
| **Authentication** | [Better Auth](https://www.better-auth.com/) (Email & Staff ID credential strategy, session tokens) |
| **Database** | [Neon Serverless PostgreSQL](https://neon.tech/) with [Drizzle ORM](https://orm.drizzle.team/) |
| **Analytics & Telemetry**| `@vercel/analytics`, HTML5 Geolocation API |

---

## 📁 Repository Structure

```plaintext
waec-mos/
├── app/
│   ├── login/                  # Sign-in
│   ├── request-access/         # Access request
│   ├── forgot-password/        # Account recovery
│   ├── change-password/        # Password change
│   ├── choose-pin/             # Field officer PIN setup
│   ├── admin/                  # Command dashboard
│   ├── field/                  # Field officer workspace
│   ├── profile/                # User profile
│   ├── api/                    # API route handlers
│   ├── globals.css             # Theme and layout styles
│   ├── layout.tsx              # Root layout
│   └── page.tsx                # Application entrypoint
├── components/
│   ├── admin/                  # Command console and admin panels
│   ├── field/                  # Field officer UI
│   ├── auth/                   # Authentication UI
│   ├── emergency/              # Emergency UI
│   └── ui/                     # Shared UI primitives
├── lib/
│   ├── auth/                   # Authentication and access utilities
│   ├── db/                     # Database connection and Drizzle schema
│   └── utils.ts                # Styling helpers
├── public/                     # Application assets
├── scripts/                    # Database maintenance and migration scripts
├── tests/                      # Vitest regression tests
├── android/                    # Capacitor Android project
├── PRD.md                      # Product Requirements Document
├── README.md                   # Project documentation
└── package.json                 # Dependencies and scripts
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js**: v20.9 or later
- **Package Manager**: `npm` (use the committed `package-lock.json`)
- **Database**: A Neon PostgreSQL connection string (or local PostgreSQL 16+)

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/kingenious0/waec-mos.git
cd waec-mos
npm ci
```

### 2. Environment Configuration

Copy the example environment file and populate your credentials:

```bash
cp .env.example .env
```

Review `.env.example` for the required configuration, using a separate development
or staging database and non-production secrets. Never copy production
credentials into a local test environment or commit environment files.

### 3. Prepare a development database

The repository contains individual database migration and seed scripts in
`scripts/`; there are no `db:generate`, `db:migrate`, or `db:seed` npm tasks.
Use the project-specific migration procedure for your environment, after
reviewing the scripts and checking the target database. Do not run migrations
against production for a UI-only smoke test.

The unit test suite can be run without a production database.

### 4. Start Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser.

---

## 👥 Role Hierarchy & Access Control

| Role | Target Interface | Core Responsibilities |
| :--- | :--- | :--- |
| **Super Administrator** | `/admin` | System settings, administrator provisioning, global audit log, cross-regional governance. |
| **Administrator** | `/admin`| Field officer account creation, national exam operations, incident resolution, staff revocation. |
| **Regional Coordinator** | Role-scoped (verify deployment access) | Regional center monitoring, supervisor assignment, regional operational brief approval. |
| **Supervisor** | Role-scoped (verify deployment access) | Patrol routing, officer check-in tracking, incident investigation and escalation. |
| **Field Officer** | `/field` | GPS center check-in, examination patrol reports, photo evidence upload, emergency SOS. |

---

## 🔒 Security & Examination Integrity Standards

1. **Zero Public Registration:** Account self-signup is strictly blocked. Every account is tied to an authorized WAEC Staff ID or verified inspector roster.
2. **Mandatory First Login Password Change:** Newly provisioned accounts are flagged with `mustChangePassword: true`, enforcing a password change before unlocking workspaces.
3. **Instant Session Invalidation:** When an administrator flags an account as `REVOKED`, active session cookies are invalidated immediately.
4. **Tamper-Evident Audit Logging:** All mutations, privilege adjustments, and check-ins are logged with actor ID, timestamp, client IP, and before/after states.

---

## 📋 Available Scripts

- `npm run dev`: Starts the Next.js development server with hot reloading.
- `npm run build`: Compiles the production bundle.
- `npm start`: Runs the optimized production server after a successful build.
- `npm test`: Runs the Vitest regression suite.
- `npm run apk:debug` / `npm run apk:release`: Windows Android build scripts; see [the APK guide](docs/PHASE-2-APK.md).

The current legacy `lint` script calls `next lint`, which Next.js 16 removed.
An ESLint configuration needs to be set up separately; the production build is
not a lint substitute. Run `npx tsc --noEmit` for a separate TypeScript check.

## Pull request quality gate

The [quality gate workflow](.github/workflows/quality-gate.yml) runs on pull
requests targeting `main` and pushes to `main`. It installs locked dependencies,
runs the regression suite, builds the production bundle, and checks TypeScript.
It uses non-live placeholder configuration and read-only repository permissions.

For safe automatic merging, require the **Validate tests, build and types** check
on `main` in GitHub branch protection, require branches to be up to date, and
enable GitHub's repository auto-merge setting. Open a PR and enable auto-merge
only on reviewed, low-risk changes. Security, authentication, database migrations,
production configuration and emergency workflows still require manual review.
A green quality gate is not a substitute for real-device or staging QA.

---

## 📄 License & Confidentiality

This project is proprietary software developed for the **West African Examinations Council (WAEC)**. All rights reserved. Unauthorized reproduction, reverse engineering, or redistribution of this software or its operational workflows is strictly prohibited.
