import { Picker } from "@/components/kit/picker.tsx";
import { Text } from "@/components/ui/text.tsx";
import { useClass, useLanguageName } from "./classroom.ts";

/** The name of the class as the heading of the page: it switches between the classes. */
export function ClassPicker({ view = "" }: { view?: "" | "/journal" }) {
  const { classroom, classes } = useClass();
  const languageName = useLanguageName();
  const items = [
    ...classes.map((c) => ({
      id: c.id,
      label: c.name,
      hint: languageName(c.language),
      current: c.id === classroom.id,
      to: `/tutor/classes/${c.id}${view}`,
    })),
    { id: "new", label: "Завести новый класс", to: "/tutor/classes/new" },
  ];
  return (
    <Text as="h1" variant="title">
      <Picker size="title" items={items}>
        <span className="sr-only">Класс: </span>
        {classroom.name}
      </Picker>
    </Text>
  );
}
