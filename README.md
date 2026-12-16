# mariphony-studio

**Unified minimalist scientific instrument cockpit and Docker Compose orchestrator for the 8-repository Mariphony marine bioacoustics ecosystem.**

Marine bioacoustics workflows are typically split across disconnected MATLAB scripts, desktop spectrogram tools, GIS clients, and static PDF reports. `mariphony-studio` unifies all five live Mariphony FastAPI microservices (`:8000`–`:8004`) inside one restrained `#09090B` dark instrument interface built with React 19, TypeScript, Three.js, MapLibre GL, Deck.gl, ECharts, and a 60fps Canvas spectrogram engine—with graceful local reference fallbacks whenever a backend is offline.

---

## Live Workspace Gallery

### 1. Physics Workbench (`mariphony-physics :8000`)
![3D Tank Calibrator showing standing-wave mid-depth slice and modal resonance spectrum](docs/assets/physics-tank-3d.png)

| Particle Motion (`kr < 1` Near-Field) | Ocean Acidification (`pH 8.1 vs 7.7`) |
| :---: | :---: |
| ![Particle Motion](docs/assets/physics-particle-motion.png) | ![Acidification](docs/assets/physics-acidification.png) |

### 2. Sound Vault (`mariphony-vault :8001`)
![60fps tiled spectrogram workspace with ice colormap and BIO.MYSTERY tagger](docs/assets/vault-spectrogram-atlas.png)

### 3. AI Workbench (`mariphony-ai :8002`)
![AI Workbench showing Gamma-Poisson posterior, ecoacoustic indices, and 3-stem mixer](docs/assets/ai-workbench.png)

### 4. Ocean Twin (`mariphony-twin :8003`)
![Ocean Twin MapLibre + Deck.gl dark fleet map and 20-year PCoD population trajectory](docs/assets/twin-ocean-map.png)

### 5. Policy & Routing (`mariphony-policy :8004`)
![Policy & Routing Multi-Taxa Compliance Matrix, Whale-Safe Slowdown Corridor, and Automated EIA Draft](docs/assets/policy-routing.png)

---

## Architecture

```mermaid
flowchart TB
    UI["mariphony-studio/web (:5173)<br/>React 19 · Three.js · MapLibre GL · Deck.gl · ECharts · Canvas"]
    PHY["mariphony-physics (:8000)<br/>Seawater · Particle Motion · Tank Modes"]
    VLT["mariphony-vault (:8001)<br/>Zarr/STAC · Tiles · Defense Scrubber"]
    AI["mariphony-ai (:8002)<br/>SSL Inference · 3-Stem · Density · Weather"]
    TWN["mariphony-twin (:8003)<br/>Dark Fleet · Emerging Noise · PCoD · Food Web"]
    PLC["mariphony-policy (:8004)<br/>Rulebook 2026.1 · Slowdown Routing · EIA"]

    UI <--> PHY & VLT & AI & TWN & PLC
```

---

## Quickstart

### Local Development
```bash
cp .env.example .env
cd web
npm ci
npm run dev
```
Open `http://127.0.0.1:5173`. Top-bar status indicators (`PHY`, `VLT`, `AI`, `TWN`, `PLC`) light up emerald as each FastAPI service comes online.

### Full Ecosystem via Docker Compose
```bash
docker compose up --build
```

### Quality Checks
```bash
cd web
npm run typecheck
npm run lint
npm run build
```

---

## Scientific References

| Ecosystem Pillar | Reference |
| :--- | :--- |
| Ocean Sound EOV framework & unified workflow | Tyack, P., Akamatsu, T., Boebel, O., Chapuis, L., Debusschere, E., de Jong, C., Erbe, C., Evans, K., Gedamke, J., Gridley, T., Haralabus, G., Jenkins, R., Miksis-Olds, J., Sagen, H., Thomsen, F., Thomisch, K., & Urban, E. (2023). *Ocean Sound Essential Ocean Variable Implementation Plan*. IQOE / SCOR / POGO, Zenodo. https://doi.org/10.5281/zenodo.10067187 |
| Anthropocene ocean soundscape synthesis | Duarte, C. M., Chapuis, L., Collin, S. P., Costa, D. P., Devassy, R. P., Eguiluz, V. M., Erbe, C., Gordon, T. A. C., Halpern, B. S., Harding, H. R., Havlik, M. N., Meekan, M., Merchant, N. D., Miksis-Olds, J. L., Parsons, M., Predragovic, M., Radford, A. N., Radford, C. A., Simpson, S. D., Slabbekoorn, H., Staaterman, E., Van Opzeeland, I. C., Winderen, J., Zhang, X., & Juanes, F. (2021). The soundscape of the Anthropocene ocean. *Science*, 371(6529), eaba4658. https://doi.org/10.1126/science.aba4658 |

---

## Mariphony Ecosystem

| Repository | Role | Service Port |
| :--- | :--- | :--- |
| [**mariphony-spec**](https://github.com/Mariphony/mariphony-spec) | Universal Ocean Sound EOV schemas, ontology, CLI | Library / CLI |
| [**mariphony-physics**](https://github.com/Mariphony/mariphony-physics) | Seawater absorption, particle motion, lab tank calibrator | `:8000` |
| [**mariphony-vault**](https://github.com/Mariphony/mariphony-vault) | Zarr/STAC archive, defense acoustic scrubber, mystery atlas | `:8001` |
| [**mariphony-ai**](https://github.com/Mariphony/mariphony-ai) | Physics-informed SSL model, 3-stem separator, density, ONNX | `:8002` |
| [**mariphony-twin**](https://github.com/Mariphony/mariphony-twin) | Non-AIS dark fleet, emerging noise, PCoD, food-web cascades | `:8003` |
| [**mariphony-policy**](https://github.com/Mariphony/mariphony-policy) | Multi-taxa rulebook, whale-safe routing, EIA reports, reef restoration | `:8004` |
| [**mariphony-hw**](https://github.com/Mariphony/mariphony-hw) | Parametric CAD, JFET AFE electronics, C11 firmware, HIL tools | Hardware / C11 |
| [**mariphony-studio**](https://github.com/Mariphony/mariphony-studio) | Unified 5-workspace scientific cockpit & Docker orchestrator | `:5173` |

## License

Licensed under the [Apache License 2.0](LICENSE).
