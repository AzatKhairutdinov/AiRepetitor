import { Route, Routes } from "react-router";
import { authClient } from "./auth.ts";
import { ChooseLanguage } from "./screens/ChooseLanguage.tsx";
import { ChooseProfile } from "./screens/ChooseProfile.tsx";
import { MaterialCard } from "./screens/MaterialCard.tsx";
import { ProfileHome } from "./screens/ProfileHome.tsx";
import { ProfileLayout } from "./screens/ProfileLayout.tsx";
import { SignIn } from "./screens/SignIn.tsx";
import { SourceTextView } from "./screens/SourceTextView.tsx";
import { TeamCosts } from "./screens/TeamCosts.tsx";
import { TeamFlows } from "./screens/TeamFlows.tsx";
import { TeamSettings } from "./screens/TeamSettings.tsx";
import { TextbookScreen } from "./screens/TextbookScreen.tsx";

export function App() {
  const { data: session, isPending } = authClient.useSession();

  if (isPending) return <main>Загрузка…</main>;
  if (!session) return <SignIn />;

  return (
    <Routes>
      <Route path="/" element={<ChooseProfile />} />
      <Route path="/languages" element={<ChooseLanguage />} />
      <Route path="/team/flows" element={<TeamFlows />} />
      <Route path="/team/costs" element={<TeamCosts />} />
      <Route path="/team/settings" element={<TeamSettings />} />
      <Route path="/profiles/:profileId" element={<ProfileLayout />}>
        <Route index element={<ProfileHome />} />
        <Route path="textbook" element={<TextbookScreen />} />
        <Route path="materials/:materialId" element={<MaterialCard />} />
        <Route path="sources/:sourceId" element={<SourceTextView />} />
      </Route>
    </Routes>
  );
}
