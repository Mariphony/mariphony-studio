# mariphony-studio

<p>
  <img src="https://img.shields.io/badge/release-v0.1.1-0F0F12?style=flat-square&labelColor=09090B&color=38BDF8" alt="v0.1.1" />
  <img src="https://img.shields.io/badge/cockpit-5%20Live%20Workspaces-0F0F12?style=flat-square&labelColor=09090B&color=10B981" alt="5 Live Workspaces" />
  <img src="https://img.shields.io/badge/stack-React%2019%20%C2%B7%20Three.js%20%C2%B7%20MapLibre-0F0F12?style=flat-square&labelColor=09090B&color=F59E0B" alt="React 19 Three.js MapLibre" />
  <img src="https://img.shields.io/badge/license-Apache--2.0-0F0F12?style=flat-square&labelColor=09090B&color=A1A1AA" alt="Apache-2.0" />
</p>

**Unified minimalist scientific instrument cockpit and Docker Compose orchestrator for the 8-repository Mariphony marine bioacoustics ecosystem.**

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/demo-tank-3d.gif" alt="3D Tank Calibrator, Particle Motion & Acidification Demo" width="100%" />
      <sub><strong>Physics (<code>:8000</code>)</strong> — 3D standing-wave cavity, <code>kr &lt; 1</code> motion, and pH absorption</sub>
    </td>
    <td width="50%">
      <img src="docs/assets/demo-twin-policy.gif" alt="Ocean Twin & Policy Slowdown Corridor Demo" width="100%" />
      <sub><strong>Ocean Twin (<code>:8003</code>) &amp; Policy (<code>:8004</code>)</strong> — Dark fleet, PCoD, Rulebook <code>2026.1</code>, EIA</sub>
    </td>
  </tr>
</table>

`mariphony-studio` unifies all five live Mariphony FastAPI microservices (`:8000`–`:8004`) inside one restrained `#09090B` dark instrument interface built with React 19, TypeScript, Three.js, MapLibre GL, Deck.gl, ECharts 6, and a 60fps Canvas spectrogram engine—with graceful local reference fallbacks whenever a backend is offline.

---

## Live Workspace Gallery

| Sound Vault (`:8001`) & AI Workbench (`:8002`) | Policy & Routing (`:8004`) |
| :---: | :---: |
| ![Sound Vault & AI Demo](docs/assets/demo-vault-ai.gif) | ![Policy & Routing](docs/assets/policy-routing.png) |

<details>
<summary><strong>Full-Resolution Static Screenshots (All 5 Workspaces)</strong></summary>

- ![3D Tank Calibrator](docs/assets/physics-tank-3d.png)
- ![Particle Motion](docs/assets/physics-particle-motion.png)
- ![Acidification](docs/assets/physics-acidification.png)
- ![Sound Vault Spectrogram](docs/assets/vault-spectrogram-atlas.png)
- ![AI Workbench](docs/assets/ai-workbench.png)
- ![Ocean Twin](docs/assets/twin-ocean-map.png)

</details>

---

## Quickstart

```bash
# Full ecosystem via Docker Compose
docker compose up --build

# Or local web cockpit (:5173)
cp .env.example .env && cd web && npm ci && npm run dev
```

---

## Scientific References

| Ecosystem Pillar | Reference |
| :--- | :--- |
| Ocean Sound EOV framework & unified workflow | Tyack, P., Akamatsu, T., Boebel, O., Chapuis, L., Debusschere, E., de Jong, C., Erbe, C., Evans, K., Gedamke, J., Gridley, T., Haralabus, G., Jenkins, R., Miksis-Olds, J., Sagen, H., Thomsen, F., Thomisch, K., & Urban, E. (2023). *Ocean Sound Essential Ocean Variable Implementation Plan*. IQOE / SCOR / POGO, Zenodo. https://doi.org/10.5281/zenodo.10067187 |
| Anthropocene ocean soundscape synthesis | Duarte, C. M., Chapuis, L., Collin, S. P., Costa, D. P., Devassy, R. P., Eguiluz, V. M., Erbe, C., Gordon, T. A. C., Halpern, B. S., Harding, H. R., Havlik, M. N., Meekan, M., Merchant, N. D., Miksis-Olds, J. L., Parsons, M., Predragovic, M., Radford, A. N., Radford, C. A., Simpson, S. D., Slabbekoorn, H., Staaterman, E., Van Opzeeland, I. C., Winderen, J., Zhang, X., & Juanes, F. (2021). The soundscape of the Anthropocene ocean. *Science*, 371(6529), eaba4658. https://doi.org/10.1126/science.aba4658 |

---

**Mariphony Ecosystem:** [`mariphony-spec`](https://github.com/Mariphony/mariphony-spec) · [`mariphony-physics`](https://github.com/Mariphony/mariphony-physics) · [`mariphony-vault`](https://github.com/Mariphony/mariphony-vault) · [`mariphony-ai`](https://github.com/Mariphony/mariphony-ai) · [`mariphony-twin`](https://github.com/Mariphony/mariphony-twin) · [`mariphony-policy`](https://github.com/Mariphony/mariphony-policy) · [`mariphony-hw`](https://github.com/Mariphony/mariphony-hw) · [**`mariphony-studio`**](https://github.com/Mariphony/mariphony-studio) · [Apache-2.0](LICENSE)
