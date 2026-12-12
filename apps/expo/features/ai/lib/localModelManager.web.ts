/**
 * Web no-op stub for localModelManager.
 * On-device AI models (llama.rn, @react-native-ai/apple) are native-only.
 * Metro automatically picks this file over localModelManager.ts for web builds.
 */

export function isAppleIntelligenceAvailable(): boolean {
  return false;
}

// Web never runs inference on the device, so it never warns about a slow one.
export function isSlowInferenceDevice(): boolean {
  return false;
}

export function getLocalModel(): null {
  return null;
}

export async function isLlamaModelDownloaded(): Promise<boolean> {
  return false;
}

export async function initLocalModel(_isAuthenticated?: boolean): Promise<void> {}

export async function downloadLocalModel(_isAuthenticated?: boolean): Promise<void> {}

export async function cancelLocalModelDownload(): Promise<void> {}

export async function releaseLocalModel(): Promise<void> {}

export async function deleteLocalModel(): Promise<void> {}
