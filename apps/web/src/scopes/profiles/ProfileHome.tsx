import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { useProfile } from "@/shared/profile.ts";

/** Empty Profile: a single «Загрузить материал» button. Otherwise a hint to pick a Material. */
export function ProfileHome() {
  const { materials, openUpload } = useProfile();

  if (materials.length > 0)
    return (
      <main>
        <Text>Откройте «Меню» и выберите материал.</Text>
      </main>
    );

  return (
    <main>
      <Button type="button" onClick={openUpload}>
        Загрузить материал
      </Button>
    </main>
  );
}
