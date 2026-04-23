import { pipeline, env, type TokenClassificationPipeline } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;

export const PRIVACY_FILTER_MODEL = 'openai/privacy-filter';

export type LoadEvent =
  | { kind: 'detecting' }
  | { kind: 'device'; device: 'webgpu' | 'wasm' }
  | { kind: 'file-initiate'; file: string }
  | { kind: 'file-progress'; file: string; loaded: number; total: number; progress: number }
  | { kind: 'file-done'; file: string }
  | { kind: 'compiling' }
  | { kind: 'ready'; device: 'webgpu' | 'wasm' }
  | { kind: 'error'; message: string };

async function detectWebGPU(): Promise<boolean> {
  const nav = navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } };
  if (!nav.gpu?.requestAdapter) return false;
  try {
    const adapter = await nav.gpu.requestAdapter();
    return !!adapter;
  } catch {
    return false;
  }
}

async function createPipeline(
  emit: (e: LoadEvent) => void,
  device: 'webgpu' | 'wasm',
  dtype: 'q4' | 'q4f16' | 'q8',
): Promise<TokenClassificationPipeline> {
  const pipelineOpts = {
    device,
    dtype,
    progress_callback: (data: unknown) => {
      const d = data as {
        status?: string;
        file?: string;
        name?: string;
        loaded?: number;
        total?: number;
        progress?: number;
      };
      const file = d.file ?? d.name ?? '';
      if (!file && d.status !== 'ready' && d.status !== 'initiate') return;

      switch (d.status) {
        case 'initiate':
          emit({ kind: 'file-initiate', file });
          break;
        case 'progress':
          if (typeof d.progress === 'number') {
            emit({
              kind: 'file-progress',
              file,
              loaded: d.loaded ?? 0,
              total: d.total ?? 0,
              progress: d.progress,
            });
          }
          break;
        case 'done':
          emit({ kind: 'file-done', file });
          break;
        case 'ready':
          emit({ kind: 'compiling' });
          break;
      }
    },
  } as never;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const builder = pipeline as unknown as (task: string, model: string, opts: unknown) => Promise<any>;
  return (await builder('token-classification', PRIVACY_FILTER_MODEL, pipelineOpts)) as TokenClassificationPipeline;
}

async function warmupPipeline(p: TokenClassificationPipeline): Promise<void> {
  // Some runtime/session issues only surface on first inference, not at model construction.
  await p('John Doe', { ignore_labels: ['O'] } as never);
}

export async function loadPrivacyFilter(
  emit: (e: LoadEvent) => void,
): Promise<{ pipeline: TokenClassificationPipeline; device: 'webgpu' | 'wasm' }> {
  emit({ kind: 'detecting' });
  const hasWebGPU = await detectWebGPU();

  if (hasWebGPU) {
    // Model card recommends { device: "webgpu", dtype: "q4" } — try that first.
    try {
      emit({ kind: 'device', device: 'webgpu' });
      const pipeline = await createPipeline(emit, 'webgpu', 'q4');
      await warmupPipeline(pipeline);
      emit({ kind: 'ready', device: 'webgpu' });
      return { pipeline, device: 'webgpu' };
    } catch (err) {
      console.warn('WebGPU q4 failed, trying webgpu q4f16.', err);
    }

    try {
      emit({ kind: 'device', device: 'webgpu' });
      const pipeline = await createPipeline(emit, 'webgpu', 'q4f16');
      await warmupPipeline(pipeline);
      emit({ kind: 'ready', device: 'webgpu' });
      return { pipeline, device: 'webgpu' };
    } catch (err) {
      console.warn('WebGPU q4f16 failed, trying wasm q8.', err);
    }
  }

  try {
    emit({ kind: 'device', device: 'wasm' });
    const pipeline = await createPipeline(emit, 'wasm', 'q8');
    await warmupPipeline(pipeline);
    emit({ kind: 'ready', device: 'wasm' });
    return { pipeline, device: 'wasm' };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emit({
      kind: 'error',
      message:
        `Model runtime could not be initialized in this browser (${message}). ` +
        'Use latest desktop Chrome or Edge and try again.',
    });
    throw err;
  }
}
