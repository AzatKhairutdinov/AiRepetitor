// What a picture of a rule draws at each place (`PicturePlace` of specs/main.tsp), in Russian. A
// screen reader reads it in the lesson, and the Методист reads it in the text of the lesson.
export const PICTURE_PLACES = {
  on: "точка на предмете",
  above: "точка над предметом",
  below: "точка под предметом",
  inside: "точка внутри предмета",
  left: "точка слева от предмета",
  right: "точка справа от предмета",
  near: "точка рядом с предметом",
  far: "точка далеко от предмета",
  between: "точка между двумя предметами",
  front: "точка перед предметом",
  behind: "точка за предметом",
  opposite: "точка напротив предмета",
  corner: "точка в углу",
  towards: "стрелка к человеку",
  away: "стрелка от человека",
} as const;
