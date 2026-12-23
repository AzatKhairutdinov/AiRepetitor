import { useTeamListFlows } from "@airepetitor/contract/react-query";
import { type LikeC4ViewId, ReactLikeC4 } from "likec4:react";
import type { DiagramApi } from "likec4/react";
import { type ComponentProps, useCallback, useRef, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { ListPage } from "@/components/kit/list-page.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { useTheme } from "@/shared/theme.ts";

type MapProps = ComponentProps<typeof ReactLikeC4>;

/** The engineering view is the only view of «Инженерия»; every other view of the model is «Бизнес». */
const ENGINEERING_VIEW = "engineering";
/** The view the page opens on: the three products and their scopes. */
const BUSINESS_VIEW = "index";

const SECTIONS = [
  { title: "Бизнес", viewId: BUSINESS_VIEW },
  { title: "Инженерия", viewId: ENGINEERING_VIEW },
] as const;

/** Team page: the system map of `architecture/`, drawn by LikeC4, in two sections. */
export function TeamMap() {
  const { data: res, isError } = useTeamListFlows();
  const [viewId, setViewId] = useState<string>(BUSINESS_VIEW);
  // Without it the map follows the device, not the choice of the Learner.
  const [theme] = useTheme();
  // The cards open from a click on the canvas, through the diagram's own interface.
  const diagram = useRef<DiagramApi | null>(null);
  // The callbacks keep their identity between renders, so a switch of the section does not make the
  // diagram take them for new ones.
  const onNavigateTo = useCallback<NonNullable<MapProps["onNavigateTo"]>>(
    (id) => setViewId(id),
    [],
  );
  const onInitialized = useCallback<NonNullable<MapProps["onInitialized"]>>((init) => {
    diagram.current = init.diagram;
  }, []);
  const onNodeClick = useCallback<NonNullable<MapProps["onNodeClick"]>>((node) => {
    if (node.modelRef) diagram.current?.openElementDetails(node.modelRef);
  }, []);
  const onEdgeClick = useCallback<NonNullable<MapProps["onEdgeClick"]>>(
    (edge) => diagram.current?.openRelationshipDetails(edge.id),
    [],
  );

  if (isError || (res && res.status !== 200))
    return (
      <main>
        <EmptyState title="Страница только для команды" action={<Link to="/">К профилям</Link>} />
      </main>
    );
  if (!res)
    return (
      <main>
        <Loading />
      </main>
    );

  // The section follows the view, so a move to the engineering view from a card or the search
  // switches the section too.
  const inEngineering = viewId === ENGINEERING_VIEW;

  return (
    <ListPage
      title="Карта системы"
      actions={SECTIONS.map((s) => {
        const current = (s.viewId === ENGINEERING_VIEW) === inEngineering;
        return (
          <Button
            key={s.title}
            type="button"
            size="sm"
            variant={current ? "default" : "outline"}
            aria-pressed={current}
            onClick={() => setViewId(s.viewId)}
          >
            {s.title}
          </Button>
        );
      })}
    >
      <div className="h-160 overflow-hidden rounded-panel border border-border">
        <ReactLikeC4
          viewId={viewId as LikeC4ViewId}
          onNavigateTo={onNavigateTo}
          onInitialized={onInitialized}
          onNodeClick={onNodeClick}
          onEdgeClick={onEdgeClick}
          enableElementDetails
          enableRelationshipDetails
          enableRelationshipBrowser
          enableDynamicViewWalkthrough
          enableFocusMode
          enableSearch
          enableNotations
          showNavigationButtons
          controls
          background="transparent"
          colorScheme={theme}
        />
      </div>
    </ListPage>
  );
}
