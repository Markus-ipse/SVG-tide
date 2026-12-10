import { Canvas } from "./ui/Canvas";
import { LayersPanel } from "./ui/LayersPanel";
import { EffectStack, ModifierStack } from "./ui/ModifierStack";
import { PropertiesPanel } from "./ui/PropertiesPanel";
import { Toolbar } from "./ui/Toolbar";
import { TopBar } from "./ui/TopBar";
import { useShortcuts } from "./ui/useShortcuts";

export default function App() {
  useShortcuts();
  return (
    <div className="flex h-full flex-col bg-neutral-900 text-neutral-200">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Toolbar />
        <main className="min-w-0 flex-1">
          <Canvas />
        </main>
        <aside className="w-72 shrink-0 overflow-y-auto border-l border-neutral-800 bg-neutral-900">
          <LayersPanel />
          <PropertiesPanel />
          <ModifierStack />
          <EffectStack />
        </aside>
      </div>
    </div>
  );
}
