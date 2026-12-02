import type { ReactNode } from "react";
import styles from "./Banner.module.css";

export function Banner({
  tone,
  children,
}: {
  tone: "error" | "success";
  children: ReactNode;
}) {
  return (
    <div className={`${styles.banner} ${styles[tone === "error" ? "error" : "success"]}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}
