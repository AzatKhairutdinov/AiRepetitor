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
export {
  checkHomeworkPart,
  listHomework,
  openHomework,
  remakeClassHomework,
  saveHomeworkAnswers,
} from "./homework.ts";
export {
  classMistakes,
  classPractice,
  deleteOldMistakes,
  forgetMemberMistakes,
} from "./journal.ts";
