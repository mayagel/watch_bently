from __future__ import annotations

import json
from pathlib import Path

from flask import Flask, jsonify, send_from_directory

import config

app = Flask(__name__, static_folder="web", static_url_path="")


def _resolve_path(uri: str | None) -> Path | None:
    if not uri:
        return None
    path = Path(uri)
    if not path.is_absolute():
        path = config.BASE_DIR / path
    return path


def _is_file_available(source: dict) -> bool:
    uri_path = _resolve_path(source.get("uri"))
    if uri_path and uri_path.exists():
        return True
    ion_asset_id = source.get("ionAssetId")
    if ion_asset_id is not None and ion_asset_id != "":
        return True
    return False


def _serialise_models() -> list[dict]:
    models = []
    for model in config.MODELS:
        sources = {}
        for viewer_id, source in model.get("sources", {}).items():
            sources[viewer_id] = {
                **source,
                "available": _is_file_available(source),
            }
        models.append(
            {
                "id": model["id"],
                "title": model["title"],
                "original": model.get("original"),
                "sources": sources,
            }
        )
    return models


def build_runtime_config() -> dict:
    return {
        "projectName": config.APP_SETTINGS.get("projectName"),
        "defaultViewer": config.DEFAULT_VIEWER,
        "viewers": config.VIEWERS,
        "models": _serialise_models(),
        "cesium": {
            **config.CESIUM,
            "tilesetRoot": str(config.CONVERTED_DATA_DIR.relative_to(config.BASE_DIR).as_posix()),
        },
        "staticBundles": config.STATIC_CONFIG.get("bundles", {}),
        "helpLinks": config.APP_SETTINGS.get("helpLinks", {}),
    }


@app.get("/api/config")
def runtime_config():
    return jsonify(build_runtime_config())


@app.get("/")
def root():
    return app.send_static_file("index.html")


@app.get("/converted/<path:filename>")
def converted_files(filename: str):
    return send_from_directory(config.CONVERTED_DATA_DIR, filename)


def main() -> None:
    port = 8000
    app.run(host="0.0.0.0", port=port, debug=True)


if __name__ == "__main__":
    main()

