export { judgeOptions, replyRequest, replyShape } from "./judge.ts";
export {
  answerTask,
  getHint,
  getTrainerStart,
  getWorkoutResult,
  hearTask,
  nextTask,
  prepareRules,
  startWorkout,
} from "./workouts.ts";
export { forgetHelpStatements, hasWordsWithoutHelp, writeWordHelp } from "./wordHelp.ts";
export { drawWordPictures, hasPicturesToDraw, redrawWordPictures } from "./pictures.ts";
export { checkHomeworkPart, listHomework, openHomework, saveHomeworkAnswers } from "./homework.ts";
