export type LocalAiModelRole = "classification" | "general";

export interface LocalAiModelStatus {
  id: string;
  name: string;
  version?: string;
  role: LocalAiModelRole;
  description: string;
  bytes: number;
  available: boolean;
  installed: boolean;
  /** An older version of this model is on disk. */
  needsUpdate: boolean;
  downloading: boolean;
  downloadedBytes: number;
}

export interface LocalAiStatus {
  available: boolean;
  optedIn: boolean;
  enabled: boolean;
  installed: boolean;
  downloading: boolean;
  downloadingModelId?: string | null;
  downloadedBytes: number;
  model: { id: string; name: string; bytes: number };
  models: LocalAiModelStatus[];
}

export const localAiStatusEvent = "local-ai-status";
