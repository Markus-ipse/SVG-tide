import { ReactNode } from "react";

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
    <Tag className="flex min-h-7 items-center gap-2 text-xs coarse:min-h-10">
      <span className="w-24 shrink-0 truncate text-neutral-400">{label}</span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        {children}
      </span>
    </Tag>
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
        className="h-4 w-4 accent-orange-500 coarse:h-6 coarse:w-6"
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
  none = "None",
  onChange,
}: {
  label: string;
  value: string | null;
  fallback: string;
  /** What it says when it is off. */
  none?: string;
  onChange(v: string | null): void;
}) {
  return (
    <Row label={label}>
      <input
        type="checkbox"
        className="h-4 w-4 accent-orange-500 coarse:h-6 coarse:w-6"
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
            className="h-6 w-8 coarse:h-8 coarse:w-12 cursor-pointer rounded border-0 bg-transparent p-0"
            value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
            onChange={(e) => onChange(e.target.value)}
          />
          <span className="font-mono text-neutral-400">{value}</span>
        </>
      ) : (
        <span className="text-neutral-500">{none}</span>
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
        className="h-6 w-8 coarse:h-8 coarse:w-12 cursor-pointer rounded border-0 bg-transparent p-0"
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
      className={`flex h-7 w-7 shrink-0 coarse:h-9 coarse:w-9 items-center justify-center rounded text-neutral-300 hover:bg-neutral-700 hover:text-white disabled:pointer-events-none disabled:opacity-30 [&>svg]:h-4 [&>svg]:w-4 ${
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
  className = "",
  onChange,
}: {
  label: string;
  value: T;
  className?: string;
  options: { value: T; label: string; title?: string }[];
  onChange(v: T): void;
}) {
  return (
    <span
      role="group"
      aria-label={label}
      className={`flex h-7 shrink-0 items-center rounded bg-neutral-800 p-0.5 coarse:h-9 ${className}`}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`h-6 whitespace-nowrap rounded px-2 text-xs coarse:h-8 ${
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

/** A hint that is different with a mouse and keyboard and with a finger. */
export const Hint = ({ mouse, touch }: { mouse: string; touch: string }) => (
  <>
    <span className="coarse:hidden">{mouse}</span>
    <span className="hidden coarse:inline">{touch}</span>
  </>
);
