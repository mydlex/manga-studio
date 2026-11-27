import React, { useEffect, useState } from 'react';

interface NumberInputProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (val: number) => void;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
}

/**
 * Allows free typing/backspacing without mid-edit min/max clamping fights.
 * Applies valid live updates while typing and clamps cleanly on Enter or blur.
 */
export const NumberInput: React.FC<NumberInputProps> = ({
  value,
  min,
  max,
  step,
  onChange,
  className,
  style,
  disabled,
}) => {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const clamp = (n: number) => {
    let out = n;
    if (min !== undefined) out = Math.max(min, out);
    if (max !== undefined) out = Math.min(max, out);
    return out;
  };

  const commit = (raw: string) => {
    const parsed = Number(raw);
    if (raw.trim() === '' || Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = clamp(parsed);
    setDraft(String(clamped));
    if (clamped !== value) onChange(clamped);
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      className={className}
      style={style}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const parsed = Number(raw);
        if (raw.trim() !== '' && !Number.isNaN(parsed)) {
          // Live-update only when already within safe bounds (never fight mid-typing!)
          const aboveMin = min === undefined || parsed >= min;
          const belowMax = max === undefined || parsed <= max;
          if (aboveMin && belowMax) {
            onChange(parsed);
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        commit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commit(draft);
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
    />
  );
};
