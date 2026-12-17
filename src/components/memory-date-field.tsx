import { museumToday } from "@/domain/memory-date";

export function MemoryDateField({
  value,
  onChange,
  disabled,
}: {
  value?: string | null;
  onChange: (date: string | null) => void;
  disabled?: boolean;
}) {
  return (
    <label className="form-field">
      <span>发生日期（可跳过）</span>
      <small>记得具体哪一天再填。以后每到这一天，本馆成员都可以在首页重温。</small>
      <input
        type="date"
        name="eventDate"
        max={museumToday()}
        min="0001-01-01"
        disabled={disabled}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value || null)}
      />
    </label>
  );
}
