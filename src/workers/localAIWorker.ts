/// <reference lib="webworker" />
import { env, pipeline, TextStreamer } from '@huggingface/transformers';

env.allowLocalModels = false;
if (env.backends?.onnx?.wasm) {
  // Single-threaded WASM inside a dedicated Web Worker keeps the UI 100% responsive
  // without requiring SharedArrayBuffer / COOP-COEP headers.
  env.backends.onnx.wasm.proxy = false;
  env.backends.onnx.wasm.numThreads = 1;
}

const LOCAL_LLM_MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';
const LOCAL_STT_MODEL_ID = 'onnx-community/whisper-tiny';

interface TextGenPipeline {
  (
    prompt: string,
    options?: {
      max_new_tokens?: number;
      temperature?: number;
      top_p?: number;
      do_sample?: boolean;
      repetition_penalty?: number;
      return_full_text?: boolean;
      streamer?: TextStreamer;
    },
  ): Promise<Array<{ generated_text?: string }>>;
  tokenizer?: {
    apply_chat_template: (
      messages: Array<{ role: string; content: string }>,
      options: { tokenize: false; add_generation_prompt: true },
    ) => string;
  };
  dispose?: () => Promise<void>;
}

interface AsrPipeline {
  (
    audio: Float32Array,
    options?: {
      language?: string;
      task?: string;
      chunk_length_s?: number;
      stride_length_s?: number;
    },
  ): Promise<{ text?: string }>;
  dispose?: () => Promise<void>;
}

type WorkerRequest =
  | { id: number; type: 'load_llm' }
  | {
      id: number;
      type: 'generate_llm';
      messages: Array<{ role: string; content: string }>;
      fallbackPrompt: string;
      maxNewTokens?: number;
      temperature?: number;
      topP?: number;
      repetitionPenalty?: number;
      doSample?: boolean;
    }
  | { id: number; type: 'unload_llm' }
  | { id: number; type: 'load_stt' }
  | { id: number; type: 'transcribe_stt'; audio: Float32Array }
  | { id: number; type: 'unload_stt' };

let llmInstance: TextGenPipeline | null = null;
let llmDeviceUsed: 'webgpu' | 'wasm' | null = null;
let sttInstance: AsrPipeline | null = null;

function postProgress(
  id: number,
  info: { status?: string; progress?: number; file?: string },
  fallbackLabel: string,
) {
  let percent = 5;
  let label = fallbackLabel;
  if (typeof info.progress === 'number' && Number.isFinite(info.progress)) {
    percent = Math.max(0, Math.min(100, Math.round(info.progress)));
    const fileName = info.file ? info.file.split('/').pop() : '';
    label = fileName ? `${fallbackLabel} · ${fileName}` : fallbackLabel;
  } else if (info.status === 'initiate' && info.file) {
    label = `Preparando ${info.file.split('/').pop()}…`;
  }
  self.postMessage({ id, type: 'progress', percent, label });
}

async function detectWebGPU(): Promise<{ supported: boolean; hasF16: boolean }> {
  try {
    const nav = self.navigator as Navigator & {
      gpu?: {
        requestAdapter: () => Promise<{ features?: { has: (name: string) => boolean } } | null>;
      };
    };
    if (!nav.gpu) return { supported: false, hasF16: false };
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) return { supported: false, hasF16: false };
    return { supported: true, hasF16: Boolean(adapter.features?.has('shader-f16')) };
  } catch {
    return { supported: false, hasF16: false };
  }
}

function cleanGeneratedText(raw: string): string {
  return raw
    .replace(/<\|im_end\|>.*$/s, '')
    .replace(/<\|endoftext\|>.*$/s, '')
    .replace(/<\|im_start\|>.*$/s, '')
    .replace(/^(?:aoi|haru|nori|asistente|assistant)\s*:\s*/i, '')
    .replace(/[*_~`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  try {
    if (msg.type === 'load_llm') {
      if (llmInstance && llmDeviceUsed) {
        self.postMessage({ id: msg.id, type: 'done', result: { device: llmDeviceUsed } });
        return;
      }

      self.postMessage({
        id: msg.id,
        type: 'progress',
        percent: 2,
        label: 'Iniciando motor local…',
      });

      const gpu = await detectWebGPU();
      const tryLoad = async (device: 'webgpu' | 'wasm', dtype: 'q4f16' | 'uint8') => {
        const pipe = await pipeline('text-generation', LOCAL_LLM_MODEL_ID, {
          dtype,
          device,
          progress_callback: (info: { status?: string; progress?: number; file?: string }) =>
            postProgress(
              msg.id,
              info,
              device === 'webgpu' ? 'Descargando LLM (WebGPU)' : 'Descargando LLM (WASM)',
            ),
        });
        return pipe as unknown as TextGenPipeline;
      };

      if (gpu.supported && gpu.hasF16) {
        try {
          llmInstance = await tryLoad('webgpu', 'q4f16');
          llmDeviceUsed = 'webgpu';
        } catch {
          self.postMessage({
            id: msg.id,
            type: 'progress',
            percent: 10,
            label: 'Cambiando a modo compatible WASM…',
          });
          llmInstance = await tryLoad('wasm', 'uint8');
          llmDeviceUsed = 'wasm';
        }
      } else {
        llmInstance = await tryLoad('wasm', 'uint8');
        llmDeviceUsed = 'wasm';
      }

      self.postMessage({
        id: msg.id,
        type: 'progress',
        percent: 100,
        label: `Cerebro local listo (${llmDeviceUsed})`,
      });
      self.postMessage({ id: msg.id, type: 'done', result: { device: llmDeviceUsed } });
      return;
    }

    if (msg.type === 'generate_llm') {
      if (!llmInstance) {
        throw new Error('El cerebro local no está cargado.');
      }

      let prompt = msg.fallbackPrompt;
      if (llmInstance.tokenizer?.apply_chat_template) {
        prompt = llmInstance.tokenizer.apply_chat_template(msg.messages, {
          tokenize: false,
          add_generation_prompt: true,
        });
      }

      let accumulated = '';
      const streamer = llmInstance.tokenizer
        ? new TextStreamer(llmInstance.tokenizer as never, {
            skip_prompt: true,
            skip_special_tokens: true,
            callback_function: (chunk: string) => {
              accumulated += chunk;
              const cleaned = cleanGeneratedText(accumulated);
              if (cleaned) {
                self.postMessage({ id: msg.id, type: 'token', text: cleaned });
              }
            },
          })
        : undefined;

      const useSampling = msg.doSample ?? true;
      const output = await llmInstance(prompt, {
        max_new_tokens: msg.maxNewTokens ?? 64,
        do_sample: useSampling,
        ...(useSampling
          ? {
              temperature: msg.temperature ?? 0.72,
              top_p: msg.topP ?? 0.9,
            }
          : {}),
        repetition_penalty: msg.repetitionPenalty ?? 1.14,
        return_full_text: false,
        streamer,
      });

      const rawOut = output?.[0]?.generated_text;
      const finalRaw = typeof rawOut === 'string' && rawOut.trim() ? rawOut : accumulated;
      const cleaned = cleanGeneratedText(finalRaw).slice(0, 320);
      if (!cleaned) {
        throw new Error('No se generó texto local.');
      }
      self.postMessage({ id: msg.id, type: 'done', result: { text: cleaned } });
      return;
    }

    if (msg.type === 'unload_llm') {
      if (llmInstance?.dispose) {
        await llmInstance.dispose().catch(() => undefined);
      }
      llmInstance = null;
      llmDeviceUsed = null;
      self.postMessage({ id: msg.id, type: 'done', result: {} });
      return;
    }

    if (msg.type === 'load_stt') {
      if (sttInstance) {
        self.postMessage({ id: msg.id, type: 'done', result: {} });
        return;
      }
      self.postMessage({
        id: msg.id,
        type: 'progress',
        percent: 2,
        label: 'Iniciando oído local Whisper…',
      });
      const pipe = await pipeline('automatic-speech-recognition', LOCAL_STT_MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (info: { status?: string; progress?: number; file?: string }) =>
          postProgress(msg.id, info, 'Descargando Whisper'),
      });
      sttInstance = pipe as unknown as AsrPipeline;
      self.postMessage({
        id: msg.id,
        type: 'progress',
        percent: 100,
        label: 'Whisper local listo',
      });
      self.postMessage({ id: msg.id, type: 'done', result: {} });
      return;
    }

    if (msg.type === 'transcribe_stt') {
      if (!sttInstance) {
        throw new Error('Whisper local no está cargado.');
      }
      const res = await sttInstance(msg.audio, {
        language: 'spanish',
        task: 'transcribe',
        chunk_length_s: 20,
        stride_length_s: 4,
      });
      self.postMessage({
        id: msg.id,
        type: 'done',
        result: { text: (res?.text ?? '').trim() },
      });
      return;
    }

    if (msg.type === 'unload_stt') {
      if (sttInstance?.dispose) {
        await sttInstance.dispose().catch(() => undefined);
      }
      sttInstance = null;
      self.postMessage({ id: msg.id, type: 'done', result: {} });
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    self.postMessage({ id: msg.id, type: 'error', error: raw.slice(0, 180) });
  }
});
