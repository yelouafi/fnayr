# fnayr

fnayr is a schema-driven TypeScript game engine workspace. The core idea is that authored game state stays as serializable ECS data, while runtime packages project that data into engine objects such as Three.js scenes, asset caches, and editor views.

This README is intentionally a monorepo map. Package-level tutorials and API notes live beside the packages themselves.

## Getting Started

You'll need Node.js 18+ and [pnpm](https://pnpm.io/).

```sh
pnpm install
pnpm dev
```

The default dev command starts the API server and the Vite demo app. The demo runs at <http://localhost:5173>.

## Workspace

| Path | Purpose |
| --- | --- |
| `apps/demo` | Vite + React demo/editor app |
| `apps/server` | API server used by the demo |
| `packages/ecs` | Schema builders, validation, ECS runtime, systems, hierarchy, events, and JSON bridge |
| `packages/assets` | Generic asset loading, caching, slot lifecycle, and resolver systems |
| `packages/editor-core` | Renderer-agnostic editor state, command stack, scene persistence, and asset usage helpers |
| `packages/editor-assets` | Editor project folder, asset manifest, GLB indexing, and material asset authoring helpers |
| `packages/editor-react` | Reusable React editor controls, toolbar controls, schema fields, scene hierarchy, asset browser/inspector UI, renderer inspectors, and diagnostic badges |
| `packages/editor-three` | Three.js editor viewport controls, gizmos, selection bounds, and picking helpers |
| `packages/three-engine` | Three.js runtime projection on top of ECS, including render systems, loaders, and asset handlers |
| `packages/shared` | Shared API/editor types and helpers |

## Package Docs

- [`packages/ecs/README.md`](packages/ecs/README.md) for schemas, world JSON, ECS runtime, systems, events, resources, and hierarchy.
- [`packages/assets/README.md`](packages/assets/README.md) for the generic asset lifecycle and resolver boundary.
- [`packages/editor-core/README.md`](packages/editor-core/README.md) for editor state, undo/redo commands, scene persistence, and asset usage discovery.
- [`packages/editor-assets/README.md`](packages/editor-assets/README.md) for project files, asset manifests, imported assets, GLB metadata, and material asset helpers.
- [`packages/editor-react/README.md`](packages/editor-react/README.md) for reusable React toolbar controls, schema fields, scene hierarchy, asset browser/inspectors, material slots, renderer inspectors, and diagnostic badges.
- [`packages/editor-three/README.md`](packages/editor-three/README.md) for Three.js editor viewport controls, gizmos, picking, and selection bounds.
- [`packages/three-engine/README.md`](packages/three-engine/README.md) for the ECS-to-Three runtime, render sync systems, GLB and texture handling.
- [`engine-architecture.md`](engine-architecture.md) for the longer engine direction and design north star.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the API server and demo app |
| `pnpm dev:client` | Start only the Vite demo app |
| `pnpm dev:server` | Start only the API server |
| `pnpm build` | Production build to `apps/demo/dist/` |
| `pnpm preview` | Preview the demo production build |
| `pnpm typecheck` | TypeScript type checking across workspaces |
| `pnpm test:run` | Run workspace test suites |

## Development

The workspace is built around small package slices with focused tests. When changing code, run the relevant package tests first, then the root checks before handing work back:

```sh
pnpm typecheck
pnpm test:run
pnpm build
```
