# 3SM Web Viewer

This project now ships as a pure React/Vite application that discovers Bentley `.3sm` reality mesh datasets locally and renders the converted assets in the browser. Python/Flask is no longer required for serving configuration or the UI.

- **Three.js** renders meshes converted to `glTF`/`GLB`.
- **CesiumJS** renders meshes converted to 3D Tiles (local tileset or Cesium ion asset ID).
- The runtime configuration is generated from the filesystem by a Node script and served as `frontend/public/config.json`.

---

## Project Layout

- `3sm_data/` – source `.3sm` files in any nested folder structure (auto-discovered).
- `converted/<model-id>/scene.glb` – glTF/GLB output detected by the Three.js viewer.
- `converted/<model-id>/tileset.json` – Cesium 3D Tiles root (or supply an ion `assetId` in the generated config).
- `scripts/generate-config.mjs` – scans the filesystem and rebuilds `config.json` for the React app.
- `frontend/` – Vite + React client. Build or run the dev server from here.
- `app.py`, `config.py`, `web/` – legacy Flask implementation (kept for reference but no longer required).

> ℹ️ Model discovery now recurses through the entire `3sm_data/` tree, so `.3sm` files stored inside project folders such as `3sm_data/<Project>/A-1234.3sm` are picked up automatically.

---

## Setup

```powershell
cd frontend
npm install
```

Every time you add or remove `.3sm` files, regenerate the runtime configuration:

```powershell
npm run generate-config
```

The `generate-config` script also runs automatically before `npm run dev`, `npm run build`, and `npm run preview`.

---

## Development

```powershell
cd frontend
npm run dev
```

Open the URL printed by Vite (typically <http://localhost:5173>). The React app fetches `config.json` from `frontend/public/`, showing the available viewers, detected models, and their conversion status.

---

## Production Build

```powershell
cd frontend
npm run build
```

The build artefacts are emitted to `frontend/dist/`. You can deploy that folder to any static host.

---

## Converting `.3sm` Meshes

### Option A – glTF/GLB (Three.js)
1. Export the mesh to `scene.glb` (Cesium ion, ContextCapture, etc.).
2. Place it at `converted/<model-slug>/scene.glb`. The `<model-slug>` is generated from the `.3sm` filename (see the metadata panel or `config.json`).
3. Run `npm run generate-config` and reload the app. The Three.js availability badge turns green once detected.

### Option B – 3D Tiles (CesiumJS)
1. Publish to 3D Tiles (Cesium ion, Bentley Reality Converter, ContextCapture).
2. For local hosting, copy `tileset.json` and the associated `*.b3dm` hierarchy to `converted/<model-slug>/`.
3. For Cesium ion, set the `ionAssetId` in `frontend/public/config.json` (or extend the generator script) and provide an `ionAccessToken` if required.

Mix and match outputs as needed – you can keep local glTF alongside an ion-hosted tileset.

---

## Legacy Python Server

The previous Flask backend is no longer part of the default workflow. The files remain in the repository for historical reference; feel free to remove them if you do not need them.

---

## Troubleshooting

- **Viewer shows “No asset available”** – Ensure `converted/<model-slug>/scene.glb` or `tileset.json` exists, then regenerate the config.
- **CesiumJS refuses to load** – Provide a valid `ionAccessToken` for ion-hosted assets or serve the 3D Tiles locally.
- **External resources fail to load** – The app pulls Three.js and Cesium from CDN URLs defined in `config.json`. Check network access or adjust the bundle URLs in `scripts/generate-config.mjs`.

