# mariphony-studio

<p>
  <img src="https://img.shields.io/badge/release-v0.2.0-0F0F12?style=flat-square&labelColor=09090B&color=38BDF8" alt="v0.2.0" /> [![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25317163.svg)](https://doi.org/10.5281/zenodo.25317163)
  <img src="https://img.shields.io/badge/cockpit-React%20%2B%20Three.js%20%2B%20MapLibre-0F0F12?style=flat-square&labelColor=09090B&color=F59E0B" alt="React + Three.js + MapLibre" />
  <img src="https://img.shields.io/badge/backends-5%20FastAPI%20Services%20(:8000--:8004)-0F0F12?style=flat-square&labelColor=09090B&color=10B981" alt="5 FastAPI Services" />
  <img src="https://img.shields.io/badge/license-Apache--2.0-0F0F12?style=flat-square&labelColor=09090B&color=A1A1AA" alt="Apache-2.0" />
</p>

**Unified minimalist `#09090B` scientific instrument cockpit and Docker Compose orchestrator for the Mariphony marine bioacoustics ecosystem.**

![Physics 3D Tank Calibrator and 2D Gaussian Beam Ray Tracer Demo](docs/assets/demo-tank-and-raytrace.gif)

`mariphony-studio` connects all five live Mariphony FastAPI microservices (`:8000`–`:8004`) into one distraction-free scientific workbench: 3D standing-wave tank calibration & 2D Gaussian-beam ray tracing (`physics`), Hybrid Millidecade Spectra (HMD) & `DEFENSE_SANITIZED` spectrogram tiling (`vault`), Temperature-Scaled MC-Dropout OOD uncertainty & 3-stem separation (`ai`), non-AIS dark-fleet MapLibre twin & Sobol PCoD sensitivity (`twin`), and NMFS (2024) v3.0 / Southall (2019) weighted compliance & whale-safe routing (`policy`).

---

## v0.2.0 Live Workspace Gallery

| Physics: 2D Gaussian Beam Ray Tracer (`:8000`) | Sound Vault: HMD Spectrum & Open Connectors (`:8001`) |
| :---: | :---: |
| ![2D Gaussian beam ray trace TL heatmap](docs/assets/physics-ray-trace.png) | ![Sound Vault HMD spectrum and public dataset connectors](docs/assets/vault-hmd-connectors.png) |

| AI Workbench: Calibrated OOD & 3-Stem Mixer (`:8002`) | Ocean Twin & Policy: Sobol `S_i`/`S_Ti` & NMFS 2024 (`:8003`–`:8004`) |
| :---: | :---: |
| ![AI Workbench calibrated probabilities and 3-stem mixer](docs/assets/ai-workbench.png) | ![Policy & Routing NMFS 2024 v3.0 compliance matrix](docs/assets/policy-routing.png) |

---

## Quickstart

Includes the **DOA / TDOA Localization** sub-view inside Physics Workspace (`:8000`) with polar bearing rose, 5-hydrophone `2σ` error ellipse, and 1-click Policy slowdown corridor preview (`:8004`).

```bash
# Full stack via Docker Compose (expects sibling Mariphony repos in parent dir)
docker compose up --build

# Or run the Vite frontend locally against live FastAPI services (:8000-:8004)
cd web && npm ci && npm run dev
```

---

## Scientific References & Citation

See [`CITATION.cff`](CITATION.cff) for machine-readable citation metadata (CFF 1.2.0).

- Tyack, P., et al. (2023). *Ocean Sound Essential Ocean Variable Implementation Plan*. IQOE / SCOR / POGO, Zenodo. https://doi.org/10.5281/zenodo.10067187
- Duarte, C. M., et al. (2021). The soundscape of the Anthropocene ocean. *Science*, 371(6529), eaba4658. https://doi.org/10.1126/science.aba4658
- Jensen, F. B., Kuperman, W. A., Porter, M. B., & Schmidt, H. (2011). *Computational Ocean Acoustics* (2nd ed.). Springer. https://doi.org/10.1007/978-1-4419-8678-8
- NOAA / NMFS (2024). *Technical Guidance for Assessing the Effects of Anthropogenic Sound on Marine Mammal Hearing (Version 3.0)*. NOAA Technical Memorandum NMFS-OPR-71.

---

**Mariphony Ecosystem:** [`mariphony-spec`](https://github.com/Mariphony/mariphony-spec) · [`mariphony-physics`](https://github.com/Mariphony/mariphony-physics) · [`mariphony-vault`](https://github.com/Mariphony/mariphony-vault) · [`mariphony-ai`](https://github.com/Mariphony/mariphony-ai) · [`mariphony-twin`](https://github.com/Mariphony/mariphony-twin) · [`mariphony-policy`](https://github.com/Mariphony/mariphony-policy) · [`mariphony-hw`](https://github.com/Mariphony/mariphony-hw) · [**`mariphony-studio`**](https://github.com/Mariphony/mariphony-studio) · [Apache-2.0](LICENSE)
