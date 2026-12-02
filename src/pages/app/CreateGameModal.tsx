import { useMemo, useState, type FormEvent } from "react";
import { AuthApiError } from "../../api/auth";
import { createGame } from "../../api/clubhouse";
import styles from "./app.module.css";

const EMPTY_FORM = {
  gameTitle: "",
  description: "",
  location: "",
  date: "",
  startTime: "",
  endTime: "",
  fees: "0",
  maxParticipants: "16",
};

type FormKey = keyof typeof EMPTY_FORM;

function fieldsFromApi(fields: string[] | undefined): FormKey[] {
  if (!fields?.length) return [];
  const highlighted = new Set<FormKey>();
  for (const field of fields) {
    if (field === "gameTitle" || field === "description" || field === "location" || field === "fees" || field === "maxParticipants") {
      highlighted.add(field);
    } else if (field === "startTime") {
      highlighted.add("date");
      highlighted.add("startTime");
    } else if (field === "endTime") {
      highlighted.add("date");
      highlighted.add("endTime");
    }
  }
  return [...highlighted];
}

export function CreateGameModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (gameId: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [invalidFields, setInvalidFields] = useState<FormKey[]>([]);
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const now = useMemo(() => new Date(), [open]);
  const today = now.toISOString().slice(0, 10);
  const minStartTime = form.date === today ? now.toTimeString().slice(0, 5) : undefined;

  if (!open) return null;

  function updateField<K extends FormKey>(key: K, value: (typeof EMPTY_FORM)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setInvalidFields((current) => current.filter((field) => field !== key));
  }

  function fieldClass(...keys: FormKey[]) {
    return keys.some((key) => invalidFields.includes(key)) ? styles.fieldInvalid : undefined;
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setInvalidFields([]);
    try {
      const start = new Date(`${form.date}T${form.startTime}`);
      const end = new Date(`${form.date}T${form.endTime}`);
      if (Number.isNaN(start.getTime()) || start.getTime() < Date.now()) {
        setError("Start time must be in the future.");
        setInvalidFields(["date", "startTime"]);
        setPending(false);
        return;
      }
      const result = await createGame({
        gameTitle: form.gameTitle.trim(),
        description: form.description.trim(),
        location: form.location.trim(),
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        fees: form.fees.trim(),
        maxParticipants: Number(form.maxParticipants),
      });
      setForm(EMPTY_FORM);
      onCreated(result.gameId);
    } catch (err) {
      if (err instanceof AuthApiError) {
        setError(err.message);
        setInvalidFields(fieldsFromApi(err.fields));
      } else {
        setError("Couldn't create game.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.modalBackdrop} role="presentation" onClick={onClose}>
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-game-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.modalHeader}>
          <div>
            <p className={styles.eyebrow}>Rally Pal / Host</p>
            <h2 id="create-game-title" className={styles.modalTitle}>
              Create a game
            </h2>
            <p className={styles.lede}>Fill the details. You’ll be the host.</p>
          </div>
          <button className={styles.ghost} type="button" onClick={onClose}>
            Close
          </button>
        </div>
        <form className={styles.form} onSubmit={onSubmit}>
          <label>
            Game title
            <input
              className={fieldClass("gameTitle")}
              aria-invalid={invalidFields.includes("gameTitle") || undefined}
              value={form.gameTitle}
              onChange={(e) => updateField("gameTitle", e.target.value)}
              required
            />
          </label>
          <label>
            Description
            <textarea
              className={fieldClass("description")}
              aria-invalid={invalidFields.includes("description") || undefined}
              rows={3}
              value={form.description}
              onChange={(e) => updateField("description", e.target.value)}
            />
          </label>
          <label>
            Location
            <input
              className={fieldClass("location")}
              aria-invalid={invalidFields.includes("location") || undefined}
              value={form.location}
              onChange={(e) => updateField("location", e.target.value)}
              required
            />
          </label>
          <div className={styles.rowFields}>
            <label>
              Date
              <input
                className={fieldClass("date")}
                aria-invalid={invalidFields.includes("date") || undefined}
                type="date"
                min={today}
                value={form.date}
                onChange={(e) => updateField("date", e.target.value)}
                required
              />
            </label>
            <label>
              Max participants
              <input
                className={fieldClass("maxParticipants")}
                aria-invalid={invalidFields.includes("maxParticipants") || undefined}
                type="number"
                min={1}
                max={30}
                value={form.maxParticipants}
                onChange={(e) => updateField("maxParticipants", e.target.value)}
                required
              />
            </label>
            <span className={`${styles.fieldHint} ${styles.rowHintEnd}`}>Maximum 30 participants</span>
          </div>
          <div className={styles.row}>
            <label>
              Start time
              <input
                className={fieldClass("startTime")}
                aria-invalid={invalidFields.includes("startTime") || undefined}
                type="time"
                min={minStartTime}
                value={form.startTime}
                onChange={(e) => updateField("startTime", e.target.value)}
                required
              />
            </label>
            <label>
              End time
              <input
                className={fieldClass("endTime")}
                aria-invalid={invalidFields.includes("endTime") || undefined}
                type="time"
                value={form.endTime}
                onChange={(e) => updateField("endTime", e.target.value)}
                required
              />
            </label>
          </div>
          <label>
            Fees
            <input
              className={fieldClass("fees")}
              aria-invalid={invalidFields.includes("fees") || undefined}
              value={form.fees}
              onChange={(e) => updateField("fees", e.target.value)}
              placeholder="0 or 8.00"
              required
            />
            <span className={styles.fieldHint}>Use 0 for free. Fees can’t be changed later.</span>
          </label>
          {error ? <p className={styles.error}>{error}</p> : null}
          <div className={styles.actions}>
            <button className={styles.ghost} type="button" onClick={onClose}>
              Cancel
            </button>
            <button className={styles.button} disabled={pending} type="submit">
              {pending ? "Creating…" : "Create game"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
