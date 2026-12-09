import { useStore } from "../state/store";
import { IconButton } from "./fields";
import { TOOL_ICONS } from "./icons";
import { TOOLS } from "./tools";

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  return (
    <nav className="flex w-11 shrink-0 flex-col items-center gap-1 border-r border-neutral-800 bg-neutral-900 py-2">
      {TOOLS.map((t) => (
        <IconButton
          key={t.tool}
          title={`${t.label} (${t.key})`}
          active={tool === t.tool}
          onClick={() => setTool(t.tool)}
          className="!h-8 !w-8 [&>svg]:!h-5 [&>svg]:!w-5"
        >
          {TOOL_ICONS[t.tool]}
        </IconButton>
      ))}
    </nav>
  );
}
