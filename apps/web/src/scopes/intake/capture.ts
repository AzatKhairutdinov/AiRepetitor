// The camera and the voice control of the upload window.

export interface CaptureEnv {
  hasMediaDevices: boolean;
  hasRecorder: boolean;
  coarsePointer: boolean;
}

/** The controls the device offers: «Снять фото» and «Записать голос» show only on a phone or a tablet. */
export function captureSupport(env: CaptureEnv): { photo: boolean; voice: boolean } {
  const photo = env.hasMediaDevices && env.coarsePointer;
  return { photo, voice: photo && env.hasRecorder };
}

/** Reads the device of the Learner. */
export function detectCapture(): { photo: boolean; voice: boolean } {
  return captureSupport({
    hasMediaDevices: typeof navigator !== "undefined" && Boolean(navigator.mediaDevices),
    hasRecorder: typeof MediaRecorder !== "undefined",
    coarsePointer: typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches,
  });
}
