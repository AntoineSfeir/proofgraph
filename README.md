# modus

A reasoning system where **facts trace to sources** and **rules trace to the evidence that earned them**.

> *modus ponens* — "if P then Q; P; therefore Q" — the oldest inference rule in logic, and the one this engine applies, step by checkable step, until a question is proven or honestly isn't.

modus answers multi-hop questions over your documents and proves every step. It never guesses: a question either comes back with a complete proof chain — bottoming out in verbatim quotes from your sources — or it comes back with "no proof found."

![A proved answer: the proof path lit in the knowledge graph, with the full evidence chain on the left](docs/screenshot-proof.png)

## How it works

1. **Extraction (LLM, constrained).** An LLM reads documents and fills in `(subject, relation, object)` triples against a fixed relation schema. It cannot invent relation types, and every triple must carry a verbatim supporting quote. Any triple whose quote can't be located in the source document is rejected — hallucinated evidence never enters the graph.
2. **Storage (SQLite).** Facts with full provenance (source doc, character span, confidence, extractor), entities with an alias table, rules with lineage.
3. **Reasoning (deterministic, frozen).** A backward-chaining inference engine proves queries against facts + Horn rules, producing proof trees with confidence propagated along every path. No LLM is involved at query time. This kernel never changes.
4. **Evolution (the Darwin Gödel Machine pattern, applied to knowledge instead of code).** Candidate rules are *proposed* — by a deterministic pattern miner, or by an LLM that sees fact shapes but never the eval answers — then *scored empirically* against a held-out eval set. A candidate is accepted only if it strictly increases correct answers without adding wrong ones; one winner is activated per generation and everything rescored, so later generations build on earlier discoveries. Every decision is recorded in rule lineage: facts trace to sources, rules trace to the evidence that earned them.

```
$ npx tsx src/cli.ts evolve     # fresh graph, zero rules, 2/8 eval questions provable
gen 1: scored 313 candidates · accepted signed_to<-signed_to~acquired → 4/8 correct
gen 2: scored 312 candidates · accepted based_in<-signed_to+based_in → 6/8 correct
gen 3: scored 311 candidates · accepted performed_in<-performs_at+located_in → 7/8 correct
gen 4: scored 402 candidates · accepted performed_in<-member_of+performed_in → 8/8 correct
evolution: 2/8 → 8/8 correct, 0 spurious
```

Note gen 4: it uses `performed_in` in a rule body — a relation that only became derivable when gen 3's rule was accepted. The system bootstraps on its own discoveries.

## Quick start

```bash
npm install
npm test          # offline smoke test, no API needed
```

### The UI (no API credentials needed)

```bash
npx tsx src/cli.ts seed-demo    # demo facts with verified source spans
npx tsx src/cli.ts load-evals corpus/sample/evals.json
npx tsx src/cli.ts evolve       # discover the inference rules from scratch
npx tsx src/cli.ts load-rules corpus/sample/event-rules.json
npx tsx src/cli.ts load-constraints corpus/sample/constraints.json
npm run server                  # API on :4321
npm run ui                      # Vite dev server on :5173
```

Open http://localhost:5173 — a force-directed graph of the knowledge base, an
ask panel, and a proof-tree inspector. Select an answer and the proof's entities
and edges light up in the graph; click any cited quote and the source document
opens with the exact passage highlighted. Click any entity for everything the
graph knows about it (each fact with its quote, one click from its source);
click any edge to jump straight to the sentence that earned it. The **as of…**
control replays a question at a past date — only facts valid on that day may
enter a proof. The header's consistency chip sweeps every functional constraint
against the full deductive closure and opens the contradiction report, each
conflict carrying the complete proof of both sides. Entity names use underscores
in queries (`velvet_antenna based_in ?city`); relations keep theirs.

![The entity inspector: every fact touching an entity, with its evidence](docs/screenshot-entity.png)

Try the reasoning engine on the bundled sample corpus (fictional music-scene documents):

```bash
# load the hand-written rules
npx tsx src/cli.ts load-rules corpus/sample/rules.json

# extract facts from the sample docs (needs Claude API credentials:
# `ant auth login`, or set ANTHROPIC_API_KEY)
npx tsx src/cli.ts ingest corpus/sample/domain.json corpus/sample/*.md

# ask a multi-hop question
npx tsx src/cli.ts ask "velvet_antenna based_in ?city"
```

A 3-hop answer looks like this:

```
Answer: ?city = new orleans  (confidence 0.57)
  ✓ velvet antenna based_in new orleans  [0.57]  ← rule artist_scene_city
    ✓ velvet antenna signed_to meridian audio group  [0.81]  ← rule roster_follows_acquisition
      ✓ velvet antenna signed_to copper wire records  [0.90]  ← scene-report.md — "Velvet Antenna is signed to Copper Wire Records"
      ✓ meridian audio group acquired copper wire records  [1.00]  ← scene-report.md — "Meridian Audio Group acquired Copper Wire Records in March"
    ✓ meridian audio group based_in new orleans  [1.00]  ← scene-report.md — "Meridian Audio Group is based in New Orleans"
```

Every line is a claim, every leaf is a quote you can check.

## CLI

| Command | What it does |
|---|---|
| `ingest <domain.json> <doc> [...]` | Extract triples from documents, verify evidence quotes, store with provenance |
| `load-rules <rules.json>` | Load or update inference rules |
| `ask "<s> <r> <o>" [--at YYYY-MM-DD]` | Prove a goal; `?terms` are variables; `--at` restricts to facts valid on that date. When nothing is provable, abduction names the smallest missing premises that would complete a proof |
| `check` | Contradiction sweep: derive everything, flag functional-constraint violations with both proofs |
| `load-constraints <constraints.json>` | Declare functional relations ("one object per subject at a time") |
| `facts` | List stored facts with source spans |
| `alias <name> <canonical>` | Merge two names for the same entity |
| `load-evals <evals.json>` | Load the held-out eval questions (the evolution fitness function) |
| `eval` | Score the active rules against the eval set |
| `evolve [--llm]` | Propose candidate rules, keep only what provably helps, record lineage |
| `lineage` | Every rule's history: proposed → validated → activated (or rejected, with scores) |
| `seed-demo` | Offline demo facts with verified source spans |
| `stats` | Fact/rule counts |

Database path defaults to `./modus.db` (override with `MODUS_DB`). Extraction model defaults to `claude-opus-5-5` (override with `MODUS_MODEL`).

## Design principles

- **The kernel is boring on purpose.** The chainer has no heuristics and no network access. Given the same facts and rules it always produces the same proofs.
- **The LLM proposes; the graph disposes.** Language models fill in schema-constrained tuples and (later) suggest rules. They never assert truth directly.
- **"I don't know" is a feature.** No proof means no answer — not a confident guess.
- **Confidence is honest.** Extraction confidence and rule confidence multiply along proof paths, so a shaky 3-hop answer *says* it's shaky. Independent proofs of the same answer combine by noisy-OR (`1 − ∏(1 − cᵢ)`): corroboration raises confidence, but never to certainty.
- **Facts live in time.** Every fact can carry a validity interval; a proof is only valid where its premises' intervals overlap, and `--at` asks what was provable on a given date.
- **Events are entities.** An n-ary happening (who played, where, when) becomes an event node with binary role edges (`headlined`, `held_at`, `held_on`) — the kernel stays binary, the structure stays queryable.
- **Failure is informative.** When no proof exists, abduction reports the smallest set of missing premises that would complete one — "I don't know, but here is exactly what would change that."

## Roadmap

- [x] P0/P1 — extraction with span verification, provenance store, backward chainer with proof trees
- [x] P2 — React UI: graph explorer, proof-tree inspector with source highlighting
- [x] P3 — evolution loop: mined + LLM-proposed rules scored against held-out evals, lineage, generational bootstrapping
- [x] P3.6 — reasoning upgrades: temporal validity intervals + as-of queries, event reification, functional constraints + contradiction sweep, noisy-OR corroboration, closure-based candidate pruning, abduction
- [ ] P3.5 — rule genealogy view in the UI; eval-question auto-generation from fresh documents
- [ ] P4 — local extraction lane (GLiNER)

**A caution that is part of the design:** the eval set is the fitness function, so the eval set is what can be gamed (the DGM paper's objective-hacking lesson). Rules here can only overfit as far as the evals are narrow — grow the eval set with every new document, and never show proposers the expected answers.
