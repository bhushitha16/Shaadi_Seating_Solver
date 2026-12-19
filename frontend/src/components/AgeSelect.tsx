import { AGE_GROUPS, ageGroupInfo } from '../../../shared/solver/warmth';
import type { AgeGroup, Guest } from '../../../shared/solver/types';

/** Short tag shown after a guest's name, e.g. " · Senior". */
export function ageTag(g: Guest): string {
  const a = ageGroupInfo(g.ageGroup);
  return ` · ${a.icon ? a.icon + ' ' : ''}${a.short}`;
}

export function AgeSelect({ value, onChange, compact }: { value: AgeGroup; onChange: (a: AgeGroup) => void; compact?: boolean }) {
  return (
    <select className="age-select" value={value} onChange={(e) => onChange(e.target.value as AgeGroup)} aria-label="Age group" title="Age group">
      {AGE_GROUPS.map((a) => (
        <option key={a.id} value={a.id}>
          {a.icon ? a.icon + ' ' : ''}
          {compact ? a.short : a.label}
        </option>
      ))}
    </select>
  );
}
