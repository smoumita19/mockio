type Option<T> = [value: T, label: string, hint?: string];

/** A row of buttons where exactly one is chosen. `label` names the group for screen readers. */
export default function Segmented<T extends string | number>({ label, options, value, onChange, small }: {
  label: string;
  options: Option<T>[];
  value: T;
  onChange: (v: T) => void;
  small?: boolean;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text, hint]) => (
        <button key={v} type="button" title={hint} className={`${small ? 'small' : ''} ${v === value ? 'on' : ''}`.trim()} aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}
