import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_DIR = path.resolve(__dirname, "..");
const RAW_DATA_DIR = path.join(BASE_DIR, "3sm_data");
const CONVERTED_DATA_DIR = path.join(BASE_DIR, "converted");
const OUTPUT_PATH = path.join(BASE_DIR, "frontend", "public", "config.json");

const VIEWERS = {
  threejs: {
    label: "Three.js (glTF/GLB)",
    description:
      "Render meshes that were converted to the glTF/GLB format. Place the converted file under the path configured in each model's `sources['threejs']['uri']` value.",
  },
  cesium: {
    label: "CesiumJS (3D Tiles)",
    description:
      "Render 3D Tiles tilesets produced from the 3SM model. You can either host the tileset locally (configure `uri`) or point to an asset uploaded to Cesium ion (configure `ionAssetId`).",
  },
};

const DEFAULT_VIEWER = "threejs";

const CESIUM = {
  ionAccessToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJqdGkiOiI0YjljZmUxMi0yM2VmLTQyZDctYjM0OS1mYTM0MWMyMTc1YjEiLCJpZCI6MzU4ODU2LCJpYXQiOjE3NjI3NjMyNTN9.xLnyuhrGD_z2JbgrUrcMH-tLeCb-NqvAkbwhIG3jAEw",
};

const STATIC_CONFIG = {
  bundles: {
    threejs: {
      three: "https://unpkg.com/three@0.158.0/build/three.min.js",
      gltfLoader:
        "https://unpkg.com/three@0.158.0/examples/js/loaders/GLTFLoader.js",
      orbitControls:
        "https://unpkg.com/three@0.158.0/examples/js/controls/OrbitControls.js",
    },
    cesium: {
      script:
        "https://cesium.com/downloads/cesiumjs/releases/1.115/Build/Cesium/Cesium.js",
      styles:
        "https://cesium.com/downloads/cesiumjs/releases/1.115/Build/Cesium/Widgets/widgets.css",
    },
  },
};

const APP_SETTINGS = {
  projectName: "3SM Web Viewer",
  helpLinks: {
    threejsConversion:
      "https://cesium.com/blog/2020/10/12/reality-capture-to-3d-tiles/",
    cesiumTiles: "https://cesium.com/learn/3d-tiles/",
  },
};

function slugify(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "model";
}

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

function relativeToBase(targetPath) {
  const relative = path.relative(BASE_DIR, targetPath);
  if (!relative || relative.includes("..")) {
    return targetPath.replace(/\\/g, "/");
  }
  return relative.replace(/\\/g, "/");
}

async function discover3smFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = await discover3smFiles(entryPath);
      files.push(...nested);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".3sm")) {
      files.push(entryPath);
    }
  }

  return files;
}

async function discoverModels() {
  if (!(await pathExists(RAW_DATA_DIR))) {
    return [];
  }

  const meshPaths = await discover3smFiles(RAW_DATA_DIR);
  meshPaths.sort((a, b) => a.localeCompare(b));

  const models = [];

  for (const meshPath of meshPaths) {
    const basename = path.basename(meshPath, path.extname(meshPath));
    const slug = slugify(basename);
    const convertedFolder = path.join(CONVERTED_DATA_DIR, slug);

    const threeUri = relativeToBase(path.join(convertedFolder, "scene.glb"));
    const tilesetUri = relativeToBase(path.join(convertedFolder, "tileset.json"));

    const model = {
      id: slug,
      title: basename,
      original: relativeToBase(meshPath),
      sources: {
        threejs: {
          type: "file",
          uri: threeUri,
        },
        cesium: {
          type: "tileset",
          uri: tilesetUri,
          ionAssetId: null,
        },
      },
    };

    model.sources.threejs.available = await pathExists(
      path.join(BASE_DIR, model.sources.threejs.uri)
    );
    model.sources.cesium.available = await pathExists(
      path.join(BASE_DIR, model.sources.cesium.uri)
    );

    models.push(model);
  }

  return models;
}

async function buildRuntimeConfig() {
  const models = await discoverModels();
  return {
    projectName: APP_SETTINGS.projectName,
    defaultViewer: DEFAULT_VIEWER,
    viewers: VIEWERS,
    models,
    cesium: {
      ...CESIUM,
      tilesetRoot: relativeToBase(CONVERTED_DATA_DIR),
    },
    staticBundles: STATIC_CONFIG.bundles,
    helpLinks: APP_SETTINGS.helpLinks,
  };
}

async function writeConfigFile(config) {
  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(config, null, 2), "utf8");
  console.log(`Generated config at ${relativeToBase(OUTPUT_PATH)}`);
}

async function main() {
  const config = await buildRuntimeConfig();
  await writeConfigFile(config);
}

main().catch((error) => {
  console.error("Failed to generate config:", error);
  process.exitCode = 1;
});


