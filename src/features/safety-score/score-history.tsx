"use client";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Entry = { date: string; score: number; complete: boolean; policyVersion: string };
type View = { message: string } | { entries: Entry[] };

async function load(signal: AbortSignal): Promise<View> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { message: "Sign in to see your score history." };
  const response = await fetch("/api/safety-score/history", {
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (!response.ok) return { message: "Score history is unavailable. Try again later." };
  const body = (await response.json()) as { enabled: boolean; entries: Entry[] };
  if (!body.enabled) return { message: "Scoring has not been switched on yet." };
  if (!body.entries.length)
    return { message: "No score has been recorded yet. Open the overview to create one." };
  return { entries: body.entries };
}

export function ScoreHistory() {
  const [view, setView] = useState<View>({ message: "Loading your score history…" });
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .then(setView)
      .catch(() => {
        if (!controller.signal.aborted)
          setView({ message: "Score history is unavailable. Try again later." });
      });
    return () => controller.abort();
  }, []);
  if ("message" in view) return <p role="status">{view.message}</p>;
  return (
    <table>
      <caption>Your recorded scores, newest first</caption>
      <thead>
        <tr>
          <th scope="col">Date (UTC)</th>
          <th scope="col">Score</th>
          <th scope="col">Data</th>
          <th scope="col">Rule</th>
        </tr>
      </thead>
      <tbody>
        {view.entries.map((e) => (
          <tr key={e.date + e.policyVersion}>
            <td>{e.date}</td>
            <td>{e.score} / 100</td>
            <td>{e.complete ? "Complete" : "Incomplete"}</td>
            <td>{e.policyVersion}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
