import styles from "./TextField.module.css";

export function TextField({
  label,
  name,
  type = "text",
  value,
  autoComplete,
  error,
  hint,
  inputMode,
  disabled,
  onChange,
}: {
  label: string;
  name: string;
  type?: string;
  value: string;
  autoComplete?: string;
  error?: string;
  hint?: string;
  inputMode?: "text" | "email" | "numeric";
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const describedBy = error ? `${name}-error` : hint ? `${name}-hint` : undefined;
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        name={name}
        type={type}
        value={value}
        autoComplete={autoComplete}
        inputMode={inputMode}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <small id={`${name}-error`} className={styles.error}>
          {error}
        </small>
      ) : null}
      {hint ? (
        <small id={`${name}-hint`} className={styles.hint}>
          {hint}
        </small>
      ) : null}
    </label>
  );
}
