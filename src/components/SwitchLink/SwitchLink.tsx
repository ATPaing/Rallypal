import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import styles from "./SwitchLink.module.css";

export function SwitchLink({
  prompt,
  to,
  label,
}: {
  prompt?: string;
  to: string;
  label: string;
}) {
  return (
    <p className={styles.line}>
      {prompt ? <>{prompt} </> : null}
      <Link to={to}>{label}</Link>
    </p>
  );
}

export function CenteredLine({ children }: { children: ReactNode }) {
  return <p className={styles.line}>{children}</p>;
}

export function TextAction({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button className={styles.action} type="button" onClick={onClick}>
      {children}
    </button>
  );
}
