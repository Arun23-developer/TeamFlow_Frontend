# TeamFlow Frontend (`teamflow`)

Next.js 16 App Router frontend for TeamFlow collaborative project and task management.

## Environment Setup

Copy `.env.example` to `.env` (already ignored by git):

```env
API_URL=http://localhost:5000
```

All `/api/*` requests from the browser are proxied at runtime via `src/app/api/[...path]/route.ts` to `API_URL`, preserving `httpOnly` session cookies.

## Development & Build

```bash
npm install
npm run dev
npm run build
npm run lint
```

## Seeded Demo Accounts

Seed the backend database (5 users, 2 projects, 30 tasks across all statuses):

```bash
npm --prefix teamflow_backend run seed
```

All demo users share the password `Password123!` (also selectable directly on `/login`):

| User | Email | Role Access |
| :--- | :--- | :--- |
| Alice Chen | `alice@teamflow.dev` | Owner of `TeamFlow Web Platform`, Member of `Mobile Companion App` |
| Bob Patel | `bob@teamflow.dev` | Member of `TeamFlow Web Platform`, Owner of `Mobile Companion App` |
| Carol Diaz | `carol@teamflow.dev` | Member of both projects |
| David Kim | `david@teamflow.dev` | Member of `TeamFlow Web Platform` only |
| Eva Brooks | `eva@teamflow.dev` | Member of `Mobile Companion App` only |

## Running the Test Suite

From the workspace root (`TeamFlow/`), run the full backend and frontend test suite in one command:

- **Bash / zsh / PowerShell 7+:**
  ```bash
  npm --prefix teamflow_backend test && npm --prefix teamflow test
  ```
- **Windows PowerShell 5.1:**
  ```powershell
  npm --prefix teamflow_backend test; if ($?) { npm --prefix teamflow test }
  ```

### Individual Test Commands

- **Frontend component & proxy tests (Vitest + Testing Library):**
  ```bash
  npm --prefix teamflow test
  ```
- **Frontend E2E test (Playwright, requires running `teamflow_backend` + seeded DB):**
  ```bash
  npm --prefix teamflow run test:e2e
  ```
- **Backend unit & RBAC suite (no database required):**
  ```bash
  npm --prefix teamflow_backend run test:unit
  ```
- **Backend isolated MongoDB integration suite (requires `MONGO_URI_TEST`):**
  ```bash
  npm --prefix teamflow_backend run test:integration
  ```
