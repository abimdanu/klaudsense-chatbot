import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, Search } from "lucide-react";

export interface RichSelectOptionBadge {
  label: string;
  tone?: "accent" | "muted";
}

export interface RichSelectOption<T extends string = string> {
  value: T;
  label: string;
  sublabel?: string;
  group?: string;
  disabled?: boolean;
  badges?: RichSelectOptionBadge[];
  icon?: React.ReactNode;
}

export interface RichSelectProps<T extends string = string> {
  id?: string;
  ariaLabel?: string;
  value: T | "";
  onChange: (value: T) => void;
  options: RichSelectOption<T>[];
  placeholder?: string;
  disabled?: boolean;
  searchable?: boolean;
  className?: string;
}

export function RichSelect<T extends string = string>({
  id,
  ariaLabel,
  value,
  onChange,
  options,
  placeholder = "Select an option...",
  disabled = false,
  searchable,
  className = "",
}: RichSelectProps<T>) {
  const generatedId = useId();
  const listboxId = `${id ?? generatedId}-listbox`;
  const searchInputId = `${id ?? generatedId}-search`;

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);

  const showSearch = searchable ?? options.length > 6;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!showSearch || !trimmed) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(trimmed) ||
        (opt.sublabel?.toLowerCase().includes(trimmed) ?? false) ||
        (opt.group?.toLowerCase().includes(trimmed) ?? false)
    );
  }, [options, query, showSearch]);

  const groupedSections = useMemo(() => {
    const sectionMap = new Map<string, RichSelectOption<T>[]>();
    for (const opt of filteredOptions) {
      const groupKey = opt.group ?? "";
      const list = sectionMap.get(groupKey) ?? [];
      list.push(opt);
      sectionMap.set(groupKey, list);
    }
    return Array.from(sectionMap.entries()).map(([group, items]) => ({
      group,
      items,
    }));
  }, [filteredOptions]);

  const flatVisibleOptions = useMemo(
    () => groupedSections.flatMap((section) => section.items),
    [groupedSections]
  );

  const enabledIndices = useMemo(() => {
    const indices: number[] = [];
    flatVisibleOptions.forEach((opt, index) => {
      if (!opt.disabled) indices.push(index);
    });
    return indices;
  }, [flatVisibleOptions]);

  function openMenu() {
    if (disabled) return;
    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenUpward(spaceBelow < 300 && rect.top > spaceBelow);
    }
    setQuery("");
    const currentSelectedIndex = options.findIndex(
      (opt) => opt.value === value && !opt.disabled
    );
    const firstEnabledIndex = options.findIndex((opt) => !opt.disabled);
    setActiveIndex(
      currentSelectedIndex >= 0 ? currentSelectedIndex : firstEnabledIndex
    );
    setOpen(true);
  }

  function closeMenu(returnFocus = false) {
    setOpen(false);
    setQuery("");
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }

  function selectOption(option: RichSelectOption<T>) {
    if (option.disabled) return;
    onChange(option.value);
    closeMenu(true);
  }

  useEffect(() => {
    if (!open) return;

    function handleMouseDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        closeMenu(false);
      }
    }

    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [open]);

  useEffect(() => {
    if (open && showSearch) {
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  }, [open, showSearch]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const activeOpt = flatVisibleOptions[activeIndex];
    if (!activeOpt) return;
    const key = `${activeOpt.group ?? ""}::${activeOpt.value}`;
    optionRefs.current[key]?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, flatVisibleOptions]);

  function moveActive(step: 1 | -1) {
    if (enabledIndices.length === 0) return;
    const currentPos = enabledIndices.indexOf(activeIndex);
    if (currentPos === -1) {
      setActiveIndex(
        step === 1 ? enabledIndices[0] : enabledIndices[enabledIndices.length - 1]
      );
      return;
    }
    const nextPos =
      (currentPos + step + enabledIndices.length) % enabledIndices.length;
    setActiveIndex(enabledIndices[nextPos]);
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (disabled) return;

    if (!open) {
      if (
        event.key === "ArrowDown" ||
        event.key === "ArrowUp" ||
        event.key === "Enter" ||
        event.key === " "
      ) {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu(true);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActive(1);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(-1);
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const target =
        activeIndex >= 0 ? flatVisibleOptions[activeIndex] : undefined;
      if (target && !target.disabled) {
        selectOption(target);
      }
      return;
    }

    if (event.key === "Tab") {
      closeMenu(false);
    }
  }

  let runningFlatIndex = -1;

  return (
    <div
      ref={containerRef}
      onKeyDown={handleKeyDown}
      className={`relative ${className}`}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 px-3.5 py-2.5 text-left text-sm text-slate-100 transition-colors hover:border-slate-700 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-55"
      >
        <span
          className={`flex min-w-0 items-center gap-2 ${
            selectedOption ? "text-slate-100" : "text-slate-400"
          }`}
        >
          {selectedOption?.icon}
          <span className="min-w-0 truncate">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronsUpDown
          className="h-4 w-4 shrink-0 text-slate-400"
          strokeWidth={1.5}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          className={`absolute left-0 z-50 w-full min-w-[240px] rounded-xl border border-slate-800 bg-slate-900/95 p-1.5 shadow-2xl shadow-black/50 backdrop-blur-md ${
            openUpward ? "bottom-full mb-1.5" : "top-full mt-1.5"
          }`}
        >
          {showSearch && (
            <div className="mb-1.5 border-b border-slate-800/80 px-1.5 pb-1.5">
              <label htmlFor={searchInputId} className="sr-only">
                Filter options
              </label>
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  id={searchInputId}
                  type="text"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder="Filter options..."
                  className="h-8 w-full rounded-lg border border-slate-800 bg-slate-950/90 pl-8 pr-2.5 text-xs text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            className="max-h-72 overflow-y-auto"
          >
            {flatVisibleOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-400">
                No matching options
              </div>
            ) : (
              groupedSections.map((section) => (
                <div key={section.group || "__ungrouped__"}>
                  {section.group && (
                    <div
                      role="presentation"
                      className="px-2.5 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500"
                    >
                      {section.group}
                    </div>
                  )}

                  {section.items.map((option) => {
                    runningFlatIndex += 1;
                    const optionIndex = runningFlatIndex;
                    const isSelected = option.value === value;
                    const isHighlighted = optionIndex === activeIndex;
                    const refKey = `${option.group ?? ""}::${option.value}`;

                    return (
                      <button
                        key={refKey}
                        ref={(el) => {
                          optionRefs.current[refKey] = el;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        aria-disabled={option.disabled || undefined}
                        disabled={option.disabled}
                        onMouseEnter={() => {
                          if (!option.disabled) {
                            setActiveIndex(optionIndex);
                          }
                        }}
                        onClick={() => selectOption(option)}
                        className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                          option.disabled
                            ? "cursor-not-allowed opacity-45"
                            : isSelected
                              ? "cursor-pointer bg-slate-800/90"
                              : isHighlighted
                                ? "cursor-pointer bg-slate-800/60"
                                : "cursor-pointer hover:bg-slate-800/60"
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          {option.icon}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-medium text-slate-100">
                                {option.label}
                              </span>
                              {option.badges?.map((badge) => (
                                <span
                                  key={badge.label}
                                  className={`font-mono text-[10px] font-medium uppercase tracking-wider ${
                                    badge.tone === "accent"
                                      ? "text-blue-400"
                                      : "text-slate-400"
                                  }`}
                                >
                                  {badge.label}
                                </span>
                              ))}
                            </div>
                            {option.sublabel && (
                              <div className="mt-0.5 truncate font-mono text-xs text-slate-400">
                                {option.sublabel}
                              </div>
                            )}
                          </div>
                        </div>

                        {isSelected && (
                          <Check
                            className="h-4 w-4 shrink-0 text-blue-400"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
