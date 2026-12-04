import { createGateway, experimental_transcribe as transcribe } from "ai";
import type { AiEnv } from "./env";
import { usdToNano } from "./usage";

export interface TranscriptSegment {
  text: string;
  startSecond: number;
  endSecond: number;
}

export interface Transcript {
  text: string;
  segments: TranscriptSegment[];
  durationSeconds: number;
}

/** Turns a recording into text with timings, through the gateway. */
export interface Transcriber {
  modelId: string;
  transcribe(audio: Uint8Array, signal?: AbortSignal): Promise<Transcript>;
  costNanoUsd(durationSeconds: number): number;
}

/** The gateway's transcription model, or undefined without a gateway key. */
export function createTranscriber(env: AiEnv): Transcriber | undefined {
  if (!env.AI_GATEWAY_API_KEY) return undefined;
  const gateway = createGateway({
    apiKey: env.AI_GATEWAY_API_KEY,
    baseURL: env.AI_GATEWAY_SDK_URL,
  });
  const model = gateway.transcription(env.AI_TRANSCRIPTION_MODEL);
  return {
    modelId: env.AI_TRANSCRIPTION_MODEL,
    async transcribe(audio, signal) {
      const result = await transcribe({
        model,
        audio,
        maxRetries: 1,
        ...(signal ? { abortSignal: signal } : {}),
      });
      const segments = result.segments.map((segment) => ({
        text: segment.text,
        startSecond: segment.startSecond,
        endSecond: segment.endSecond,
      }));
      return {
        text: result.text,
        segments,
        durationSeconds: result.durationInSeconds ?? segments.at(-1)?.endSecond ?? 0,
      };
    },
    costNanoUsd: (seconds) => usdToNano((seconds / 60) * env.AI_TRANSCRIPTION_USD_PER_MINUTE),
  };
}
