import styles from "./SubmitButton.module.css";

export function SubmitButton({
  pending = false,
  pendingLabel = "",
  children,
  type = "submit",
  onClick,
}: {
  pending?: boolean;
  pendingLabel?: string;
  children: string;
  type?: "submit" | "button";
  onClick?: () => void;
}) {
  return (
    <button className={styles.button} type={type} disabled={pending} onClick={onClick}>
      {pending ? pendingLabel : children}
      {pending ? null : <span aria-hidden="true"> →</span>}
    </button>
  );
}
