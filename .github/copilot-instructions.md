# Engineering rules for AI agents: mariphony-studio

Mariphony Studio is the unified scientific instrument cockpit and Docker
orchestrator for the Mariphony ecosystem. The frontend lives in `web/`. It is
a Vite + React + TypeScript single-page app with hand-written CSS and no
component or icon libraries beyond the instrument controls listed below.

## Non-negotiable rules

1. Keep the visual system identical to `mariphony-physics/web`. Surfaces:
   `#09090B` canvas, `#0F0F12` rail and panels, `#141418` raised controls,
   hairline `1px solid rgba(255, 255, 255, 0.08)` borders, 6px maximum radius.
   No gradients, glows, blur, drop shadows, emojis, or chart animations.
2. Use accents for data only: `#38BDF8` pressure / AIS, `#F59E0B` particle
   motion / non-AIS / caution, `#F43F5E` critical risk and alerts, `#10B981`
   only for live service health dots. Do not add new colors.
3. Typography: Inter for labels. JetBrains Mono with
   `font-variant-numeric: tabular-nums` for every numeric readout, axis tick,
   and table value. Section micro-labels are 11px uppercase with `0.06em`
   tracking.
4. Do not add Tailwind, a CSS-in-JS runtime, an icon package, a UI kit, or a
   chart library beyond Apache ECharts. Shared controls live in
   `src/components/ui/slider.tsx` and `src/components/WorkspaceShared.tsx`
   (`Readout`, `Panel`, `Param`, `Seg`, `Tag`, `ServiceBanner`,
   `LoadingState`, `ErrorState`). Reuse them.
5. All ECharts charts spread `baseOption()` from `src/lib/chart.ts`, keep
   `animation: false`, a transparent background, `rgba(255,255,255,0.06)`
   gridlines, and 1.5px series lines. Register only the chart and component
   modules you use in `src/components/Chart.tsx`.
6. Every workspace must handle an offline backend. Pass `online` and
   `onProbe` from `App.tsx` and render `ServiceBanner` with a Retry button.
   Physics panels show `ErrorState` when calculations fail. Vault, AI, Twin,
   and Policy fall back to labelled reference data or built-in models and must
   say so in the UI; never show reference output as live API data.
7. Service endpoints come from Vite env variables read in
   `src/lib/services.ts`: `VITE_PHYSICS_URL`, `VITE_VAULT_URL`,
   `VITE_AI_URL`, `VITE_TWIN_URL`, `VITE_POLICY_URL`. Defaults are
   `http://127.0.0.1:8000` through `8004`. Never hard-code a different URL in
   a component. `vite.config.ts` sets `envDir: '..'`, so the studio root
   `.env` is the single config file.
8. Keep the five top-level workspaces and their lazy-loaded modules in
   `App.tsx`. Do not merge them into one component.
9. Types are strict (`noUnusedLocals`, `noUnusedParameters`,
   `erasableSyntaxOnly`, `verbatimModuleSyntax`). Use `import type` for types.
   Run these checks before you finish:
   - `npm run typecheck`
   - `npx oxlint`
   - `npm run build`
   All three must exit 0 with no warnings.

## Workspace contracts

- **Physics** (`components/workspaces/PhysicsWorkspace.tsx`): sub-tabs for
  Tank Calibrator, Particle Motion, and Acidification. Calls the Physics API
  endpoints `POST /v1/tank/modes`, `POST /v1/particle-motion/field`, and
  `POST /v1/seawater/absorption` through `useDebouncedRequest`.
- **Sound Vault** (`components/workspaces/SoundVault.tsx`): a tiled HTML5
  Canvas spectrogram (`SpectrogramCanvas.tsx`, pan/zoom, ice and magma
  colormaps, crosshair readout, time-frequency tag box) and a Defense
  Sanitizer A/B view (`components/vault/SanitizerPanel.tsx`). Real Vault
  calls: `GET /v1/recordings`, `GET /v1/recordings/{id}/spectrogram`,
  `POST /v1/recordings/{id}/sanitize`, `GET/POST /v1/mystery-annotations`.
  Mystery codes must be registered ontology codes (`BIO.MYSTERY.*`); the
  current valid codes are listed in `MYSTERY_CODES`. The synthetic 60 s
  shelf tile is the reference source when the catalog is empty. Reference
  tags stay local drafts. Real annotations use `annotator_type:
  "human_expert"`.
- **AI Workbench** (`components/workspaces/AiWorkbench.tsx`): three-stem
  Web Audio mixer (biophony, geophony, anthrophony), ecoacoustic index table
  with shrimp/vessel bias flags, Gamma-Poisson density posterior, and
  Wenz/Nystuen acoustic meteorology. Index math in `src/lib/analytics.ts`
  mirrors `mariphony-ai/src/mariphony_ai/analytics/indices.py`; keep them in
  sync. The rain calibration is explicitly a demo fit and must stay labelled
  as such. Calls `GET /health` and `POST /v1/inference/annotations` when weights are loaded.
- **Ocean Twin** (`components/workspaces/OceanTwin.tsx`): MapLibre GL with
  an inline dark basemap (`src/lib/geo.ts`) and Deck.gl overlays. Wires `:8003`
  (`/v1/vessels/non-ais-gap`, `/v1/sources/footprint`, `/v1/ecology/pcod`,
  `/v1/ecology/multi-stressor-cascade`) with explicit `ProvenanceBadge` and local fallback.
- **Policy & Routing** (`components/workspaces/PolicyRouting.tsx`):
  compliance matrix, slowdown corridor map, Markdown/HTML EIA export, and Reef
  Restoration & BACI sub-view. Wires `:8004` (`/v1/thresholds/evaluate`,
  `/v1/maritime/slowdown-corridor`, `/v1/eia/generate`, `/v1/restoration/plan-and-track`)
  with local Ross `60 log10` + particle-acceleration screening fallback when offline.
  Every generated EIA must keep the draft/expert-review limitation text.

## Docker

`docker-compose.yml` at the repository root expects sibling checkouts one
level up (`../mariphony-physics`, `../mariphony-vault`, `../mariphony-ai`,
`../mariphony-twin`, `../mariphony-policy`). Each Python service runs in the
`uv` image, mounts `..`, and syncs its own project into `/opt/venv`. Do not
add build steps that assume the sibling source lives inside this repository.
The `studio` service exposes port 5173 and reads the `VITE_*` env variables
from the shell or `.env`.

## Dependencies and bundle

Add an npm package only when a workspace requirement cannot be met with the
existing stack. Three.js / React Three Fiber, ECharts, MapLibre GL, Deck.gl,
and Radix Slider are the allowed rendering dependencies. Keep workspaces
lazy-loaded so MapLibre/Deck.gl and Three.js stay in separate chunks.
