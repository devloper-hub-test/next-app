"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "../../components/ui/button";
import {
  applyMove,
  applyRoll,
  chooseBotToken,
  distinctChoices,
  legalTokens,
  newLudoGame,
  rollDie,
} from "../../lib/ludo-rules";
import type { BoardSize, BotLevel, LudoColor, LudoGame } from "../../types/ludo";
import { BOARD_COLUMN_STYLE, LudoBoard } from "./components/ludo-board";
import { DIE_SETTLE_MS, Die, PlayerList, TurnBanner, describeNote } from "./components/ludo-hud";
import { GameOverDialog } from "./components/game-over-dialog";

export interface SoloRecord {
  wins: number;
  games: number;
}

/** One seat at a game played on this device: a person taking turns on the screen, or a bot */
export interface LocalSeat {
  color: LudoColor;
  name: string;
  bot: boolean;
}

interface LocalLudoProps {
  seats: LocalSeat[]; // the first seat goes first and the board is drawn from their side
  arms: BoardSize;
  level: BotLevel; // how well the bots play
  onExit: () => void;
  onGameOver?: (won: boolean) => void; // solo games keep a record against each bot level
}

const BOT_ROLL_MS = 1300; // lets the last roll land and the last token finish walking
const AUTO_MOVE_MS = 350; // pause before playing a person's only possible move

/**
 * A game on this one device: you against bots, or friends passing the phone round
 * (pass & play), or any mix of the two.
 */
export default function LocalLudo({ seats, arms, level, onExit, onGameOver }: LocalLudoProps) {
  const humans = seats.filter((seat) => !seat.bot).map((seat) => seat.color);
  // With one person at the table everything is about "you"; with several, each turn is someone's by name
  const solo = humans.length === 1;
  const newGame = (first: LudoColor = seats[0].color) =>
    newLudoGame(
      seats.map((seat) => seat.color),
      first,
      arms
    );
  const [game, setGame] = useState<LudoGame>(() => newGame());
  const [wins, setWins] = useState<Partial<Record<LudoColor, number>>>({});
  const [showResult, setShowResult] = useState(false);
  const reported = useRef(false);

  const seatOf = (color: LudoColor) => seats.find((seat) => seat.color === color);
  const name = (color: LudoColor) => seatOf(color)?.name ?? color;
  const humanTurn = game.status === "playing" && humans.includes(game.turn);
  const movable = humanTurn ? legalTokens(game) : [];

  // Computer players roll, wait for the die to settle, then move
  useEffect(() => {
    if (game.status !== "playing" || !seatOf(game.turn)?.bot) return;
    const timer = setTimeout(
      () => setGame((g) => (g.phase === "roll" ? applyRoll(g, rollDie()) : applyMove(g, chooseBotToken(g, level)))),
      game.phase === "roll" ? BOT_ROLL_MS : DIE_SETTLE_MS + 250
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seats are fixed for the life of this component
  }, [game, level]);

  // Play a person's move for them when there's only one real choice
  useEffect(() => {
    if (!humanTurn || game.phase !== "move") return;
    const choices = distinctChoices(game);
    if (choices.length !== 1) return;
    const timer = setTimeout(() => setGame((g) => applyMove(g, choices[0])), DIE_SETTLE_MS + AUTO_MOVE_MS);
    return () => clearTimeout(timer);
  }, [game, humanTurn]);

  // Count the win once, then pop up the result after the last token has walked home
  useEffect(() => {
    if (game.status !== "finished" || !game.winner || reported.current) return;
    reported.current = true;
    const winner = game.winner;
    setWins((w) => ({ ...w, [winner]: (w[winner] ?? 0) + 1 }));
    onGameOver?.(humans.includes(winner));
    const timer = setTimeout(() => setShowResult(true), 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reporting re-renders the parent with a new onGameOver; that mustn't cancel the pop-up
  }, [game.status, game.winner]);

  const roll = () => {
    if (humanTurn && game.phase === "roll") setGame((g) => applyRoll(g, rollDie()));
  };

  // Space bar rolls the die too
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.target instanceof HTMLButtonElement) return;
      event.preventDefault();
      roll();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Solo you always start; at a shared table last game's winner goes first
  const restart = () => {
    reported.current = false;
    setShowResult(false);
    setGame(newGame(solo ? undefined : (game.winner ?? undefined)));
  };

  const winner = game.status === "finished" ? game.winner : null;
  const humanWon = winner !== null && humans.includes(winner);
  const status = winner
    ? solo && humanWon
      ? "You win! 🎉"
      : `${name(winner)} wins`
    : `${name(game.turn)} is playing…`;
  const turnTitle = solo ? "Your turn" : `${name(game.turn)}'s turn`;
  const rollHint = solo ? "Tap the die to roll" : "Pass the phone and tap the die to roll";

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-3 lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start">
      <div className="mx-auto w-full" style={BOARD_COLUMN_STYLE}>
        <LudoBoard
          game={game}
          movable={game.phase === "move" ? movable : []}
          onTokenClick={(token) =>
            setGame((g) => (humans.includes(g.turn) && legalTokens(g).includes(token) ? applyMove(g, token) : g))
          }
          perspective={seats[0].color}
          label={name}
          center={
            <Die
              value={game.roll?.value ?? null}
              rollId={game.rolls}
              color={game.turn}
              rolledBy={game.roll?.color ?? null}
              canRoll={humanTurn && game.phase === "roll"}
              onRoll={roll}
            />
          }
        />
      </div>

      <aside className="flex flex-col gap-3">
        <TurnBanner
          color={winner ?? game.turn}
          mine={humanTurn}
          title={humanTurn ? turnTitle : status}
          subtitle={
            humanTurn
              ? game.phase === "roll"
                ? rollHint
                : `${solo ? "You" : name(game.turn)} rolled a ${game.roll?.value}. Tap a glowing token.`
              : describeNote(game.note, name)
          }
        />

        <div className="rounded-xl border bg-card p-2 text-card-foreground">
          <PlayerList
            game={game}
            colors={game.players}
            name={name}
            extra={solo ? undefined : (color) => `${wins[color] ?? 0} won`}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            onClick={() => {
              if (game.status === "finished" || window.confirm("Start a new game? This one will be lost.")) restart();
            }}
          >
            <RotateCcw className="mr-2 h-4 w-4" /> New game
          </Button>
          <Button variant="outline" onClick={onExit}>
            Quit
          </Button>
        </div>
      </aside>

      {winner && (
        <GameOverDialog
          open={showResult}
          onOpenChange={setShowResult}
          won={humanWon}
          winnerName={solo && humanWon ? "You" : name(winner)}
        >
          <Button className="w-full" onClick={restart}>
            <RotateCcw className="mr-2 h-4 w-4" /> Play again
          </Button>
          <Button variant="outline" className="w-full" onClick={() => setShowResult(false)}>
            Look at the board
          </Button>
          <Button variant="ghost" className="w-full" onClick={onExit}>
            Back to menu
          </Button>
        </GameOverDialog>
      )}
    </div>
  );
}
