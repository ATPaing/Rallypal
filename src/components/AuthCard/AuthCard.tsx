import type { ReactNode } from "react";
import styles from "./AuthCard.module.css";

export function AuthCard({
  title,
  lede,
  children,
}: {
  title: string;
  lede: string;
  children: ReactNode;
}) {
  return (
    <section className={styles.card}>
      <h2>{title}</h2>
      <p className={styles.lede}>{lede}</p>
      {children}
    </section>
  );
}
