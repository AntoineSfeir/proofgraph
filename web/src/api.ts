import type {
  Answer,
  Contradiction,
  GraphPayload,
  LineageEvent,
  MissingPremises,
  Rule,
} from "./types";

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as T;
}

export function fetchGraph(): Promise<GraphPayload> {
  return get<GraphPayload>("/api/graph");
}

export function fetchRules(): Promise<{ rules: Rule[] }> {
  return get<{ rules: Rule[] }>("/api/rules");
}

export interface Vocab {
  entities: string[];
  relations: string[];
  docs: string[];
}

export function fetchVocab(): Promise<Vocab> {
  return get<Vocab>("/api/vocab");
}

export function fetchLineage(): Promise<{ rules: Rule[]; events: LineageEvent[] }> {
  return get<{ rules: Rule[]; events: LineageEvent[] }>("/api/lineage");
}

export function fetchDoc(path: string): Promise<{ path: string; text: string }> {
  return get<{ path: string; text: string }>(
    `/api/doc?path=${encodeURIComponent(path)}`,
  );
}

export function fetchCheck(): Promise<{
  constraints: number;
  contradictions: Contradiction[];
}> {
  return get<{ constraints: number; contradictions: Contradiction[] }>("/api/check");
}

export async function ask(
  goal: string,
  at?: string | null,
): Promise<{ answers: Answer[]; missing: MissingPremises[] }> {
  const res = await fetch("/api/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ goal, at: at ?? null }),
  });
  const body = (await res.json()) as {
    answers?: Answer[];
    missing?: MissingPremises[];
    error?: string;
  };
  if (!res.ok || body.error) throw new Error(body.error ?? `ask failed: ${res.status}`);
  return { answers: body.answers ?? [], missing: body.missing ?? [] };
}
