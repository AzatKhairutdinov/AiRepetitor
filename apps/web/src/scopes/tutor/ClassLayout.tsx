import { useEffect } from "react";
import { Link, Outlet, useParams } from "react-router";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { rememberClass } from "@/shared/lastOpened.ts";
import { useClasses } from "./classroom.ts";
import { Sheet } from "./Failure.tsx";

/** The screens of one class. The device remembers the class it opened last. */
export function ClassLayout() {
  const classes = useClasses();
  const { classId } = useParams();
  const classroom = classes.find((c) => c.id === classId);
  const id = classroom?.id;

  useEffect(() => {
    if (id) rememberClass(id);
  }, [id]);

  if (!classroom)
    return (
      <Sheet>
        <Text>Этого класса нет.</Text>
        <Button asChild variant="link" size="flush">
          <Link to="/tutor">Открыть мои классы</Link>
        </Button>
      </Sheet>
    );
  return <Outlet context={{ classroom, classes }} />;
}
