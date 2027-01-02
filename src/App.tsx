import { Canvas } from "./ui/Canvas";
import { Panel } from "./ui/Panel";
import { Toolbar } from "./ui/Toolbar";
import { TopBar } from "./ui/TopBar";
import { useShortcuts } from "./ui/useShortcuts";

export default function App() {
  useShortcuts();
  return (
    <div className="flex h-full flex-col bg-neutral-900 text-neutral-200">
      <TopBar />
      <div className="flex min-h-0 flex-1 tall:flex-col">
        <Toolbar />
        <main className="min-h-0 min-w-0 flex-1">
          <Canvas />
        </main>
        <Panel />
      </div>
    </div>
  );
}
