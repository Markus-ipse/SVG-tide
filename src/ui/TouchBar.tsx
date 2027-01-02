import {
  ArrowUturnLeftIcon,
  CheckIcon,
  EyeSlashIcon,
  Square2StackIcon,
  SquaresPlusIcon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/20/solid";
import { ReactNode } from "react";
import { useSelectedObject, useSidePick, useStore } from "../state/store";
import { deletePicked, switchCorner } from "./actions";
import { TOOL_ICONS } from "./icons";

/** A canvas that is low has room at its sides, for a column of icons. */
const useIsLow = () =>
  useStore(({ viewport: { width, height } }) => height < Math.min(width, 500));

function BarButton({
  icon,
  label,
  short = label,
  active,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  /** What is written on it, when the whole label is too long. */
  short?: string;
  active?: boolean;
  onClick(): void;
}) {
  const isLow = useIsLow();
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-10 items-center gap-1.5 whitespace-nowrap rounded px-2 text-xs [&>svg]:h-5 [&>svg]:w-5 ${
        active ? "bg-orange-500 text-white" : "text-neutral-200"
      }`}
    >
      {icon}
      {!isLow && short}
    </button>
  );
}

const MoreButton = () => {
  const picksMore = useStore((s) => s.picksMore);
  const { setPicksMore } = useStore.getState();
  return (
    <BarButton
      icon={<SquaresPlusIcon />}
      label="Select more"
      active={picksMore}
      onClick={() => setPicksMore(!picksMore)}
    />
  );
};

/** What the selection, or a mode, needs keys or a double-click for. */
function SelectionButtons() {
  const object = useSelectedObject();
  const pick = useSidePick();
  const selectedIds = useStore((s) => s.selectedIds);
  const selectedPoint = useStore((s) => s.selectedPoint);
  const picksMore = useStore((s) => s.picksMore);
  const store = useStore.getState;
  if (pick)
    return (
      <>
        <MoreButton />
        {pick.sides.length > 0 && (
          <BarButton
            icon={<EyeSlashIcon />}
            label="Hide"
            onClick={deletePicked}
          />
        )}
        <BarButton
          icon={<CheckIcon />}
          label="Done"
          onClick={() => store().pickSides(null)}
        />
      </>
    );
  const point =
    object?.shape.kind === "spline" && selectedPoint !== null
      ? object.shape.points[selectedPoint]
      : undefined;
  if (object && point)
    return (
      <>
        <BarButton
          icon={
            point.corner ? (
              <span className="h-3 w-3 rounded-full border-2" />
            ) : (
              <span className="h-2.5 w-2.5 rotate-45 border-2" />
            )
          }
          label={point.corner ? "Make smooth" : "Make corner"}
          onClick={() => switchCorner(object.id, selectedPoint!)}
        />
        <BarButton
          icon={<TrashIcon />}
          label="Delete point"
          onClick={deletePicked}
        />
      </>
    );
  if (selectedIds.length === 0) return picksMore ? <MoreButton /> : null;
  return (
    <>
      <MoreButton />
      <BarButton
        icon={<Square2StackIcon />}
        label="Duplicate"
        onClick={() => store().duplicateObjects(selectedIds)}
      />
      <BarButton icon={<TrashIcon />} label="Delete" onClick={deletePicked} />
    </>
  );
}

/**
 * Buttons over the canvas for what is done with the keyboard or a double-click
 * elsewhere. Only there when it is used with a finger.
 */
export function TouchBar({
  drawn,
  isTapping,
  onDropLast,
  onFinish,
  onCancel,
}: {
  /** How many points Pen or Curve have so far. */
  drawn: number;
  /** If a tap now can be the second one of a double tap on the canvas. */
  isTapping(e: React.MouseEvent): boolean;
  onDropLast(): void;
  onFinish(closed: boolean): void;
  onCancel(): void;
}) {
  const isSelecting = useStore((s) => s.tool === "select");
  const isLow = useIsLow();
  return (
    <div
      role="toolbar"
      aria-label="Selection"
      // the first tap can have brought the button under the finger
      onClickCapture={(e) => isTapping(e) && e.stopPropagation()}
      className={`absolute hidden rounded-lg bg-neutral-900/90 p-1 shadow-lg ring-1 ring-neutral-700 coarse:flex coarse:empty:hidden ${
        isLow
          ? "right-1 top-1/2 max-h-full -translate-y-1/2 flex-col overflow-y-auto"
          : "bottom-2 left-1/2 max-w-full -translate-x-1/2 overflow-x-auto"
      }`}
    >
      {drawn > 0 ? (
        <>
          <BarButton
            icon={<ArrowUturnLeftIcon />}
            label="Undo point"
            short="Undo"
            onClick={onDropLast}
          />
          {drawn > 2 && (
            <BarButton
              icon={TOOL_ICONS.polygon}
              label="Close shape"
              short="Close"
              onClick={() => onFinish(true)}
            />
          )}
          {drawn > 1 && (
            <BarButton
              icon={<CheckIcon />}
              label="Finish"
              onClick={() => onFinish(false)}
            />
          )}
          <BarButton icon={<XMarkIcon />} label="Cancel" onClick={onCancel} />
        </>
      ) : (
        isSelecting && <SelectionButtons />
      )}
    </div>
  );
}
