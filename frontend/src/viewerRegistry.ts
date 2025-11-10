import type { ModelEntry, ModelSource, RuntimeConfig, ViewerId } from "./types";

export interface ViewerController {
  id: ViewerId;
  load(model: ModelEntry, source: ModelSource): Promise<void>;
  destroy?(): Promise<void> | void;
}

type ViewerFactory = (
  container: HTMLElement,
  config: RuntimeConfig
) => Promise<ViewerController>;

const loadedResources = new Set<string>();

export async function ensureViewerController(
  current: ViewerController | null,
  viewerId: ViewerId,
  container: HTMLElement,
  config: RuntimeConfig
): Promise<ViewerController> {
  if (current && current.id === viewerId) {
    return current;
  }

  if (current?.destroy) {
    try {
      await current.destroy();
    } catch (error) {
      console.warn("Error during viewer teardown", error);
    }
  }

  removeViewerChildren(container);

  await loadViewerResources(viewerId, config);
  const factory = viewerFactories[viewerId];
  if (!factory) {
    throw new Error(`Viewer "${viewerId}" is not implemented.`);
  }

  return factory(container, config);
}

function removeViewerChildren(container: HTMLElement) {
  Array.from(container.children).forEach((child) => {
    if (!(child instanceof HTMLElement)) {
      container.removeChild(child);
      return;
    }
    if (child.dataset.role === "overlay") {
      return;
    }
    container.removeChild(child);
  });
}

async function loadViewerResources(viewerId: ViewerId, config: RuntimeConfig) {
  const bundle = config.staticBundles?.[viewerId];
  if (!bundle) {
    return;
  }
  const loaders = Object.values(bundle).map((url) => loadExternalResource(url));
  await Promise.all(loaders);
}

async function loadExternalResource(url: string | undefined) {
  if (!url || loadedResources.has(url)) {
    return;
  }

  if (url.endsWith(".css")) {
    await new Promise<void>((resolve, reject) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = url;
      link.onload = () => resolve();
      link.onerror = () =>
        reject(new Error(`Failed to load stylesheet ${url}`));
      document.head.appendChild(link);
    });
  } else {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = url;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Failed to load script ${url}`));
      document.head.appendChild(script);
    });
  }

  loadedResources.add(url);
}

const viewerFactories: Record<string, ViewerFactory> = {
  threejs: async (container) => {
    await ensureThreePrerequisites();
    return createThreeViewer(container);
  },
  cesium: async (container, config) => {
    await ensureCesiumPrerequisites();
    return createCesiumViewer(container, config);
  },
};

declare global {
  interface Window {
    THREE?: any;
    Cesium?: any;
  }
}

async function ensureThreePrerequisites() {
  if (!window.THREE?.GLTFLoader) {
    throw new Error(
      "Three.js resources did not load correctly. Check network tab."
    );
  }
}

function createThreeViewer(container: HTMLElement): ViewerController {
  const renderer = new window.THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
  });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setClearColor(0x111827, 1);
  const canvas = renderer.domElement;
  container.appendChild(canvas);

  const scene = new window.THREE.Scene();
  const camera = new window.THREE.PerspectiveCamera(60, 1, 0.1, 10_000);
  const controls = new window.THREE.OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = true;

  scene.add(new window.THREE.AmbientLight(0xffffff, 0.6));
  const directionalLight = new window.THREE.DirectionalLight(0xffffff, 0.8);
  directionalLight.position.set(100, 200, 300);
  scene.add(directionalLight);

  let animationFrame: number | null = null;
  let currentModel: any = null;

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
    currentModel.traverse?.((child: any) => {
      if (child.isMesh) {
        child.geometry?.dispose?.();
        if (Array.isArray(child.material)) {
          child.material.forEach((material: any) => material.dispose?.());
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
        throw new Error(`No glTF/GLB path configured for model "${model.title}".`);
      }
      const loader = new window.THREE.GLTFLoader();
      const url = ensureAbsolutePath(source.uri);
      const gltf = await new Promise<any>((resolve, reject) => {
        loader.load(url, resolve, undefined, reject);
      });

      disposeCurrentModel();
      currentModel = gltf.scene;
      scene.add(currentModel);

      const box = new window.THREE.Box3().setFromObject(currentModel);
      const size = box.getSize(new window.THREE.Vector3());
      const center = box.getCenter(new window.THREE.Vector3());

      const maxSize = Math.max(size.x, size.y, size.z);
      const fitHeightDistance =
        maxSize / (2 * Math.tan((Math.PI * camera.fov) / 360));
      const fitWidthDistance = fitHeightDistance / camera.aspect;
      const distance = Math.max(fitHeightDistance, fitWidthDistance) * 2.5;

      const direction = new window.THREE.Vector3(1, 1, 1).normalize();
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
      if (animationFrame !== null) {
        cancelAnimationFrame(animationFrame);
      }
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

function createCesiumViewer(
  container: HTMLElement,
  config: RuntimeConfig
): ViewerController {
  const host = document.createElement("div");
  host.className = "cesium-host";
  host.style.position = "absolute";
  host.style.inset = "0";
  container.appendChild(host);

  if (config.cesium?.ionAccessToken) {
    window.Cesium.Ion.defaultAccessToken = config.cesium.ionAccessToken;
  }

  const viewer = new window.Cesium.Viewer(host, {
    animation: false,
    timeline: false,
    baseLayerPicker: true,
    geocoder: false,
    homeButton: true,
    navigationHelpButton: true,
    sceneMode: window.Cesium.SceneMode.SCENE3D,
  });

  const primitiveCollection = viewer.scene.primitives;

  return {
    id: "cesium",
    async load(model, source) {
      primitiveCollection.removeAll();
      let tileset;
      if (source.ionAssetId) {
        tileset = await window.Cesium.Cesium3DTileset.fromIonAssetId(
          source.ionAssetId
        );
      } else if (source.uri) {
        const url = ensureAbsolutePath(source.uri);
        tileset = await window.Cesium.Cesium3DTileset.fromUrl(url);
      } else {
        throw new Error(
          `No Cesium source configured for model "${model.title}".`
        );
      }
      primitiveCollection.add(tileset);
      await viewer.zoomTo(
        tileset,
        new window.Cesium.HeadingPitchRange(0, -0.5, 0)
      );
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

function ensureAbsolutePath(uri: string) {
  if (/^https?:\/\//i.test(uri)) {
    return uri;
  }
  if (uri.startsWith("/")) {
    return uri;
  }
  return `/${uri}`;
}

