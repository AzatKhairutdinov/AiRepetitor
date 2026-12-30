// «Журнал» shows the mistakes of the last 60 days, and the app keeps no older one.
import { throttledLook } from "../orchestration/index.ts";
import { deleteOldMistakes } from "../workouts/index.ts";

export const lookForOldMistakes = throttledLook(
  deleteOldMistakes,
  "Could not delete the old mistakes of class learners",
);
