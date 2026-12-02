import type { ReactNode } from "react";
import styles from "./AuthLayout.module.css";

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className={styles.stage}>
      <section className={styles.hero} aria-label="Rally Pal">
        <div>
          <p className={styles.wordmark}>Rally Pal</p>
          <p className={styles.kicker}>Find your people. Play your game.</p>
        </div>
        <div className={styles.heroCopy}>
          <h1>
            Good games.
            <br />
            Better
            <br />
            company.
          </h1>
          <p className={styles.lede}>
            A court. A crew. A reason to play again.
            <br />
            Find your next badminton session with Rally Pal.
          </p>
        </div>
        <div className={styles.heroFoot}>
          <span className={styles.rule} aria-hidden="true" />
          <p>The court is better with company.</p>
        </div>
        <p className={styles.mobileLine}>Your next game starts here.</p>
      </section>
      <section className={styles.dock}>{children}</section>
    </main>
  );
}
