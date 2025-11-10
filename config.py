from __future__ import annotations

import re
from pathlib import Path

# Base folders
BASE_DIR = Path(__file__).resolve().parent
RAW_DATA_DIR = BASE_DIR / "3sm_data"
CONVERTED_DATA_DIR = BASE_DIR / "converted"
STATIC_DIR = BASE_DIR / "web"

# -----------------------------------------------------------------------------
# Viewer catalogue
# -----------------------------------------------------------------------------
VIEWERS = {
    "threejs": {
        "label": "Three.js (glTF/GLB)",
        "description": (
            "Render meshes that were converted to the glTF/GLB format. "
            "Place the converted file under the path configured in each model's "
            "`sources['threejs']['uri']` value."
        ),
    },
    "cesium": {
        "label": "CesiumJS (3D Tiles)",
        "description": (
            "Render 3D Tiles tilesets produced from the 3SM model. "
            "You can either host the tileset locally (configure `uri`) or point "
            "to an asset uploaded to Cesium ion (configure `ionAssetId`)."
        ),
    },
}

DEFAULT_VIEWER = "threejs"

# -----------------------------------------------------------------------------
# Model discovery helpers
# -----------------------------------------------------------------------------
def _slugify(value: str) -> str:
    """Generate a URL friendly identifier."""
    value = value.strip().lower()
    # Replace any sequence of non alphanumeric characters with hyphen
    value = re.sub(r"[^a-z0-9]+", "-", value)
    return value.strip("-") or "model"


def _relative_to_base(path: Path) -> str:
    """Return a path relative to the project root."""
    try:
        return str(path.relative_to(BASE_DIR).as_posix())
    except ValueError:
        return str(path.resolve().as_posix())


def _discover_models() -> list[dict]:
    """Create a baseline MODELS collection from available 3SM files."""
    models: list[dict] = []
    if not RAW_DATA_DIR.exists():
        return models

    for mesh_path in sorted(RAW_DATA_DIR.glob("*.3sm")):
        slug = _slugify(mesh_path.stem)
        converted_folder = CONVERTED_DATA_DIR / slug
        models.append(
            {
                "id": slug,
                "title": mesh_path.stem,
                "original": _relative_to_base(mesh_path),
                "sources": {
                    # Default glTF location (place converted asset here)
                    "threejs": {
                        "type": "file",
                        "uri": _relative_to_base(converted_folder / "scene.glb"),
                    },
                    # Default Cesium tileset location (place tileset.json root here)
                    "cesium": {
                        "type": "tileset",
                        "uri": _relative_to_base(converted_folder / "tileset.json"),
                        "ionAssetId": None,
                    },
                },
            }
        )
    return models


MODELS = _discover_models()

# -----------------------------------------------------------------------------
# Cesium ion settings (optional)
# -----------------------------------------------------------------------------
CESIUM = {
    "ionAccessToken": "",
}

# -----------------------------------------------------------------------------
# Static asset configuration
# -----------------------------------------------------------------------------
STATIC_CONFIG = {
    "bundles": {
        "threejs": {
            "three": "https://unpkg.com/three@0.158.0/build/three.min.js",
            "gltfLoader": "https://unpkg.com/three@0.158.0/examples/js/loaders/GLTFLoader.js",
            "orbitControls": "https://unpkg.com/three@0.158.0/examples/js/controls/OrbitControls.js",
        },
        "cesium": {
            "script": "https://cesium.com/downloads/cesiumjs/releases/1.115/Build/Cesium/Cesium.js",
            "styles": "https://cesium.com/downloads/cesiumjs/releases/1.115/Build/Cesium/Widgets/widgets.css",
        },
    }
}

# -----------------------------------------------------------------------------
# Utility options exposed to the front end
# -----------------------------------------------------------------------------
APP_SETTINGS = {
    "projectName": "3SM Web Viewer",
    "helpLinks": {
        "threejsConversion": "https://cesium.com/blog/2020/10/12/reality-capture-to-3d-tiles/",
        "cesiumTiles": "https://cesium.com/learn/3d-tiles/",
    },
}

