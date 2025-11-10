import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { ensureViewerController } from "./viewerRegistry";
import type { ViewerController } from "./viewerRegistry";
import type { ModelEntry, RuntimeConfig, ViewerId } from "./types";
import "./styles.css";

type OverlayTone = "info" | "error";

interface OverlayState {
  visible: boolean;
  message: string;
  tone: OverlayTone;
}

const defaultOverlay: OverlayState = {
  visible: true,
  message: "Loading configuration…",
  tone: "info",
};

const initialConfig: RuntimeConfig = {};

function formatHelpLinkLabel(key: string) {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/[-_]/g, " ")
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function selectDefaultViewer(config: RuntimeConfig): ViewerId | null {
  const viewerEntries = Object.entries(config.viewers ?? {});
  if (viewerEntries.length === 0) {
    return null;
  }
  if (config.defaultViewer && config.viewers?.[config.defaultViewer]) {
    return config.defaultViewer;
  }
  return viewerEntries[0][0];
}

function selectDefaultModel(
  config: RuntimeConfig,
  viewerId: ViewerId | null
): ModelEntry | null {
  const models = config.models ?? [];
  if (models.length === 0) {
    return null;
  }
  if (!viewerId) {
    return models[0];
  }
  const availableForViewer = models.find(
    (model) => model.sources?.[viewerId]?.available
  );
  return availableForViewer ?? models[0];
}

function getModel(config: RuntimeConfig, modelId: string | null) {
  if (!modelId) return null;
  return config.models?.find((model) => model.id === modelId) ?? null;
}

function getViewerLabel(config: RuntimeConfig, viewerId: ViewerId | null) {
  if (!viewerId) return "";
  return (
    config.viewers?.[viewerId]?.label ||
    viewerId.charAt(0).toUpperCase() + viewerId.slice(1)
  );
}

function formatError(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return "An unexpected error occurred. Check console for details.";
}

export default function App() {
  const [config, setConfig] = useState<RuntimeConfig>(initialConfig);
  const [viewerId, setViewerId] = useState<ViewerId | null>(null);
  const [modelId, setModelId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<OverlayState>(defaultOverlay);
  const viewerContainerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<ViewerController | null>(null);
  const loadSequenceRef = useRef(0);

  const models = config.models ?? [];
  const viewers = useMemo(
    () => Object.entries(config.viewers ?? {}),
    [config.viewers]
  );

  useEffect(() => {
    let cancelled = false;
    const abortController = new AbortController();

    async function fetchConfig() {
      try {
        setOverlay({
          visible: true,
          message: "Loading configuration…",
          tone: "info",
        });
        const response = await fetch("/config.json", {
          cache: "no-store",
          signal: abortController.signal,
        });
        if (!response.ok) {
          throw new Error(
            `Failed to retrieve configuration (${response.status})`
          );
        }
        const runtimeConfig = (await response.json()) as RuntimeConfig;
        if (cancelled) {
          return;
        }
        setConfig(runtimeConfig);
        document.title =
          runtimeConfig.projectName ?? "3SM Viewer";

        const defaultViewer = selectDefaultViewer(runtimeConfig);
        const defaultModel = selectDefaultModel(
          runtimeConfig,
          defaultViewer
        );

        setViewerId(defaultViewer);
        setModelId(defaultModel?.id ?? null);

        if (!defaultModel) {
          setOverlay({
            visible: true,
            message:
              "No models detected. Place .3sm files under `3sm_data/` and rerun the configuration script.",
            tone: "error",
          });
        } else {
          setOverlay({
            visible: true,
            message: `Loading ${defaultModel.title ?? defaultModel.id}…`,
            tone: "info",
          });
        }
      } catch (error) {
        if (cancelled) return;
        setOverlay({
          visible: true,
          message: formatError(error),
          tone: "error",
        });
        console.error(error);
      }
    }

    fetchConfig();

    return () => {
      cancelled = true;
      abortController.abort();
    };
  }, []);

  useEffect(() => {
    return () => {
      const controller = controllerRef.current;
      controllerRef.current = null;
      if (controller?.destroy) {
        try {
          const result = controller.destroy();
          Promise.resolve(result).catch((error) => {
            console.warn("Error while destroying viewer", error);
          });
        } catch (error) {
          console.warn("Error while destroying viewer", error);
        }
      }
    };
  }, []);

  useEffect(() => {
    if (!config || !viewerId || !modelId) {
      return;
    }
    const selectedViewerId = viewerId;
    const model = getModel(config, modelId);
    if (!model) {
      setOverlay({
        visible: true,
        message: "Selected model not found in configuration.",
        tone: "error",
      });
      return;
    }

    const source = model.sources?.[selectedViewerId];
    if (!source) {
      setOverlay({
        visible: true,
        message: `Model ${model.title ?? model.id} does not define a source for viewer ${getViewerLabel(
          config,
          selectedViewerId
        )}.`,
        tone: "error",
      });
      return;
    }

    const selectedModel = model;
    const selectedSource = source;
    const sequence = ++loadSequenceRef.current;

    async function loadModel() {
      const container = viewerContainerRef.current;
      if (!container) {
        return;
      }

      if (!selectedSource.available) {
        const viewerLabel = getViewerLabel(config, selectedViewerId);
        setOverlay({
          visible: true,
          message: `No asset available for ${viewerLabel}. Update your conversion outputs for model "${selectedModel.title ?? selectedModel.id}".`,
          tone: "error",
        });
        return;
      }

      try {
        setOverlay({
          visible: true,
          message: `Loading ${selectedModel.title ?? selectedModel.id}…`,
          tone: "info",
        });
        const controller = await ensureViewerController(
          controllerRef.current,
          selectedViewerId,
          container,
          config
        );
        if (sequence !== loadSequenceRef.current) {
          return;
        }
        controllerRef.current = controller;
        await controller.load(selectedModel, selectedSource);
        if (sequence !== loadSequenceRef.current) {
          return;
        }
        setOverlay({
          visible: false,
          message: "",
          tone: "info",
        });
      } catch (error) {
        if (sequence !== loadSequenceRef.current) {
          return;
        }
        console.error(error);
        setOverlay({
          visible: true,
          message: formatError(error),
          tone: "error",
        });
      }
    }

    loadModel();
  }, [config, viewerId, modelId]);

  function handleViewerChange(event: ChangeEvent<HTMLSelectElement>) {
    const nextViewer = event.target.value || null;
    setViewerId(nextViewer);
    const nextModel = selectDefaultModel(config, nextViewer);
    if (nextModel) {
      setModelId(nextModel.id);
    }
  }

  function handleModelChange(event: ChangeEvent<HTMLSelectElement>) {
    setModelId(event.target.value || null);
  }

  const activeModel = getModel(config, modelId);

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>{config.projectName ?? "3SM Web Viewer"}</h1>
        <div className="dropdowns">
          <label className="input-group">
            <span>Viewer</span>
            <select
              value={viewerId ?? ""}
              onChange={handleViewerChange}
              disabled={viewers.length === 0}
            >
              {viewers.map(([id, viewer]) => (
                <option key={id} value={id}>
                  {viewer?.label ?? id}
                </option>
              ))}
            </select>
          </label>
          <label className="input-group">
            <span>Model</span>
            <select
              value={modelId ?? ""}
              onChange={handleModelChange}
              disabled={models.length === 0}
            >
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.title ?? model.id}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="help-links">
          {(config.helpLinks
            ? Object.entries(config.helpLinks)
            : []
          ).map(([key, url]) => {
            if (!url) return null;
            return (
              <a href={url} key={key} target="_blank" rel="noreferrer">
                {formatHelpLinkLabel(key)}
              </a>
            );
          })}
        </div>
      </header>
      <main>
        <div className="viewer-container" ref={viewerContainerRef}>
          <div
            data-role="overlay"
            className={`loading-overlay ${
              overlay.visible ? "" : "hidden"
            } ${overlay.tone}`}
          >
            {overlay.message}
          </div>
        </div>
        <aside className="metadata-panel">
          {activeModel ? (
            <ModelMetadata
              model={activeModel}
              config={config}
            />
          ) : (
            <p className="empty-state">
              Select a model to inspect its metadata.
            </p>
          )}
        </aside>
      </main>
    </div>
  );
}

interface MetadataProps {
  model: ModelEntry;
  config: RuntimeConfig;
}

function ModelMetadata({ model, config }: MetadataProps) {
  const sources = model.sources ?? {};
  const viewerEntries = Object.entries(config.viewers ?? {});

  return (
    <div>
      <h2>{model.title ?? model.id}</h2>
      <dl>
        <dt>Original file</dt>
        <dd>
          <code>{model.original ?? "N/A"}</code>
        </dd>
        <dt>Viewer availability</dt>
        <dd className="availability">
          {viewerEntries.map(([viewerId, viewer]) => {
            const source = sources[viewerId];
            const available = source?.available;
            const statusClass = available ? "available" : "missing";
            const label = viewer?.label ?? viewerId;
            return (
              <span className={statusClass} key={viewerId}>
                {label}
              </span>
            );
          })}
        </dd>
      </dl>
    </div>
  );
}

