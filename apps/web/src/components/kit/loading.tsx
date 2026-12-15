/** The wait message of a screen that loads: the text "Загрузка…". */
import type * as React from "react";
import { Text } from "../ui/text.tsx";

function Loading(props: Omit<React.ComponentProps<typeof Text>, "children" | "variant">) {
  return (
    <Text data-slot="loading" variant="muted" role="status" {...props}>
      Загрузка…
    </Text>
  );
}

export { Loading };
