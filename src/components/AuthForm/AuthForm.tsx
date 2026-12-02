import type { FormEvent, ReactNode } from "react";
import styles from "./AuthForm.module.css";

export function AuthForm({
  children,
  onSubmit,
}: {
  children: ReactNode;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(event);
      }}
      noValidate
    >
      {children}
    </form>
  );
}
