# AGENTS.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

pnpm monorepo with a Vite + React demo app, an API server, core packages, and a shared package.

## Commands

```bash
pnpm install      # Install workspace dependencies
pnpm dev          # Start API server and Vite demo (default demo URL: http://localhost:5173)
pnpm dev:client   # Start only the Vite demo
pnpm dev:server   # Start only the API server
pnpm build        # Production build to apps/demo/dist/
pnpm preview      # Preview demo production build locally
pnpm typecheck    # TypeScript type checking across workspaces
pnpm test:run     # Run workspace test suites
```

## Architecture

- **Engine architecture**: See [engine-architecture.md](engine-architecture.md) for detailed documentation of the schema system and ECS runtime.
- **Workspace layout**: `apps/demo` (Vite app), `apps/server` (API), `packages/schema` (schema builders/defaults), `packages/data` (validation/serialization/world JSON), `packages/ecs` (ECS runtime), `packages/shared` (shared types/helpers)
- **Demo entry flow**: `apps/demo/index.html` → `apps/demo/src/main.tsx` (mounts React root with StrictMode) → `apps/demo/src/App.tsx`
- **Demo build**: Vite with `@vitejs/plugin-react` (automatic JSX transform)
- **TypeScript**: Strict mode, ES2020 target, bundler module resolution, no emit (type-check only)
- **Package manager**: pnpm

## Development Reminder
- Run tests (`pnpm test:run`) whenever you add or change code.
