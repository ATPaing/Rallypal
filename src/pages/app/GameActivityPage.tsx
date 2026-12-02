import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AuthApiError } from "../../api/auth";
import { getGame, type GameSummary } from "../../api/clubhouse";
import { GameActivityModal } from "./GameActivityModal";
import styles from "./app.module.css";

export function GameActivityPage() {
  const { gameId = "" } = useParams();
  const navigate = useNavigate();
  const [game, setGame] = useState<GameSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getGame(gameId)
      .then((data) => {
        if (active) setGame(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof AuthApiError ? err.message : "Could not load activity.");
      });
    return () => {
      active = false;
    };
  }, [gameId]);

  if (error) return <p className={styles.error}>{error}</p>;
  if (!game) return null;

  return (
    <GameActivityModal game={game} open onClose={() => navigate(`/app/games/${gameId}`, { replace: true })} />
  );
}
