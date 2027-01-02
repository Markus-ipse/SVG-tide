import {
  AdjustmentsHorizontalIcon,
  CubeTransparentIcon,
  SparklesIcon,
  Square3Stack3DIcon,
} from "@heroicons/react/20/solid";
import { ReactNode } from "react";
import { PanelTab, useStore } from "../state/store";
import { LayersPanel } from "./LayersPanel";
import { EffectStack, ModifierStack } from "./ModifierStack";
import { PropertiesPanel } from "./PropertiesPanel";

const TABS: {
  tab: PanelTab;
  label: string;
  icon: ReactNode;
  content: ReactNode;
}[] = [
  {
    tab: "objects",
    label: "Objects",
    icon: <Square3Stack3DIcon />,
    content: <LayersPanel />,
  },
  {
    tab: "properties",
    label: "Settings",
    icon: <AdjustmentsHorizontalIcon />,
    content: <PropertiesPanel />,
  },
  {
    tab: "modifiers",
    label: "Modifiers",
    icon: <CubeTransparentIcon />,
    content: <ModifierStack />,
  },
  {
    tab: "effects",
    label: "Effects",
    icon: <SparklesIcon />,
    content: <EffectStack />,
  },
];

/**
 * Everything about the document and what is selected. On a phone it is closed,
 * until one of the tabs opens a part of it next to the canvas.
 */
export function Panel() {
  const panel = useStore((s) => s.panel);
  const { openPanel } = useStore.getState();
  return (
    <>
      <aside
        className={`w-72 shrink-0 overflow-y-auto border-l border-neutral-800 bg-neutral-900 tall:h-[45%] tall:w-full tall:border-l-0 tall:border-t ${
          panel ? "" : "compact:hidden"
        }`}
      >
        {TABS.map(({ tab, content }) => (
          <div key={tab} className={tab === panel ? "" : "compact:hidden"}>
            {content}
          </div>
        ))}
      </aside>
      <nav
        aria-label="Panel"
        className="hidden shrink-0 border-l border-neutral-800 bg-neutral-900 compact:flex compact:w-14 compact:flex-col tall:w-full tall:flex-row tall:border-l-0 tall:border-t"
      >
        {TABS.map(({ tab, label, icon }) => (
          <button
            key={tab}
            type="button"
            aria-pressed={tab === panel}
            onClick={() => openPanel(tab === panel ? null : tab)}
            className={`flex h-11 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] [&>svg]:h-5 [&>svg]:w-5 ${
              tab === panel
                ? "bg-neutral-800 text-orange-300"
                : "text-neutral-400"
            }`}
          >
            {icon}
            {label}
          </button>
        ))}
      </nav>
    </>
  );
}
