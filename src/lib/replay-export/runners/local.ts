// Runs one export, start to finish, on this device.
//
// Everything the job needs has already been captured and retained by the
// manager, so nothing in here reads React state, the current route, the live
// audio clock, or global preferences. The only network traffic is whatever
// the renderer's own asset loading still does during preparation; once the
// render loop starts, the pipeline is local.

import { validateExportCodecs, type ReplayExportCodecPlan } from "../capabilities";
import {
  createBufferDestination,
  createFileDestination,
  type ReplayExportDestination,
  type ReplayExportOutputResult,
} from "../destinations";
import { ReplayExportEncoder } from "../encode";
import { ReplayExportError, asReplayExportError } from "../errors";
import {
  AUDIO_BLOCK_LOOKAHEAD,
  MAIN_THREAD_BUDGET_MS,
  REPLAY_EXPORT_ADMISSION,
  REPLAY_EXPORT_WORKING_MEMORY_BUDGET,
  checkExportAdmission,
  exportCustomMediaBudget,
} from "../limits";
import { supportsDomRaster } from "../dom-raster";
import { createExportRenderer, type ReplayExportRendererHandle } from "../renderer";
import type { ReplayExportSpecV1 } from "../render-spec";
import { createCooperativeScheduler } from "../scheduler";
import type { ReplayExportResultsSpec } from "../results";
import { createExportTimeline, frameSourceMs, frameTailMs, type ReplayExportTimeline } from "../timeline";
import type {
  LocalExportResources,
  ReplayExportDestinationTarget,
  ReplayExportPhase,
  ReplayExportWarningCode,
} from "../types";
import { ReplayExportAudioPipeline } from "../audio/pipeline";
import type { ResultsPainter } from "../../../components/replay/results-video";

export type LocalExportProgress = {
  framesCompleted: number;
  audioSecondsProcessed: number;
  bytesWritten: number;
};

export type LocalExportCallbacks = {
  onPhase: (phase: ReplayExportPhase) => void;
  onProgress: (progress: LocalExportProgress) => void;
  onWarning: (warning: ReplayExportWarningCode) => void;
  /** Reports the resolved plan before any expensive work starts. */
  onPlan: (plan: ReplayExportCodecPlan, timeline: ReplayExportTimeline, estimatedBytes: number) => void;
};

export type LocalExportRunOptions = {
  spec: ReplayExportSpecV1;
  resources: LocalExportResources;
  target: ReplayExportDestinationTarget;
  signal: AbortSignal;
  callbacks: LocalExportCallbacks;
};

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new ReplayExportError("export_interrupted");
}

function timelineFor(spec: ReplayExportSpecV1, results: ReplayExportResultsSpec | null): ReplayExportTimeline {
  try {
    return createExportTimeline({
      startMs: spec.range.startMs,
      endMs: results?.startMs ?? spec.range.endMs,
      rate: spec.playback.rate,
      fps: spec.output.fps,
      sampleRate: spec.output.sampleRate,
      tailSeconds: results?.seconds,
    });
  } catch (error) {
    throw new ReplayExportError(
      "invalid_range",
      error instanceof Error ? error.message : String(error),
      { cause: error },
    );
  }
}

/** The score screen, ready to draw; null leaves the video ending with the play. */
async function loadResults(
  spec: ReplayExportSpecV1,
  resources: LocalExportResources,
  renderer: ReplayExportRendererHandle,
  startMs: number,
): Promise<ResultsPainter | null> {
  const source = resources.results;
  if (!source) return null;
  try {
    const content = await renderer.readAt(startMs, spec.range.startMs, (active) => source.load(active));
    if (!content) return null;
    const { createResultsPainter } = await import("../../../components/replay/results-video");
    return await createResultsPainter({
      content,
      viewport: spec.visual.viewport ?? spec.output,
      composition: renderer.composition,
      background: resources.backgroundImage,
      startBrightness: spec.visual.storyboardEnabled ? 0.5 : 1 - spec.visual.bgDim / 100,
      locale: spec.locale,
    });
  } catch {
    return null;
  }
}

export async function runLocalExport(options: LocalExportRunOptions): Promise<ReplayExportOutputResult> {
  const { spec, resources, target, signal, callbacks } = options;
  callbacks.onPhase("preparing");

  let resultsSpec = spec.results && resources.results && await supportsDomRaster() ? spec.results : null;
  let timeline = timelineFor(spec, resultsSpec);

  const wantsAudio = spec.output.audioCodec !== null;
  const plan = await validateExportCodecs({
    width: spec.output.width,
    height: spec.output.height,
    fps: spec.output.fps,
    videoBitrate: spec.output.videoBitrate,
    videoBitrateMode: spec.output.videoBitrateMode,
    audioBitrate: spec.output.audioBitrate,
    sampleRate: spec.output.sampleRate,
    channels: spec.output.channels,
    wantsAudio,
    preferredVideoCodec: spec.output.videoCodec,
    encodingMode: spec.output.encodingMode,
    videoQuantizer: spec.output.videoQuantizer,
  });
  if (!plan) throw new ReplayExportError("unsupported_video_codec", "No validated local encoder configuration.");
  throwIfAborted(signal);

  if (plan.container !== spec.output.container) callbacks.onWarning("container-fallback");
  if (wantsAudio && !plan.audioCodec) {
    throw new ReplayExportError("unsupported_audio_codec", "No audio encoder for the selected container.");
  }

  const admission = checkExportAdmission({
    destination: target.kind,
    outputSeconds: timeline.videoDurationSeconds,
    videoBitrate: spec.output.videoBitrate,
    audioBitrate: spec.output.audioBitrate,
    workingMemoryBytes: resources.songFile?.size ?? 0,
  });
  if (!admission.ok) {
    throw new ReplayExportError(
      "resource_limit_exceeded",
      `${admission.reason} limit ${admission.limit} exceeded`,
    );
  }
  callbacks.onPlan(plan, timeline, admission.estimatedBytes);

  const filename = spec.filename.replace(/\.(mp4|webm)$/i, "") + `.${plan.fileExtension}`;
  const policy = REPLAY_EXPORT_ADMISSION[target.kind];

  let renderer: ReplayExportRendererHandle | null = null;
  let results: ResultsPainter | null = null;
  let audio: ReplayExportAudioPipeline | null = null;
  let destination: ReplayExportDestination | null = null;
  let encoder: ReplayExportEncoder | null = null;
  let committed = false;

  try {
    renderer = await createExportRenderer(spec, resources, signal, exportCustomMediaBudget(admission.heldBytes));
    throwIfAborted(signal);

    if (resultsSpec) {
      results = await loadResults(spec, resources, renderer, resultsSpec.startMs);
      throwIfAborted(signal);
      if (!results) {
        // A play without its score screen is still the video they asked for.
        resultsSpec = null;
        timeline = timelineFor(spec, null);
        callbacks.onPlan(plan, timeline, admission.estimatedBytes);
      }
    }
    if (spec.results && !results) callbacks.onWarning("results-skipped");

    if (plan.audioCodec) {
      audio = await ReplayExportAudioPipeline.create({
        spec,
        timeline,
        songFile: spec.audio.songEnabled ? resources.songFile : null,
        schedule: renderer.getHitsoundSchedule(),
        samples: resources.hitsoundSamples,
        resultsCues: results?.cues,
        memoryBudgetBytes: REPLAY_EXPORT_WORKING_MEMORY_BUDGET,
      });
      for (const warning of audio.warnings) {
        if (warning === "hitsound-samples-missing") callbacks.onWarning("audio-decode-skipped");
      }
    }
    throwIfAborted(signal);

    let bytePolicy = policy;
    if (target.kind === "file") {
      try {
        destination = await createFileDestination({
          handle: target.handle,
          filename,
          mimeType: plan.mimeType,
          maxBytes: policy.maxOutputBytes,
        });
      } catch (error) {
        // Some browsers hand out a save handle but refuse to write to it (the
        // file is protected, or the browser blocks file writes altogether).
        // Nothing is rendered yet, so a video short and small enough to hold
        // in memory is built there and offered as a download instead.
        const inMemory = checkExportAdmission({
          destination: "buffer",
          outputSeconds: timeline.videoDurationSeconds,
          videoBitrate: spec.output.videoBitrate,
          audioBitrate: spec.output.audioBitrate,
          workingMemoryBytes: resources.songFile?.size ?? 0,
        });
        if (!inMemory.ok || asReplayExportError(error, "storage_write_failed").code !== "storage_write_failed") throw error;
        bytePolicy = REPLAY_EXPORT_ADMISSION.buffer;
        callbacks.onWarning("file-save-fallback");
      }
    }
    destination ??= createBufferDestination({
      filename,
      mimeType: plan.mimeType,
      maxBytes: bytePolicy.maxOutputBytes,
    });
    throwIfAborted(signal);

    encoder = new ReplayExportEncoder({
      plan,
      spec,
      timeline,
      destination,
      canvas: renderer.canvas,
    });
    await encoder.start();
    throwIfAborted(signal);

    callbacks.onPhase("rendering");
    const scheduler = createCooperativeScheduler(MAIN_THREAD_BUDGET_MS);
    let audioFramesProduced = 0;
    let audioDone = audio === null;

    const pumpAudio = async (untilOutputSeconds: number) => {
      while (audio && !audioDone && audioFramesProduced / timeline.sampleRate < untilOutputSeconds) {
        const block = await audio.next();
        if (!block) {
          audioDone = true;
          break;
        }
        await encoder!.addAudioBlock(block);
        audioFramesProduced = block.startFrame + block.length;
        throwIfAborted(signal);
        await scheduler.maybeYield();
      }
    };

    for (let index = 0; index < timeline.frameCount; index++) {
      throwIfAborted(signal);
      const tailMs = frameTailMs(timeline, index);
      if (!results || tailMs < results.coversStageAtMs) await renderer.renderFrame(frameSourceMs(timeline, index));
      if (results && tailMs >= 0) {
        const draw = await results.prepare(tailMs);
        if (draw) renderer.paint(draw);
      }
      await encoder.addFrame(index);

      const videoSeconds = (index + 1) / timeline.fps;
      // Keep the two tracks inside one lookahead of each other: letting
      // either run the whole replay first is what makes a muxer hold every
      // packet of the lagging track.
      await pumpAudio(videoSeconds + AUDIO_BLOCK_LOOKAHEAD);

      if (destination.bytesWritten > bytePolicy.maxOutputBytes) {
        throw new ReplayExportError("resource_limit_exceeded", "Output grew past its byte limit.");
      }

      callbacks.onProgress({
        framesCompleted: index + 1,
        audioSecondsProcessed: audioFramesProduced / timeline.sampleRate,
        bytesWritten: destination.bytesWritten,
      });
      await scheduler.maybeYield();
    }

    // Any audio past the last video frame's window still belongs in the file.
    await pumpAudio(Infinity);
    throwIfAborted(signal);

    callbacks.onPhase("finalizing");
    await encoder.finalize();
    encoder = null;
    throwIfAborted(signal);

    // Only a clean finalize on a job nobody cancelled may replace the file
    // the user picked.
    const result = await destination.commit();
    committed = true;
    callbacks.onProgress({
      framesCompleted: timeline.frameCount,
      audioSecondsProcessed: audioFramesProduced / timeline.sampleRate,
      bytesWritten: result.byteLength,
    });
    return result;
  } catch (error) {
    await encoder?.cancel();
    if (destination && !committed) await destination.abort();
    throw asReplayExportError(error, "encoder_failed");
  } finally {
    await audio?.close().catch(() => {});
    results?.destroy();
    renderer?.destroy();
  }
}
