export interface ViewerDefinition {
  label?: string;
  description?: string;
}

export interface ModelSource {
  type: string;
  uri?: string;
  ionAssetId?: string | number | null;
  available?: boolean;
}

export interface ModelEntry {
  id: string;
  title?: string;
  original?: string;
  sources?: Record<string, ModelSource | undefined>;
}

export interface RuntimeConfig {
  projectName?: string;
  defaultViewer?: string;
  viewers?: Record<string, ViewerDefinition | undefined>;
  models?: ModelEntry[];
  cesium?: {
    ionAccessToken?: string;
    tilesetRoot?: string;
  };
  staticBundles?: Record<string, Record<string, string>>;
  helpLinks?: Record<string, string | undefined>;
}

export type ViewerId = string;

