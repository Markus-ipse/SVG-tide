import { EyeSlashIcon, XMarkIcon } from "@heroicons/react/20/solid";
import { ModifierInstance, SceneObject } from "../core/document";
import { SideLook, Sides } from "../core/geometry";
import { isHexColor } from "../effects/types";
import { isSameLook, smoothSide, withLook } from "../core/sides";
import { useSidePick, useStore } from "../state/store";
import { ColorField, Hint, IconButton, Row, Toggle } from "./fields";

/** The sides with a look of their own, together when they have the same. */
function groupsOf(sides: Sides) {
  const groups: { look: SideLook; keys: string[] }[] = [];
  for (const [key, look] of Object.entries(sides)) {
    const same = groups.find((group) => isSameLook(group.look, look));
    if (same) same.keys.push(key);
    else groups.push({ look, keys: [key] });
  }
  return groups;
}

/** Pick sides of an extruded shape on the canvas, to hide or colour them. */
export function SidesField({
  object,
  modifier,
  label,
}: {
  object: SceneObject;
  modifier: ModifierInstance;
  label: string;
}) {
  const store = useStore.getState;
  const shapeFill = object.style.fill;
  const pick = useSidePick();
  const picked = pick?.modifierId === modifier.id ? pick.sides : null;
  const sides = modifier.params.sides as Sides;
  const pickSides = (sides: string[]) => {
    store().setTool("select");
    store().pickSides({ modifierId: modifier.id, sides });
  };
  /** How many there are for the viewer: a curve is one side. */
  const count = (keys: string[]) => {
    const found = new Set(keys.map((k) => smoothSide(object.shape, k).join()));
    return `${found.size} ${found.size === 1 ? "side" : "sides"}`;
  };
  /** Without the shape on the canvas there is nothing to click. */
  const canPick = object.visible && modifier.enabled;
  const looks = picked?.map((key) => sides[key] ?? {}) ?? [];

  return (
    <>
      <Row label={label} isGroup>
        <button
          type="button"
          aria-pressed={picked !== null}
          disabled={!canPick}
          title={
            canPick
              ? "Pick sides on the canvas, to hide them or give them a colour"
              : "Show the object and turn on the modifier to pick sides"
          }
          onClick={() => (picked ? store().pickSides(null) : pickSides([]))}
          className={`h-6 flex-1 rounded px-2 coarse:h-9 disabled:opacity-30 ${
            picked
              ? "bg-orange-500 text-white"
              : "bg-neutral-800 text-neutral-200 hover:bg-neutral-700"
          }`}
        >
          {picked ? "Done" : "Pick on canvas"}
        </button>
      </Row>
      {picked?.length === 0 && (
        <p className="py-1 text-xs leading-relaxed text-neutral-500">
          <Hint
            mouse="Click a side on the canvas. Hold Shift to pick several."
            touch="Tap a side on the canvas. Turn on Select more to pick several."
          />
        </p>
      )}
      {picked && picked.length > 0 && (
        <>
          <Toggle
            label={`Show ${count(picked)}`}
            value={looks.every((look) => !look.hidden)}
            onChange={(isShown) => store().setSideLook({ hidden: !isShown })}
          />
          <ColorField
            label="Side fill"
            none="Same as the shape"
            value={looks[0].fill ?? null}
            fallback={isHexColor(shapeFill) ? shapeFill : "#38bdf8"}
            onChange={(fill) =>
              store().setSideLook(
                { fill: fill ?? undefined },
                // one undo step for a drag in the colour picker
                fill && looks[0].fill
                  ? `${modifier.id}:${picked.join()}`
                  : undefined,
              )
            }
          />
        </>
      )}
      {groupsOf(sides).map(({ look, keys }) => (
        <div
          key={keys.join()}
          className="flex h-7 items-center gap-1 text-xs text-neutral-300 coarse:h-10"
        >
          <button
            type="button"
            title="Pick these sides"
            disabled={!canPick}
            onClick={() => pickSides(keys)}
            className="flex h-6 min-w-0 flex-1 items-center gap-2 rounded px-1 text-left hover:bg-neutral-800"
          >
            {look.hidden ? (
              <EyeSlashIcon className="h-4 w-4 shrink-0 text-neutral-500" />
            ) : (
              <span
                className="h-4 w-4 shrink-0 rounded border border-neutral-600"
                style={{ background: look.fill }}
              />
            )}
            {count(keys)} {look.hidden ? "hidden" : look.fill}
          </button>
          <IconButton
            title="Make these sides like the others"
            onClick={() =>
              store().updateItem("modifiers", object.id, modifier.id, (m) => {
                m.params.sides = withLook(sides, keys, {
                  fill: undefined,
                  hidden: undefined,
                });
              })
            }
          >
            <XMarkIcon />
          </IconButton>
        </div>
      ))}
    </>
  );
}
