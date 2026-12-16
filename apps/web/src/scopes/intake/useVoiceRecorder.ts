import { useEffect, useRef, useState } from "react";
import { REASONS } from "./reasons.ts";
import { type Recording, RecordingFailure, type VoiceState, startRecording } from "./recorder.ts";

const failure = (e: unknown): VoiceState => ({
  kind: "failed",
  reason: e instanceof RecordingFailure ? e.reason : REASONS.recording,
});

/** Records the voice of the Learner; `onRecorded` gets the recording as a file. Leaving the window drops a running recording. */
export function useVoiceRecorder(onRecorded: (file: File) => void) {
  const [state, setState] = useState<VoiceState>({ kind: "idle" });
  const current = useRef<Recording>(undefined);
  const starting = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      current.current?.abort();
      current.current = undefined;
    };
  }, []);

  /** Also the «Повторить» after a refusal. */
  async function start() {
    if (starting.current || current.current) return;
    starting.current = true;
    try {
      const recording = await startRecording();
      if (!alive.current) {
        recording.abort();
        return;
      }
      current.current = recording;
      setState({ kind: "recording" });
    } catch (e) {
      if (alive.current) setState(failure(e));
    } finally {
      starting.current = false;
    }
  }

  async function stop() {
    const recording = current.current;
    if (!recording) return;
    current.current = undefined;
    try {
      const file = await recording.stop();
      if (!alive.current) return;
      onRecorded(file);
      setState({ kind: "idle" });
    } catch (e) {
      if (alive.current) setState(failure(e));
    }
  }

  return { state, start, stop };
}
