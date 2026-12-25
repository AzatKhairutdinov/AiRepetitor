// The microphone of the Learner: the upload window records a lesson with it, and «Тренажёр» records
// what the Learner says.

/** Why there is no recording: the Learner refused the microphone, the device has none, or it failed. */
export type RecordingProblem = "refused" | "noMicrophone" | "failed";

/** The voice of the Learner: not recording, recording, or failed. */
export type VoiceState =
  | { kind: "idle" }
  | { kind: "recording" }
  | { kind: "failed"; problem: RecordingProblem };

/** A recording format: what MediaRecorder is asked for, and what the file is called and typed. */
interface RecordingType {
  recorder: string;
  /** The MIME type of the file, without the codec. */
  file: string;
  extension: string;
}

/** In order of preference: Safari records only MP4, Chrome and Firefox record WebM. */
const RECORDING_TYPES: readonly RecordingType[] = [
  { recorder: "audio/mp4", file: "audio/mp4", extension: "m4a" },
  { recorder: "audio/webm;codecs=opus", file: "audio/webm", extension: "webm" },
];

/** The first recording format the browser supports, or undefined when it supports none. */
export function pickRecordingType(
  isSupported: (mimeType: string) => boolean,
): RecordingType | undefined {
  return RECORDING_TYPES.find((type) => isSupported(type.recorder));
}

const two = (n: number) => String(n).padStart(2, "0");

/** «Запись голоса 2026-12-16 08-45.webm»: no colon, so the name is safe in a file and in a link. */
export function recordingName(at: Date, extension: string): string {
  const date = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const time = `${two(at.getHours())}-${two(at.getMinutes())}`;
  return `Запись голоса ${date} ${time}.${extension}`;
}

/** Whether the browser of the Learner can record. */
export function canRecord(): boolean {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices) &&
    typeof MediaRecorder !== "undefined" &&
    pickRecordingType((mimeType) => MediaRecorder.isTypeSupported(mimeType)) !== undefined
  );
}

/** A failure to record; the screen puts it into words. */
export class RecordingFailure extends Error {
  readonly problem: RecordingProblem;

  constructor(problem: RecordingProblem) {
    super(problem);
    this.problem = problem;
  }
}

/** What the browser's error says about the microphone. */
function microphoneProblem(error: unknown): RecordingProblem {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "refused";
  return name === "NotFoundError" ? "noMicrophone" : "failed";
}

export interface Recording {
  /** Ends the recording and gives it as a file. */
  stop: () => Promise<File>;
  /** Drops the recording and lets the microphone go. */
  abort: () => void;
}

/** Asks for the microphone and starts recording; throws a RecordingFailure that says what failed. */
export async function startRecording(bitsPerSecond?: number): Promise<Recording> {
  const type = pickRecordingType((mimeType) => MediaRecorder.isTypeSupported(mimeType));
  if (!type) throw new RecordingFailure("failed");

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    throw new RecordingFailure(microphoneProblem(e));
  }
  const release = () => {
    for (const track of stream.getTracks()) track.stop();
  };

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: type.recorder,
      ...(bitsPerSecond && { audioBitsPerSecond: bitsPerSecond }),
    });
    recorder.start();
  } catch {
    release();
    throw new RecordingFailure("failed");
  }
  const chunks: Blob[] = [];
  let failed = false;
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  recorder.onerror = () => {
    failed = true;
  };

  return {
    stop: () =>
      new Promise((resolve, reject) => {
        const finish = () => {
          release();
          if (failed || chunks.length === 0) {
            reject(new RecordingFailure("failed"));
            return;
          }
          resolve(new File(chunks, recordingName(new Date(), type.extension), { type: type.file }));
        };
        // A recorder that stopped by itself after an error fires no more events.
        if (recorder.state === "inactive") {
          failed = true;
          finish();
          return;
        }
        recorder.onstop = finish;
        recorder.stop();
      }),
    abort: () => {
      recorder.onstop = null;
      recorder.ondataavailable = null;
      if (recorder.state !== "inactive") recorder.stop();
      release();
    },
  };
}
