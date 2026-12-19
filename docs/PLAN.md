# Shaadi Seating Solver — Project Plan

**Hackathon:** WeMakeDevs × AWS Builder Center, Winter Hacks (Bharat Builds Tour), Dec 17–20, 2026
**Deadline:** the submission form closes at **midnight IST, Sun Dec 20**. No late entries.
**Time left when this plan was written (Sat Dec 19, morning):** about 1.5 days. The plan is built for that. Our own deadline is **Sun 8 PM IST**, which leaves a 4-hour buffer.

---

## Status (Sat Dec 19)

**Done and tested locally:** solver (18 tests passing), 400-guest sample, React floor plan, heater preferences and warmth, keep-apart, wheelchair seats, explanations, late-RSVP repair with diff, heater advisor, CSV import/export, print view, Amplify Gen 2 backend code (CDK synth succeeds, Step Functions flow simulated locally).

**Not done yet:** deploy to AWS (needs AWS credentials), push to a public GitHub repo, connect Amplify Hosting, record the video, finish `docs/WRITEUP.md`.

**Changes from the plan below:**
- One `solver-step` Lambda serves all three states (Validate / Optimize / PickBest), and the graph still shows them as separate states. There's no BuildUnits state; units are built inside each run.
- No DynamoDB / SavePlan. Weddings are saved in the browser (localStorage). The API uses Cognito **guest** access, so judges don't need to sign up.
- Sample: **42 tables** (not 40), so 6 wheelchairs × 1.5 seats plus a late family still fit. The uncles are **Rakesh Sharma** and **Suresh Mathur**.
- Without an `amplify_outputs.json`, the app solves in a browser Web Worker with the same code. The badge shows which one ran.
- **Added after the plan:** coolers alongside heaters (table climate runs from −1 to +1; guests choose warm, any or cool), and an editable venue layout: size in metres, draggable and resizable stage/entrance/ramp/dance floor/buffet/pillars, zones derived from the layout automatically, click-to-add and auto-arranged tables, 3 presets, JSON export/import.

---

## 1. What the hackathon asks for

| Requirement | Source | How we meet it |
|---|---|---|
| Fits the winter / festive theme | Brief | A winter shaadi: cold *shamiana*, heaters, draughty entrances, elderly guests |
| Uses AWS (needed to win a prize) **and the video shows it** | Rules | Amplify (hosting, auth, data), Step Functions, Lambda, DynamoDB. The video shows the Step Functions execution graph in the console |
| Work done only inside the event window; repo history matches the dates | Rules | The repo is created today and we commit often. No code from before the event |
| Open-source code credited and used under its license | Rules | Credits section in the README. MIT LICENSE |
| AI coding tools allowed but **must be listed in the writeup** | Rules | The writeup has a "Tools used" section (Claude Code, etc.) |
| **Public** repository | Rules | GitHub public repo |
| Demo video **≤ 3 min**, on **YouTube**, public or unlisted, **viewable when signed out** | Rules | Check it in an incognito window before submitting |
| Short writeup: problem, build, where AWS fits | Rules | `WRITEUP.md` in the repo, also pasted into the form |
| One submission per team; each member registers with their own account | Rules | Captain submits; everyone checks in themselves |
| Student verification on AWS Builder Center (SheerID); add a profile picture and bio | FAQ | **Every member does this today**, which takes about 2 minutes |
| Only what's in the video counts. No live demo | Judging | Every feature we build gets a moment in the video. Anything not shown isn't worth building |

### Judging criteria and what each means for us
1. **Idea & impact:** One clear person and moment: *"Priya's cousin is planning a 400-guest December wedding in Jaipur, and the seating chart is three days of family politics."*
2. **Built on AWS:** Step Functions does real work here (parallel solver restarts plus a repair flow). It's not just a hello-world Lambda.
3. **Design & usability:** Someone outside the team can upload a CSV, click **Solve**, and understand the result. Sample data loads in one click.
4. **Execution:** "Working beats polished." The core loop (upload → solve → see the plan → handle a late RSVP) must work end to end before any extras.
5. **Demo video:** Scripted, rehearsed, 2:45 long. See §8.

---

## 2. The problem (from the idea brief)

> Seat 400 guests at a winter wedding. Give grandparents a spot away from the draught, leave space for wheelchairs, and keep those two uncles at separate tables.
> **The hard part:** finding a workable seating plan when everyone wants the same warm tables, then adjusting it when a family RSVPs at the last minute.
> **Suggested stack:** Amplify, Step Functions, Lambda

That gives us two things to show:
- **Solve:** a constrained assignment problem where warm tables are the scarce resource that everyone competes for.
- **Repair:** re-solve after a change **with minimal disruption**, so already-printed place cards mostly stay valid.

### User
The wedding planner, or the family member stuck with the job. They aren't technical and work from a phone or laptop with an Excel/Google Sheets guest list.

---

## 3. Scope

### Must have (MVP, done by Sat night)
- [ ] Import guests from CSV (a template is provided) **or** load the 400-guest sample wedding
- [ ] Define tables: capacity, plus zone tags (`draughty`, `accessible`, `near_stage`) and x/y position on the floor plan
- [ ] **Place heaters on the floor plan** (click to drop 🔥 at an x/y with a warmth radius). Each table gets a **warmth score from 0 to 1** based on its distance to the nearest heaters, so warmth comes from where the heaters are and isn't a hand-set tag. Moving a heater changes the scores.
- [ ] **Each guest has a heater preference:** `prefer` / `neutral` / `avoid`. It comes from the CSV, can be changed in the UI, and defaults to `prefer` for guests aged 65+. Guests who run hot, or who'll be up dancing, can pick `avoid`.
- [ ] Constraints:
  - **Hard:** table capacity; wheelchair users only at `accessible` tables, **each wheelchair takes 1.5 seat-units** (a chair is removed to make space); keep-apart pairs ("the two uncles"); a family/party sits together (split across *adjacent* tables only when it's larger than one table)
  - **Soft (weighted):** guests who chose `prefer` at high-warmth tables, weighted by priority (see §5); guests who chose `avoid` at low-warmth tables; elderly guests not at draughty tables; **children under 5 not at the table right beside a heater** (safety); small children with their parents; guests who know each other together; bride-side and groom-side mixing preference; avoid the stage/speakers for the elderly
- [ ] **Solve** through Step Functions → see the plan on a floor-plan view, colour-coded
- [ ] **Explain:** click a guest to see why they're seated there ("Dadi → T4: 2 m from a heater, warmth 0.9, with her family")
- [ ] **Late RSVP / change:** add a family or remove guests → **Repair** → the plan is updated with a **diff** ("7 guests moved, 393 unchanged")
- [ ] When the problem has no full solution (more elderly guests than warm seats), say so honestly: who got priority and which soft constraints were relaxed
- [ ] Deployed on Amplify Hosting at a public URL

### Should have (Sun morning, only if MVP is done)
- [ ] Drag and drop a guest to another table, with live constraint warnings (a red badge on a violation)
- [ ] Export: printable table cards / CSV per table, and a PDF or print stylesheet
- [ ] Score breakdown panel (heater wishes met %, families together %, hard violations = 0)
- [ ] **Heater advisor:** "If you rent 1 more heater, put it here: 23 more guests who want warmth get it." It tries every candidate spot on a grid, re-scores warmth, and shows the best spot as a ghost 🔥. It costs little to build (no re-solve, just scoring) and fits the winter theme well.
- [ ] Warmth heatmap overlay on the floor plan (a soft orange glow around each heater)

### Won't do (stated so we don't drift)
- Multiple venues or events (mehendi/sangeet), payments, vendor management, mobile app, real-time collaboration
- Bedrock or other LLM explanations. Deterministic reason strings are clearer and cost nothing. *Stretch only if everything else is done by Sun 2 PM.*

---

## 4. Architecture

```
 ┌──────────────────────────── AWS Amplify (Gen 2) ─────────────────────────────┐
 │                                                                              │
 │  React + Vite SPA  ──(Amplify Hosting, public URL)                           │
 │      │  Cognito auth (Amplify Authenticator)                                 │
 │      ▼                                                                       │
 │  Amplify Data (AppSync + DynamoDB)                                           │
 │   models: Wedding, Plan (guests/tables/constraints stored as JSON)           │
 │   custom mutation  solvePlan(weddingId, mode: SOLVE|REPAIR)                  │
 │      │                                                                       │
 │      ▼                                                                       │
 │  Lambda: startSolve ── StartSyncExecution ──►  Step Functions (EXPRESS)      │
 │                                                                              │
 └──────────────────────────────────────────────────────────────────────────────┘

 Step Functions state machine "SeatingSolver":
   Validate (Lambda)          → schema, capacity sanity, feasibility pre-check
     ├─ Infeasible? → Choice → return diagnostics (e.g. "52 wheelchair seat-units, only 40 accessible")
   BuildUnits (Lambda)        → families → atomic seating units; split big ones
   Map (parallel, 6 seeds)    → Optimize (Lambda): greedy start + simulated annealing,
                                 each seed with a different random start and temperature
   PickBest (Lambda)          → lowest penalty; build per-guest explanations + diff vs previous plan
   SavePlan (DynamoDB SDK integration, no Lambda) → write Plan item
```

**Why Step Functions, in one line for the video:** *the solver runs 6 parallel attempts with different random starts and keeps the best. Step Functions fans them out, retries failures, and gives us a visual trace of every solve.*

### Tech choices
| Layer | Choice | Why |
|---|---|---|
| Frontend | React + Vite + TypeScript, Tailwind | Fast to build; Amplify templates exist |
| Floor plan | Plain SVG (circles = tables, dots = seats) | No library to learn; drag-and-drop with pointer events |
| Backend IaC | **Amplify Gen 2** (`amplify/` folder, TypeScript CDK) | One `npx ampx sandbox` per dev, one-click deploy via Git |
| State machine | CDK `aws-stepfunctions` inside `backend.createStack()` | Gen 2 supports custom CDK stacks |
| Solver | TypeScript in Lambda (Node 20) | One language across the repo; the same code runs in browser tests |
| Storage | DynamoDB through Amplify Data | Free tier |
| Auth | Cognito through `defineAuth` (email login) | 10 minutes with `<Authenticator>` |

### Gotchas we expect
- **Step Functions payload limit is 256 KB.** Pass assignments as compact `number[]` (table index per guest, ~1.5 KB for 400 guests) and not as objects. Each Map branch returns `{seed, penalty, assignment}` only.
- **AppSync resolver timeout is ~30 s.** Give each Optimize branch a time budget of **8 s** (simulated annealing stops on time). An Express sync run stays well under 30 s.
- **Circular stack dependencies in Gen 2:** create the state machine in the *same* stack as the `startSolve` function (`Stack.of(backend.startSolve.resources.lambda)`) or pass the ARN carefully. Do this first so we find out early.
- **Region:** pick `ap-south-1` (Mumbai) for everything.
- **Fallback if Step Functions wiring blocks us for more than 2 hours:** call the solver Lambda directly. Keep the solver a pure function `solve(input) → output`, so changing the orchestration doesn't touch it.

---

## 5. Data model & solver

### Guest CSV template
```
name,party_id,side,age,wheelchair,child,heater,knows,tags
Kamla Devi Sharma,SHARMA-1,bride,82,no,no,prefer,,elderly
Rakesh Sharma,SHARMA-1,bride,58,no,no,avoid,,
Suresh Verma,VERMA-2,groom,61,no,no,,,feud:UNCLE
...
```
An empty `heater` value means `prefer` for guests aged 65+ and `neutral` for everyone else. Keep-apart pairs are set in the UI (pick two guests → "keep apart") or in a `constraints.csv`.

### Core types (`shared/types.ts`)
```ts
type Zone = 'draughty' | 'accessible' | 'near_stage';
type HeaterPref = 'prefer' | 'neutral' | 'avoid';
interface Guest { id: string; name: string; partyId: string; side: 'bride'|'groom';
                  age?: number; wheelchair: boolean; child: boolean; heater: HeaterPref; knows: string[] }
interface Table { id: string; capacity: number; zones: Zone[]; x: number; y: number }
interface Heater { id: string; x: number; y: number; radius: number }   // floor-plan units
// warmth(table) = min(1, Σ_h max(0, 1 - dist(table,h)/h.radius))  − 0.3 if 'draughty'  (clamped 0..1)
interface Constraints { keepApart: [string,string][]; keepTogether: string[][] }
interface SolveInput { guests: Guest[]; tables: Table[]; heaters: Heater[]; constraints: Constraints;
                       weights: Weights; previous?: number[]; mode: 'SOLVE'|'REPAIR'; seed?: number }
interface SolveOutput { assignment: number[]; penalty: number; hardViolations: number;
                        breakdown: Record<string, number>; reasons: Record<string,string>;
                        diff?: { moved: string[]; added: string[]; removed: string[] } }
```

### Algorithm
1. **Units:** group guests by `partyId` (plus `keepTogether`). A unit bigger than the largest table is split into chunks that get an "adjacent tables" soft constraint.
2. **Greedy start:** sort units by difficulty (wheelchair > has 80+ > has 65+ > size, descending). Place each in the feasible table with the lowest marginal penalty.
3. **Simulated annealing:** moves are *move unit to table* and *swap two units*. Penalty = `1e6 × hard violations + Σ wᵢ × soft violations`. Stop on the time budget.
4. **Repair mode:** same search, started from `previous`, plus a penalty of `w_move` for every guest who changes table. That's how a late RSVP moves 5–10 people instead of reshuffling 400.
5. **Heater preference and fairness:** each guest's warmth penalty is
   - `prefer`: `priority × (1 − warmth(table))`
   - `avoid`: `w_avoid × warmth(table)`
   - `neutral`: 0

   Priority = 3 for wheelchair users and guests 80+, 2 for guests 65+, 1 for anyone else who chose `prefer`. When there are more requests than warm seats, the oldest and most vulnerable guests get them first. Seating someone who chose `avoid` far from the heaters frees a warm seat for someone else. The UI shows this honestly: "Warm seats: 80 · Wanted by: 112 · Priority: wheelchair & 80+ → 65+ → others · 104 wishes met."
6. **Explanations:** after solving, generate reason strings from each guest's satisfied and violated constraints.

### Unit tests (they'll also be our proof that it works)
- 400-guest sample → `hardViolations === 0`
- Uncles never share a table, over 50 random seeds
- Warmth: every 80+ guest who chose `prefer` gets a table with warmth ≥ 0.6 on the sample; moving a heater changes table warmth as expected
- No child under 5 sits at the table closest to a heater
- Every wheelchair user is at an accessible table; capacity accounts for 1.5 seat-units
- Repair after adding a 6-person family moves fewer than 20 existing guests
- Infeasible input (wheelchair demand > accessible capacity) → clear diagnostic and no crash

### Sample wedding ("Sharma–Verma Winter Shaadi, Jaipur")
A generator script `scripts/make-sample.ts` produces: 400 guests across about 95 families, 52 elderly guests (8 over 80), 6 wheelchair users, 30 children, **Rakesh *chacha* and Suresh *mama*** as the keep-apart pair, 40 tables of 10 with **6 heaters** (warming about 8 tables well), 6 draughty tables (by the entrance), and 6 accessible tables (by the ramp). About 112 guests choose `prefer` (all the elderly plus some others) and about 25 choose `avoid` (young cousins headed for the dance floor). The demand for warm seats is deliberately higher than the supply.

---

## 6. Repo layout

```
shaadi-seating-solver/
├─ backend/amplify/             # (repo was later split into frontend/, backend/, shared/, docs/)
│  ├─ auth/resource.ts
│  ├─ data/resource.ts           # models + solvePlan custom mutation
│  ├─ functions/
│  │  ├─ start-solve/            # calls StartSyncExecution
│  │  ├─ validate/  build-units/  optimize/  pick-best/
│  └─ backend.ts                 # wires everything + Step Functions custom stack
├─ shared/solver/                # pure TS solver + types (imported by Lambdas & tests)
├─ src/                          # React app
│  ├─ pages/  Upload.tsx  Tables.tsx  Plan.tsx
│  └─ components/  FloorPlan.tsx  GuestPanel.tsx  DiffBanner.tsx
├─ scripts/make-sample.ts
├─ sample-data/guests.csv  tables.csv
├─ tests/solver.test.ts          # vitest
├─ README.md  WRITEUP.md  LICENSE (MIT)
```

---

## 7. Timeline & roles

Roles (if we're fewer than four, merge **A+B** and **C+D**):
- **A — Solver:** `shared/solver`, tests, sample generator
- **B — Frontend:** upload, tables editor, floor plan, guest panel, diff banner
- **C — AWS:** Amplify Gen 2 setup, Step Functions stack, startSolve, deploy, IAM
- **D — Product / story:** CSV template, sample data realism, UX copy, video script, writeup, README, screenshots

### Saturday Dec 19
| Time (IST) | A Solver | B Frontend | C AWS | D Product |
|---|---|---|---|---|
| **Now → +1h** | **All:** Builder Center student verification + profile pic & bio · create public GitHub repo, MIT license, first commit · agree on `shared/types.ts` (A drafts it, everyone signs off) | | | |
| +1h → +4h | Greedy + penalty function + tests | Vite app, CSV upload, guest table view | `npm create amplify@latest`, sandbox up, auth, data models, **dummy Step Functions with one Lambda end to end** | Sample generator + CSV template, start video script |
| +4h → +8h | Simulated annealing, repair mode, explanations | SVG floor plan, colour by zone, click guest → reason | Real state machine: Validate → BuildUnits → Map(Optimize) → PickBest → Save | Write README skeleton, test the UI as a "non-technical user" |
| +8h → +11h | Infeasibility diagnostics, tune weights on the sample | Late-RSVP form + diff banner, score panel | Hook Amplify Hosting to the repo (`main` auto-deploys) | Record rough screen captures |
| **Sat night checkpoint** | **Upload → Solve (Step Functions) → floor plan → late RSVP → Repair → diff works on the deployed URL.** If not, cut everything in "Should have" and fix only this. | | | |

### Sunday Dec 20
| Time (IST) | Work |
|---|---|
| 9 AM → 1 PM | "Should have" items (drag and drop with warnings, print cards), bug fixes, mobile layout check |
| 1 PM → 2 PM | **Feature freeze.** Fresh-account test of the deployed app from an incognito window |
| 2 PM → 5 PM | Record and edit the video (§8), upload to YouTube **unlisted**, check playback signed out |
| 5 PM → 7 PM | Finalise `WRITEUP.md` + README (screenshots, architecture diagram, AWS section, AI tools used, credits) |
| **7 PM → 8 PM** | **Submit the form.** Captain submits once. Confirm all members verified. |
| 8 PM → midnight | Buffer only. No new features. |

**Commit rule:** small commits, pushed at least every hour, by each person under their own name. The history is evidence that the work was done during the event.

---

## 8. Demo video (≤ 3:00, target 2:45)

| Time | Shot | Voice-over |
|---|---|---|
| 0:00–0:20 | Photo of a winter *shamiana* / heaters → a messy Excel guest list | "December wedding, 400 guests, 8 heaters. Every *dadi* wants the warm table, two uncles can't be in the same room, and Mrs Gupta's family just RSVP'd last night." |
| 0:20–0:35 | App landing page | "Shaadi Seating Solver is for whoever's stuck making the seating chart." |
| 0:35–1:05 | Load sample wedding → floor plan with 🔥 heaters and their warmth glow, draughty entrance, accessible ramp → mark the two uncles "keep apart" → filter "112 guests want to sit near a heater" | "Everyone wants the heater. There's warmth for 80." |
| 1:05–1:35 | Click **Solve** → **cut to AWS console: Step Functions execution graph** with the 6 parallel Map branches turning green → back to the floor plan | "Step Functions fans out six solver runs on Lambda and keeps the best one. Here's the actual execution." |
| 1:35–2:00 | Click Dadi → "2 m from heater, warmth 0.9, with family". Click a young cousin → "asked to avoid heater, near dance floor". Click an uncle → "kept apart from Suresh *mama*". Score panel: 0 hard violations, 104/112 heater wishes met. *(If built: heater advisor → "add one heater here → +23 wishes met".)* | Explanations and honest trade-offs |
| 2:00–2:30 | Add the late Gupta family (6 people, one wheelchair) → **Repair** → diff banner "6 added, 4 moved, 390 unchanged", highlighted on the floor plan | "Place cards you already printed are still valid." |
| 2:30–2:45 | Architecture diagram (Amplify, Cognito, AppSync, DynamoDB, Step Functions, Lambda) + repo URL | "Built on AWS in four days. Try it at …" |

Tips: record at 1080p, zoom the browser to 125%, use a clean browser profile with no bookmarks bar, and add captions (judges may watch muted).

---

## 9. Writeup outline (`WRITEUP.md`, also pasted into the form)
1. **The problem:** the winter wedding, scarce warm tables, late RSVPs (3–4 sentences)
2. **Who it's for**, and why it matters this season
3. **What we built:** features with 2–3 screenshots
4. **How it works:** solver approach in plain language (units → greedy → annealing → repair with minimal moves)
5. **Where AWS fits:** architecture diagram plus one line per service (Amplify Hosting/Auth/Data, Step Functions Express + Map, Lambda, DynamoDB, Cognito) and why Step Functions
6. **Challenges & what we learned**
7. **Tools used:** list every AI coding tool (required by the rules), plus libraries with credits
8. **Team:** names and roles
9. Links: deployed app, repo, video

---

## 10. Risks & what we cut first

| Risk | Mitigation |
|---|---|
| Step Functions + Amplify Gen 2 wiring takes too long | C does a **dummy end-to-end pipeline in the first 3 hours**. If it isn't done by Sat +6h, fall back to direct Lambda and add Step Functions back Sunday morning |
| Solver is slow or produces bad plans | Greedy alone is a valid answer. Annealing only improves it. The time budget guarantees a response |
| AWS account / credits issues | Use one team AWS account (free tier + $200 new-account credits). Credits request form on the event page if needed. Set a **$10 billing alarm** today |
| Deploy breaks on Sunday | Freeze at 1 PM. Keep the last good Amplify deployment |
| Video runs over 3:00 | Script first, rehearse once, cut the intro before cutting the AWS shot |
| A teammate isn't verified | Verification is item #1 today. Check everyone's Builder Center profile before submitting |

**Cut order if behind:** Bedrock explanations → print export → drag and drop → Cognito auth (use the API key) → score panel. **Never cut:** solve via AWS, late-RSVP repair, video showing AWS.

---

## 11. Submission checklist (Sun, before 8 PM IST)
- [ ] Repo is **public**, has README, LICENSE, `WRITEUP.md`, sample data, and setup instructions (`npm i && npx ampx sandbox && npm run dev`)
- [ ] Commit history is entirely within Dec 17–20
- [ ] Deployed Amplify URL works from incognito; sample wedding loads in one click
- [ ] Video ≤ 3:00, on YouTube, public/unlisted, **plays when signed out**, and shows the AWS console
- [ ] Writeup covers the problem, the build, where AWS fits, and the **AI tools used**
- [ ] Every team member is registered with their own account, checked in to Winter Hacks, and **student-verified on Builder Center** with a profile picture and bio
- [ ] Form submitted **once** by the captain; confirmation screenshot saved
- [ ] AWS resources left running until judging ends (the free tier covers it); billing alarm on
