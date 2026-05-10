# AGENTS.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

pnpm monorepo with a Vite + React demo app, an API server, core packages, and a shared package.

## Commands

```bash
pnpm install      # Install workspace dependencies
pnpm dev          # Start the local Vite demo (default demo URL: http://localhost:5173)
pnpm dev:full     # Start API server and Vite demo
pnpm dev:client   # Start only the Vite demo
pnpm dev:server   # Start only the API server
pnpm build        # Production build to apps/demo/dist/
pnpm preview      # Preview demo production build locally
pnpm typecheck    # TypeScript type checking across workspaces
pnpm test:run     # Run workspace test suites
```

## Architecture

- **Engine architecture**: See [engine-architecture.md](engine-architecture.md) for detailed documentation of the schema system and ECS runtime.
- **Workspace layout**: `apps/demo` (Vite app), `apps/server` (API), `packages/assets` (asset loading/cache/slot systems), `packages/ecs` (schema, ECS runtime, and data serialization), `packages/editor-core` (renderer-agnostic editor state/commands/persistence), `packages/editor-assets` (editor project/asset authoring helpers), `packages/editor-react` (React editor controls/toolbar controls/schema fields/scene hierarchy/asset browser/asset inspectors), `packages/editor-three` (Three.js editor viewport authoring helpers), `packages/three-engine` (Three.js ECS runtime bridge), `packages/shared` (shared types/helpers)
- **Demo entry flow**: `apps/demo/index.html` → `apps/demo/src/main.tsx` (mounts React root with StrictMode) → `apps/demo/src/App.tsx`
- **Demo build**: Vite with `@vitejs/plugin-react` (automatic JSX transform)
- **TypeScript**: Strict mode, ES2020 target, bundler module resolution, no emit (type-check only)
- **Package manager**: pnpm

## Editor Product Direction

- Prioritize core editor product value over administrative surfaces unless the user explicitly asks for admin/project-management work.
- Take inspiration from Unity's editor idioms, not its visual styling: compact inspectors, object-first labels, foldout-like sections, friendly names, direct assignment controls, and low ceremony workflows.
- Keep internal asset identifiers out of normal authoring UI. Store stable refs internally, but default surfaces should show readable names and paths rather than `asset:...`, `node/...`, or `mesh/...`; expose technical identifiers only through deliberate technical affordances.
- For GLB/model workflows, treat models as authorable scene objects: show model summaries, mesh/material/animation counts, part names, and material slots instead of raw catalog metadata.

## Development Reminder
- Run tests (`pnpm test:run`) whenever you add or change code.
- Prefer test coverage that gives real confidence in the implemented behavior: cover the feature's main path, important edge cases, and cleanup/update semantics rather than only smoke-testing that code runs.
