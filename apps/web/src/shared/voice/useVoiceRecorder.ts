import { useEffect, useRef, useState } from "react";
import {
  type Recording,
  RecordingFailure,
  type RecordingProblem,
  startRecording,
  type VoiceState,
} from "./recorder.ts";

interface Options {
  /** A recording stops by itself after this time. */
  maxSeconds?: number;
  bitsPerSecond?: number;
  /** Also gets each failure that `state` shows. */
  onFailed?: (problem: RecordingProblem) => void;
}

/** Records the voice of the Learner; `onRecorded` gets the recording as a file. Leaving the screen drops a running recording. */
export function useVoiceRecorder(
  onRecorded: (file: File) => void,
  { maxSeconds, bitsPerSecond, onFailed }: Options = {},
) {
  const [state, setState] = useState<VoiceState>({ kind: "idle" });
  const current = useRef<Recording>(undefined);
  const starting = useRef(false);
  const alive = useRef(true);
  const limit = useRef<ReturnType<typeof setTimeout>>(undefined);

  const fail = (e: unknown) => {
    const problem = e instanceof RecordingFailure ? e.problem : "failed";
    setState({ kind: "failed", problem });
    onFailed?.(problem);
  };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(limit.current);
      current.current?.abort();
      current.current = undefined;
    };
  }, []);

  /** Also the «Повторить» after a refusal. */
  async function start() {
    if (starting.current || current.current) return;
    starting.current = true;
    try {
      const recording = await startRecording(bitsPerSecond);
      if (!alive.current) {
        recording.abort();
        return;
      }
      current.current = recording;
      if (maxSeconds) limit.current = setTimeout(() => void stop(), maxSeconds * 1000);
      setState({ kind: "recording" });
    } catch (e) {
      if (alive.current) fail(e);
    } finally {
      starting.current = false;
    }
  }

  async function stop() {
    const recording = current.current;
    if (!recording) return;
    current.current = undefined;
    clearTimeout(limit.current);
    try {
      const file = await recording.stop();
      if (!alive.current) return;
      onRecorded(file);
      setState({ kind: "idle" });
    } catch (e) {
      if (alive.current) fail(e);
    }
  }

  return { state, start, stop };
}
