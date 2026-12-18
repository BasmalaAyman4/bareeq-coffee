import { useId, useState } from 'react';
import { UIButton } from './button';
import { SearchInput } from './search-input';

export function MultiSelectCheckbox({
  options,
  value,
  onChange,
  placeholder,
  searchLabel,
  selectAllLabel,
  removeLabel,
  emptyLabel,
}: {
  options: { id: string; label: string; retainedOnly?: boolean }[];
  value: string[];
  onChange: (value: string[]) => void;
  placeholder: string;
  searchLabel: string;
  selectAllLabel: string;
  removeLabel: (label: string) => string;
  emptyLabel: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const eligible = options.filter((option) => !option.retainedOnly);
  const visible = options.filter(
    (option) =>
      (!option.retainedOnly || value.includes(option.id)) &&
      option.label.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const allSelected =
    eligible.length > 0 &&
    eligible.every((option) => value.includes(option.id));
  const toggle = (items: string[], selected: boolean) =>
    onChange(
      selected
        ? [...new Set([...value, ...items])]
        : value.filter((item) => !items.includes(item)),
    );

  return (
    <div
      className="grid gap-2 rounded-xl border border-[#CFC2B7] p-2"
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation();
          setOpen(false);
          document.getElementById(id + '-trigger')?.focus();
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {options
          .filter((option) => value.includes(option.id))
          .map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => toggle([option.id], false)}
              aria-label={removeLabel(option.label)}
              className="rounded-full bg-[#F8F0EE] px-2 py-1 text-xs text-[#741F28]"
            >
              {option.label} <span aria-hidden="true">×</span>
            </button>
          ))}
        <UIButton
          id={id + '-trigger'}
          size="xs"
          tone="secondary"
          type="button"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => {
            setOpen(!open);
            setSearch('');
          }}
        >
          {placeholder}
        </UIButton>
      </div>
      {open && (
        <div id={id} className="grid gap-2 border-t border-[#E7DFD8] pt-2">
          <SearchInput
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {eligible.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input
                className="accent-[#741F28]"
                type="checkbox"
                checked={allSelected}
                onChange={(event) =>
                  toggle(
                    eligible.map((option) => option.id),
                    event.target.checked,
                  )
                }
              />
              {selectAllLabel}
            </label>
          )}
          <div className="grid max-h-36 gap-2 overflow-y-auto">
            {visible.map((option) => (
              <label
                key={option.id}
                className="flex items-center gap-2 text-sm"
              >
                <input
                  className="accent-[#741F28]"
                  type="checkbox"
                  checked={value.includes(option.id)}
                  onChange={(event) =>
                    toggle([option.id], event.target.checked)
                  }
                />
                {option.label}
              </label>
            ))}
            {!visible.length && (
              <p className="text-xs text-[#7A6E68]">{emptyLabel}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
