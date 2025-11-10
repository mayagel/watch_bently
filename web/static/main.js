const state = {
  config: null,
  currentViewerId: null,
  viewerController: null,
  currentModelId: null,
};

const loadedResources = new Set();

const viewerSelect = document.getElementById("viewer-select");
const modelSelect = document.getElementById("model-select");
const viewerContainer = document.getElementById("viewer-container");
const loadingOverlay = document.getElementById("loading-overlay");
const metadataPanel = document.getElementById("model-metadata");
const helpLinksContainer = document.getElementById("help-links");

async function init() {
  try {
    setLoading(true, "Loading configuration…");
    const response = await fetch("/api/config");
    if (!response.ok) {
      throw new Error(`Failed to retrieve configuration (${response.status})`);
    }
    const config = await response.json();
    state.config = config;
    applyProjectMetadata(config);
    populateViewerOptions(config);
    populateModelOptions(config);

    viewerSelect.addEventListener("change", () => {
      refreshViewer().catch(handleError);
    });
    modelSelect.addEventListener("change", () => {
      refreshViewer({ keepViewer: true }).catch(handleError);
    });

    await refreshViewer();
  } catch (error) {
    handleError(error);
  } finally {
    setLoading(false);
  }
}

function applyProjectMetadata(config) {
  const title = document.getElementById("project-title");
  title.textContent = config.projectName ?? "3SM Web Viewer";
  helpLinksContainer.innerHTML = "";
  if (config.helpLinks) {
    Object.entries(config.helpLinks).forEach(([key, url]) => {
      if (!url) return;
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.textContent = formatHelpLinkLabel(key);
      helpLinksContainer.appendChild(anchor);
    });
  }
}

function formatHelpLinkLabel(key) {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/[-_]/g, " ")
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function populateViewerOptions(config) {
  viewerSelect.innerHTML = "";
  const viewerEntries = Object.entries(config.viewers || {});
  viewerEntries.forEach(([id, viewer]) => {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = viewer.label ?? id;
    viewerSelect.append(option);
  });
  const defaultViewer =
    config.defaultViewer && config.viewers?.[config.defaultViewer]
      ? config.defaultViewer
      : viewerEntries[0]?.[0];
  if (defaultViewer) {
    viewerSelect.value = defaultViewer;
    state.currentViewerId = defaultViewer;
    viewerSelect.disabled = false;
  }
}

function populateModelOptions(config) {
  modelSelect.innerHTML = "";
  (config.models || []).forEach((model) => {
    const option = document.createElement("option");
    option.value = model.id;
    option.textContent = model.title ?? model.id;
    option.dataset.availability = JSON.stringify(model.sources || {});
    modelSelect.append(option);
  });

  const defaultModel = selectDefaultModel(config);
  if (defaultModel) {
    modelSelect.value = defaultModel.id;
    state.currentModelId = defaultModel.id;
    modelSelect.disabled = false;
    updateMetadataPanel(defaultModel);
  }
}

function selectDefaultModel(config) {
  const models = config.models || [];
  if (models.length === 0) {
    return null;
  }
  const preferredViewer = state.currentViewerId;
  const availableForPreferred = models.find(
    (model) => model.sources?.[preferredViewer]?.available
  );
  return availableForPreferred ?? models[0];
}

async function refreshViewer(options = {}) {
  if (!state.config) return;
  const viewerId = options.keepViewer
    ? state.currentViewerId
    : viewerSelect.value;
  const modelId = modelSelect.value;
  const model = state.config.models.find((item) => item.id === modelId);
  if (!model) {
    throw new Error("Selected model not found in configuration.");
  }

  state.currentModelId = modelId;
  updateMetadataPanel(model);

  if (!options.keepViewer && viewerId !== state.currentViewerId) {
    await teardownViewer();
    state.currentViewerId = viewerId;
  }

  const source = model.sources?.[state.currentViewerId];
  if (!source) {
    throw new Error(
      `Model ${model.title} does not define a source for viewer ${state.currentViewerId}.`
    );
  }

  if (!source.available) {
    const viewerLabel =
      state.config.viewers?.[state.currentViewerId]?.label ||
      state.currentViewerId;
    throw new Error(
      `No asset available for ${viewerLabel}. Update your conversion outputs for model "${model.title}".`
    );
  }

  setLoading(true, `Loading ${model.title}…`);
  await ensureViewerController(state.currentViewerId);
  await state.viewerController.load(model, source);
  setLoading(false);
}

async function ensureViewerController(viewerId) {
  if (state.viewerController && state.viewerController.id === viewerId) {
    return;
  }

  if (state.viewerController) {
    await teardownViewer();
  }

  await loadViewerResources(viewerId);

  const factory = viewerFactories[viewerId];
  if (!factory) {
    throw new Error(`Viewer "${viewerId}" is not implemented.`);
  }
  state.viewerController = await factory(viewerContainer, state.config);
}

async function teardownViewer() {
  if (state.viewerController?.destroy) {
    try {
      await state.viewerController.destroy();
    } catch (error) {
      console.warn("Error during viewer teardown", error);
    }
  }
  state.viewerController = null;
  removeViewerChildren();
}

function removeViewerChildren() {
  Array.from(viewerContainer.children).forEach((child) => {
    if (child !== loadingOverlay) {
      viewerContainer.removeChild(child);
    }
  });
}

async function loadViewerResources(viewerId) {
  const bundle = state.config.staticBundles?.[viewerId];
  if (!bundle) return;
  const loaders = Object.values(bundle).map((url) => loadExternalResource(url));
  await Promise.all(loaders);
}

async function loadExternalResource(url) {
  if (!url || loadedResources.has(url)) {
    return;
  }
  if (url.endsWith(".css")) {
    await new Promise((resolve, reject) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = url;
      link.onload = resolve;
      link.onerror = () => reject(new Error(`Failed to load stylesheet ${url}`));
      document.head.appendChild(link);
    });
  } else {
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = url;
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Failed to load script ${url}`));
      document.head.appendChild(script);
    });
  }
  loadedResources.add(url);
}

function setLoading(isLoading, message) {
  if (isLoading) {
    loadingOverlay.classList.remove("hidden");
    loadingOverlay.textContent = message ?? "Loading…";
  } else {
    loadingOverlay.classList.add("hidden");
  }
}

function handleError(error) {
  console.error(error);
  setLoading(false);
  loadingOverlay.classList.remove("hidden");
  loadingOverlay.textContent =
    error?.message ??
    "Something went wrong while preparing the viewer. Check console for details.";
}

function updateMetadataPanel(model) {
  const sources = model.sources || {};
  const viewerEntries = Object.entries(state.config.viewers || {});

  metadataPanel.innerHTML = `
    <h2>${model.title ?? model.id}</h2>
    <dl>
      <dt>Original file</dt>
      <dd><code>${model.original ?? "N/A"}</code></dd>
      <dt>Viewer availability</dt>
      <dd class="availability">
        ${viewerEntries
          .map(([viewerId, viewer]) => {
            const source = sources[viewerId];
            const available = source?.available;
            const statusClass = available ? "available" : "missing";
            const label = viewer.label ?? viewerId;
            return `<span class="${statusClass}">${label}</span>`;
          })
          .join("")}
      </dd>
    </dl>
  `;
}

const viewerFactories = {
  threejs: async (container) => {
    await ensureThreePrerequisites();
    return createThreeViewer(container);
  },
  cesium: async (container, config) => {
    await ensureCesiumPrerequisites();
    return createCesiumViewer(container, config);
  },
};

async function ensureThreePrerequisites() {
  if (!window.THREE?.GLTFLoader) {
    throw new Error(
      "Three.js resources did not load correctly. Check network tab."
    );
  }
}

function createThreeViewer(container) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
  });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setClearColor(0x111827, 1);
  const canvas = renderer.domElement;
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 10_000);
  const controls = new THREE.OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = true;

  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
  directionalLight.position.set(100, 200, 300);
  scene.add(directionalLight);

  let animationFrame = null;
  let currentModel = null;

  function resize() {
    const { clientWidth, clientHeight } = container;
    camera.aspect = clientWidth / Math.max(clientHeight, 1);
    camera.updateProjectionMatrix();
    renderer.setSize(clientWidth, clientHeight, false);
  }

  function animate() {
    controls.update();
    renderer.render(scene, camera);
    animationFrame = requestAnimationFrame(animate);
  }

  function disposeCurrentModel() {
    if (!currentModel) return;
    scene.remove(currentModel);
    currentModel.traverse?.((child) => {
      if (child.isMesh) {
        child.geometry?.dispose?.();
        if (Array.isArray(child.material)) {
          child.material.forEach((material) => material.dispose?.());
        } else {
          child.material?.dispose?.();
        }
      }
    });
    currentModel = null;
  }

  window.addEventListener("resize", resize);
  resize();
  animate();

  return {
    id: "threejs",
    async load(model, source) {
      if (!source.uri) {
        throw new Error(
          `No glTF/GLB path configured for model "${model.title}".`
        );
      }
      const gltfLoader = new THREE.GLTFLoader();
      const url = ensureAbsolutePath(source.uri);
      const gltf = await new Promise((resolve, reject) => {
        gltfLoader.load(url, resolve, undefined, reject);
      });

      disposeCurrentModel();
      currentModel = gltf.scene;
      scene.add(currentModel);

      const box = new THREE.Box3().setFromObject(currentModel);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());

      const maxSize = Math.max(size.x, size.y, size.z);
      const fitHeightDistance =
        maxSize / (2 * Math.tan((Math.PI * camera.fov) / 360));
      const fitWidthDistance = fitHeightDistance / camera.aspect;
      const distance = Math.max(fitHeightDistance, fitWidthDistance) * 2.5;

      const direction = new THREE.Vector3(1, 1, 1).normalize();
      const position = center.clone().add(direction.multiplyScalar(distance));

      camera.position.copy(position);
      camera.near = distance / 100;
      camera.far = distance * 100;
      camera.updateProjectionMatrix();
      controls.target.copy(center);
      controls.update();
    },
    async destroy() {
      window.removeEventListener("resize", resize);
      disposeCurrentModel();
      cancelAnimationFrame(animationFrame);
      renderer.dispose();
      controls.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    },
  };
}

async function ensureCesiumPrerequisites() {
  if (!window.Cesium) {
    throw new Error(
      "CesiumJS resources did not load correctly. Check network tab."
    );
  }
}

function createCesiumViewer(container, config) {
  const host = document.createElement("div");
  host.className = "cesium-host";
  host.style.position = "absolute";
  host.style.inset = "0";
  container.appendChild(host);

  if (config.cesium?.ionAccessToken) {
    Cesium.Ion.defaultAccessToken = config.cesium.ionAccessToken;
  }

  const viewer = new Cesium.Viewer(host, {
    animation: false,
    timeline: false,
    baseLayerPicker: true,
    geocoder: false,
    homeButton: true,
    navigationHelpButton: true,
    sceneMode: Cesium.SceneMode.SCENE3D,
  });

  const primitiveCollection = viewer.scene.primitives;

  return {
    id: "cesium",
    async load(model, source) {
      primitiveCollection.removeAll();
      let tileset;
      if (source.ionAssetId) {
        tileset = await Cesium.Cesium3DTileset.fromIonAssetId(
          source.ionAssetId
        );
      } else if (source.uri) {
        const url = ensureAbsolutePath(source.uri);
        tileset = await Cesium.Cesium3DTileset.fromUrl(url);
      } else {
        throw new Error(
          `No Cesium source configured for model "${model.title}".`
        );
      }
      primitiveCollection.add(tileset);
      await viewer.zoomTo(tileset, new Cesium.HeadingPitchRange(0, -0.5, 0));
    },
    async destroy() {
      primitiveCollection.removeAll();
      viewer.destroy();
      if (host.parentElement === container) {
        container.removeChild(host);
      }
    },
  };
}

function ensureAbsolutePath(uri) {
  if (/^https?:\/\//i.test(uri)) {
    return uri;
  }
  if (uri.startsWith("/")) {
    return uri;
  }
  return `/${uri}`;
}

init();

