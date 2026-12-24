import { ReactNode, useRef, useState } from "react";

const format = (n: number) => String(Math.round(n * 1000) / 1000);

const decimals = (step: number) => {
  const text = String(step);
  return text.includes(".") ? text.length - text.indexOf(".") - 1 : 0;
};

export function Row({
  label,
  isGroup = false,
  children,
}: {
  label: ReactNode;
  /** For several buttons: a click on the label would press the first one. */
  isGroup?: boolean;
  children: ReactNode;
}) {
  const Tag = isGroup ? "div" : "label";
  return (
    <Tag className="flex min-h-7 items-center gap-2 text-xs">
      <span className="w-24 shrink-0 truncate text-neutral-400">{label}</span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        {children}
      </span>
    </Tag>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  onChange(value: number): void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  suffix?: string;
}

/** Number input. Drag the label sideways to scrub the value, Blender-style. */
export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  integer,
  suffix,
}: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const scrub = useRef<{ x: number; value: number } | null>(null);

  const commit = (n: number) => {
    if (!Number.isFinite(n)) return;
    if (integer) n = Math.round(n);
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    n = Number(n.toFixed(Math.max(3, decimals(step))));
    if (n !== value) onChange(n);
  };

  return (
    <div className="flex min-h-7 items-center gap-2 text-xs">
      <span
        className="w-24 shrink-0 cursor-ew-resize touch-none select-none truncate text-neutral-400 hover:text-neutral-200"
        title="Drag to change"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          scrub.current = { x: e.clientX, value };
        }}
        onPointerMove={(e) => {
          if (!scrub.current) return;
          const delta =
            Math.round(e.clientX - scrub.current.x) *
            step *
            (e.shiftKey ? 10 : 1);
          commit(
            Number((scrub.current.value + delta).toFixed(decimals(step) + 2)),
          );
        }}
        onPointerUp={() => (scrub.current = null)}
        onPointerCancel={() => (scrub.current = null)}
      >
        {label}
      </span>
      <span className="relative min-w-0 flex-1">
        <input
          aria-label={label}
          className="w-full rounded bg-neutral-800 px-2 py-1 tabular-nums text-neutral-100 outline-none ring-1 ring-transparent hover:bg-neutral-700 focus:bg-neutral-950 focus:ring-orange-500"
          inputMode="decimal"
          value={draft ?? format(value)}
          onFocus={(e) => {
            setDraft(format(value));
            e.currentTarget.select();
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = Number(e.target.value.replace(",", "."));
            if (e.target.value.trim() !== "") commit(n);
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const next =
                value +
                (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
              commit(Number(next.toFixed(decimals(step) + 2)));
              setDraft(null);
            }
          }}
        />
        {suffix && draft === null && (
          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-neutral-500">
            {suffix}
          </span>
        )}
      </span>
    </div>
  );
}

/** Multi-line text input; grows with its content. */
export function TextAreaField({
  id,
  label,
  value,
  maxLength,
  onChange,
}: {
  id?: string;
  label: string;
  value: string;
  maxLength?: number;
  onChange(v: string): void;
}) {
  return (
    <div className="flex items-start gap-2 py-0.5 text-xs">
      <label htmlFor={id} className="w-24 shrink-0 pt-1 text-neutral-400">
        {label}
      </label>
      <textarea
        id={id}
        aria-label={label}
        rows={Math.min(8, Math.max(1, value.split("\n").length))}
        className="min-w-0 flex-1 resize-none rounded bg-neutral-800 px-2 py-1 text-neutral-100 outline-none ring-1 ring-transparent hover:bg-neutral-700 focus:bg-neutral-950 focus:ring-orange-500"
        value={value}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.blur();
        }}
      />
    </div>
  );
}

export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange(v: boolean): void;
}) {
  return (
    <Row label={label}>
      <input
        type="checkbox"
        className="h-4 w-4 accent-orange-500"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
      />
    </Row>
  );
}

export function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange(v: string): void;
}) {
  return (
    <Row label={label}>
      <select
        className="w-full rounded bg-neutral-800 px-1.5 py-1 text-neutral-100 outline-none hover:bg-neutral-700"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Row>
  );
}

/** Colour with an on/off switch (off = "none"). */
export function ColorField({
  label,
  value,
  fallback,
  onChange,
}: {
  label: string;
  value: string | null;
  fallback: string;
  onChange(v: string | null): void;
}) {
  return (
    <Row label={label}>
      <input
        type="checkbox"
        className="h-4 w-4 accent-orange-500"
        title={
          value ? `Remove ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`
        }
        checked={value !== null}
        onChange={(e) => onChange(e.target.checked ? fallback : null)}
      />
      {value !== null ? (
        <>
          <input
            type="color"
            aria-label={`${label} colour`}
            className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
            value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
            onChange={(e) => onChange(e.target.value)}
          />
          <span className="font-mono text-neutral-400">{value}</span>
        </>
      ) : (
        <span className="text-neutral-500">None</span>
      )}
    </Row>
  );
}

/** A colour that is always set (no "none"), e.g. a shadow colour. */
export function ColorInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange(v: string): void;
}) {
  return (
    <Row label={label}>
      <input
        type="color"
        aria-label={label}
        className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="font-mono text-neutral-400">{value}</span>
    </Row>
  );
}

export function IconButton({
  title,
  onClick,
  children,
  active,
  disabled,
  className = "",
}: {
  title: string;
  onClick(): void;
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded text-neutral-300 hover:bg-neutral-700 hover:text-white disabled:pointer-events-none disabled:opacity-30 [&>svg]:h-4 [&>svg]:w-4 ${
        active ? "bg-orange-500 text-white hover:bg-orange-500" : ""
      } ${className}`}
    >
      {children}
    </button>
  );
}

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-neutral-800">
      <header className="flex h-9 items-center justify-between px-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {title}
        </h2>
        {action}
      </header>
      <div className="px-3 pb-3">{children}</div>
    </section>
  );
}

/** A few options side by side, one of them chosen. */
export function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; title?: string }[];
  onChange(v: T): void;
}) {
  return (
    <span
      role="group"
      aria-label={label}
      className="flex h-7 shrink-0 items-center rounded bg-neutral-800 p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`h-6 whitespace-nowrap rounded px-2 text-xs ${
            o.value === value
              ? "bg-neutral-600 text-white"
              : "text-neutral-400 hover:text-white"
          }`}
        >
          {o.label}
        </button>
      ))}
    </span>
  );
}
