export interface OcrConfig {
  serverUrl: string;
  apiKey: string;
}

export interface FetchResult {
  pdf: ArrayBuffer;
  captchaAttempts: number;
  contentType: string;
  filename: string;
}

export interface PropertySource {
  id: string;
  name: string;
  description: string;
  region: string;
  website: string;
  toolName: string;
  enabled: boolean;
  statusNote?: string;
  inputSchema: Record<string, unknown>;
  fetch(
    input: Record<string, string>,
    ocr: OcrConfig
  ): Promise<FetchResult>;
}

export interface ToolCallResult {
  success: boolean;
  source: string;
  tool: string;
  fetchedAt: string;
  captchaAttempts: number;
  pdfBase64: string;
  metadata: Record<string, string>;
  llmContext: string;
}
