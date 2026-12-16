# mariphony-studio

Unified minimalist scientific instrument cockpit and Docker orchestrator for
the Mariphony ocean-acoustics ecosystem. One shell, five workspaces, one
design system. No Tailwind, no icon libraries, no emojis, no gradients.

## Workspaces

| Workspace | Service | What it does |
| --- | --- | --- |
| **Physics** | `mariphony-physics` · `:8000` | Tank Artifact Calibrator (3D Three.js cavity field + resonance spectrum), Particle Motion near/far-field plot, Acidification absorption delta. |
| **Sound Vault** | `mariphony-vault` · `:8001` | 60fps tiled Canvas spectrogram with pan/zoom, ice/magma colormaps, crosshair readout, drag-to-tag `BIO.MYSTERY.*` boxes with visual/eDNA links, and a Defense Sanitizer A/B or diff view with Web Audio playback. |
| **AI Workbench** | `mariphony-ai` · `:8002` | Three-stem source-separation mixer (biophony, geophony, anthrophony), ecoacoustic index table with shrimp/vessel bias flags, Gamma–Poisson population density with 95 % credible interval, and Wenz/Nystuen acoustic meteorology. |
| **Ocean Twin** | `mariphony-twin` · `:8003` | MapLibre GL + Deck.gl dark ocean map: AIS vs non-AIS small-vessel heatmaps, deep-sea mining and floating offshore wind footprints, multi-stressor pressure layers, and a 20-year PCoD trajectory. |
| **Policy & Routing** | `mariphony-policy` · `:8004` | Multi-taxa pressure + particle-motion compliance matrix, live whale-safe slowdown corridor preview, and one-click Markdown/HTML EIA preview and download. |

Every workspace handles an offline backend. The header shows a live/offline
dot for each port (`PHY`, `VLT`, `AI`, `TWN`, `PLC`, 8000–8004). An offline
service shows a minimal retry banner; Physics panels show a retry state.
Vault, AI, Twin, and Policy switch to clearly labelled reference data or
built-in models so the instrument stays usable.

## Architecture

```
docker-compose.yml        orchestrates physics, vault, ai, twin, policy, studio
.env.example              VITE_* service URLs
web/                      Vite + React 19 + TypeScript + modular CSS
  src/App.tsx             44px top bar, underline tabs, service health cluster
  src/index.css           complete design system (single stylesheet)
  src/lib/
    services.ts           service registry + env URLs
    api.ts                fetch helpers + health probe
    chart.ts              shared ECharts theme
    spectro.ts            colormaps, tile builder, reference spectrogram
    audio.ts              FFT/STFT, notch filter, stem + sanitizer synthesis
    analytics.ts          ecoacoustic indices, density posterior, meteorology, PCoD
    geo.ts                inline dark basemap, vessel data, stressor zones, corridor
    policy.ts             compliance screening + EIA Markdown/HTML
  src/components/
    WorkspaceShared.tsx   Readout, Panel, Param, Seg, Tag, ServiceBanner, states
    Chart.tsx             ECharts core registration
    SpectrogramCanvas.tsx tiled 60fps canvas viewport
    OceanMap.tsx          MapLibre GL + Deck.gl MapboxOverlay host
    TankScene.tsx         Three.js tank slice
    physics/               Tank Calibrator, Particle Motion, Acidification
    vault/                 Sanitizer A/B view
    workspaces/            the five top-level workspaces
```

### Design system

- Surfaces: `#09090B` canvas, `#0F0F12` rail/panels, `#141418` raised
  controls, hairline `1px solid rgba(255, 255, 255, 0.08)` borders, 6px max
  radius. No gradients, glows, blur, drop shadows, or chart animations
  (`animation: false`).
- Type: Inter for labels; JetBrains Mono with `tabular-nums` for every
  readout; 11px uppercase micro-labels with `0.06em` tracking.
- Data accents: `#38BDF8` pressure / AIS, `#F59E0B` particle motion /
  non-AIS / caution, `#F43F5E` critical risk and alerts, `#10B981` only for
  live health dots.
- Shell: full-viewport `h-screen overflow-hidden`, 44px top bar with
  `MARIPHONY STUDIO` wordmark, centered underline workspace tabs, service
  status cluster on the right, 300px scrollable left rail, and a stage with
  24px padding.

## Quick start

### Local development

Prerequisites: Node.js 24+, Python 3.11+ with `uv`, and sibling checkouts
`mariphony-physics`, `mariphony-vault`, `mariphony-ai`, `mariphony-twin`,
`mariphony-policy` beside `mariphony-studio`.

```bash
cp .env.example .env
cd web
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Vite reads `.env` from the studio root.

Start the backends you need from their own repositories:

```bash
# physics (:8000)
uv run --project ../mariphony-physics --extra api \
  uvicorn api.main:app --host 127.0.0.1 --port 8000 --app-dir ../mariphony-physics

# vault (:8001)
MARIPHONY_VAULT_DATA_DIR=../mariphony-vault/data \
  uv run --project ../mariphony-vault \
  uvicorn api.main:app --host 127.0.0.1 --port 8001 --app-dir ../mariphony-vault

# ai (:8002) — starts without weights and reports inference_ready: false
uv run --project ../mariphony-ai \
  uvicorn api.main:app --host 127.0.0.1 --port 8002 --app-dir ../mariphony-ai
```

The studio works with no backends running. Physics is the only workspace
that requires its API for computed results; the others use the API when
available and otherwise use labelled reference data or built-in models.

### Docker Compose

From the studio root with sibling repositories next to it:

```bash
cp .env.example .env
docker compose up --build
```

The `studio` container serves the Vite dev server on `:5173`. The Python
services run in the `uv` image with the parent directory mounted at
`/workspace`; each service syncs into its own `/opt/venv`. `vault` mounts a
named volume for its catalog. If `mariphony-twin/api/main.py` or
`mariphony-policy/api/main.py` is not present yet, that container stays idle
on its port and the studio shows the offline state. The browser reaches the
services through the host URLs in `.env`, so keep `127.0.0.1` defaults when
running Docker Desktop locally.

### Environment

| Variable | Default | Consumer |
| --- | --- | --- |
| `VITE_PHYSICS_URL` | `http://127.0.0.1:8000` | Physics workspace |
| `VITE_VAULT_URL` | `http://127.0.0.1:8001` | Sound Vault workspace |
| `VITE_AI_URL` | `http://127.0.0.1:8002` | AI Workbench health + inference readiness |
| `VITE_TWIN_URL` | `http://127.0.0.1:8003` | Ocean Twin health |
| `VITE_POLICY_URL` | `http://127.0.0.1:8004` | Policy & Routing health |

CORS on the Python services defaults to `http://localhost:5173` and
`http://127.0.0.1:5173`.

## API integration notes

- **Physics**: `/v1/tank/modes`, `/v1/particle-motion/field`,
  `/v1/seawater/absorption` via `POST` with debounced, cancellable requests.
- **Vault**: reads the recording catalog, requests spectrogram tiles for the
  visible time/frequency window, previews notch sanitization, and creates or
  lists mystery annotations. Vault tiles are downsampled PSD views; the
  sanitizer preview returns at most ~1024 samples per channel, so its audio
  playback is a low-rate monitor, not a master.
- **Vault reference tile**: when the catalog is empty, the spectrogram uses
  a deterministic synthetic 60 s shelf tile (shipping tonals, humpback-like
  sweeps, fish chorus, snapping shrimp). Tags created on the reference tile
  are session-local drafts because `BIO.MYSTERY.*` annotations require a
  registered recording.
- **AI**: calls `GET /health` and `POST /v1/inference/annotations` on `mariphony-ai` (`:8002`) when model weights are configured (`MARIPHONY_AI_CHECKPOINT`), displaying explicit `LIVE API` vs `LOCAL MODEL` provenance badges. The mixer stems, ecoacoustic index table, Gamma-Poisson density posterior, and meteorology controls run deterministic client models that mirror `mariphony-ai`.
- **Twin**: calls `/v1/vessels/non-ais-gap`, `/v1/sources/footprint`, `/v1/ecology/pcod`, and `/v1/ecology/multi-stressor-cascade` on `mariphony-twin` (`:8003`) when online, with local Scotian Shelf fallback when offline.
- **Policy**: calls `/v1/thresholds/evaluate`, `/v1/maritime/slowdown-corridor`, `/v1/eia/generate`, and `/v1/restoration/plan-and-track` on `mariphony-policy` (`:8004`) when online, with Ross `60 log10` and particle-acceleration screening fallback when offline. Every generated EIA retains an explicit expert-review caveat.

## Checks

```bash
cd web
npm run typecheck   # tsc --noEmit for app and node configs
npx oxlint          # zero warnings, zero errors
npm run build       # production Vite build
```

CI runs the same three steps on every push and pull request
(`.github/workflows/ci.yml`).

## Licence

Apache-2.0. See [LICENSE](LICENSE).
