interface SegmentedProps<T extends string> {
  label: string;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  value: T;
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedProps<T>) {
  return (
    <fieldset className="border-line inline-flex rounded-full border bg-white p-0.5 text-sm">
      <legend className="sr-only">{label}</legend>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            aria-pressed={active}
            className={`rounded-full px-3 py-1 transition-colors ${
              active ? "bg-ink text-paper" : "text-muted hover:text-ink"
            }`}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            {option.label}
          </button>
        );
      })}
    </fieldset>
  );
}
