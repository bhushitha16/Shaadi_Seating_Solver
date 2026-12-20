# Mehfil

<img src="frontend/public/logo.png" alt="Mehfil logo" width="96" />

*Every guest has a place.*

**Seat 400 guests at a winter wedding, where everyone wants the table next to the heater (and the young cousins want the cooler by the dance floor).**

Built by **Team Fury** (Bhushitha Nagendra Kumar, M S Vijay Vignesh) for WeMakeDevs × AWS Builder Center **Winter Hacks** (Dec 17–20, 2026).

**Live app:** https://main.d1dxxt7u975znw.amplifyapp.com · Repository: https://github.com/bhushitha16/Shaadi_Seating_Solver · Writeup: [docs/WRITEUP.md](docs/WRITEUP.md)

![Mehfil floor plan](docs/screenshots/floor-plan.png)

Upload a guest list, draw your venue (or start from a preset), place heaters and coolers, and press **Solve**. AWS Step Functions runs six solver attempts in parallel on Lambda and keeps the best plan. The plan:

- gives **warm seats to the guests who asked for them**, oldest and most vulnerable first, and seats guests who asked for a **cool spot** away from heaters and next to coolers
- puts **wheelchair users at accessible tables** by the ramp (a wheelchair takes 1.5 seats, because a chair is removed)
- keeps **the two uncles at separate tables**
- keeps **families together** and keeps **toddlers off the table right beside a heater**
- **explains every seat** (for example: "Table 8 (warm). Warm seat requested: seated near a heater. Seated with their full party.")

When a family **RSVPs at the last minute**, press **Repair plan**. The new family is seated with as few other guests moved as possible, so place cards you've already printed stay valid. The **climate advisor** tells you where one more rented heater or cooler would help the most guests.

**Your venue, your layout:** set the size in metres; drag and resize the stage, entrances, ramp, dance floor, buffet and pillars; click to add tables or auto-arrange them: tables go in front of the stage with a clear view, walkways by the ramp, entrance, dance floor and buffet stay open, wheelchair tables sit next to the ramp, and any heater or cooler left in the way is moved. Presets: lawn *shamiana*, banquet hall, rooftop terrace. Table zones follow the layout automatically (near an entrance = draughty, near the ramp = accessible, near the stage or dance floor = loud), and you can override them by hand. Layouts can be exported and re-imported as JSON.

**See it in 3D:** open the solved plan as a 3D venue, click any guest, table, heater or cooler to fly to it and see its details, or choose **Sit here** for a 360° view from that guest's seat. The app works on desktop, tablet and phone.

## Where AWS fits

```
React app (Amplify Hosting)
   │  Cognito identity pool (guest access, no sign-up needed)
   ▼
AppSync (Amplify Data) ── solvePlan query ──► Lambda start-solve ── StartSyncExecution ──►
Step Functions Express "SeatingSolver":
   Validate guest list ─► Can it be seated? ─┬─ no ─► Report problems
                                             └─ yes ─► Map: Run 6 solvers in parallel (Lambda solver-step)
                                                        ─► Pick best plan (explanations + diff)
Execution logs → CloudWatch Logs (every run is visible as a graph in the Step Functions console)
```

| Service | Role |
|---|---|
| **AWS Amplify Gen 2** | Backend as TypeScript code (`backend/amplify/`); Amplify Hosting serves the live app |
| **AWS Step Functions (Express)** | Orchestrates validate → 6 parallel solver runs → pick best |
| **AWS Lambda** | `start-solve` (AppSync resolver) and `solver-step` (the solver) |
| **AWS AppSync** | The `solvePlan` GraphQL query |
| **Amazon Cognito** | Identity pool guest access for the API |
| **Amazon CloudWatch** | State machine execution logs |

If the backend isn't deployed, the app runs **the same solver code in a Web Worker** in your browser. The badge in the top right shows which one solved your plan.

## How the solver works

1. **Climate model:** each table gets a climate from −1 (right by a cooler) to +1 (right by a heater). Every device fades linearly to zero at its reach, devices of the same kind add up, and draughty tables lose 0.3. Climate ≥ 0.5 is a "warm seat" and ≤ −0.5 is a "cool seat".
2. **Units:** families (`party_id`) are seated as one unit. A family bigger than a table is split across neighbouring tables, and so is a family containing a keep-apart pair.
3. **Greedy start:** the hardest units go first (wheelchair → elderly 80+ → senior citizens → size). A unit that can't fit anywhere gets room made for it by moving smaller units elsewhere.
4. **Simulated annealing:** the search moves or swaps units, minimising `10 000 × hard violations + soft penalties`:
   - heater-wish penalty = priority × (1 − warmth), with priority 3 for wheelchair users and the elderly (80+), 2 for senior citizens (65–79), 1 for others
   - cool-spot penalty = warmth + (1 − coolness)
   - elderly guests in a draught or by the speakers, toddlers beside a heater, split families, friends apart
5. **Repair mode:** starts from the previous plan and adds a penalty for every guest who moves.
6. **Step Functions** runs six seeds in parallel and keeps the best: fewest hard violations, then lowest penalty.

## Run it locally

```bash
npm install
npm run dev          # http://localhost:5173 (browser solver)
npm test             # 47 tests (solver, layouts, CSV)
npm run typecheck    # frontend and backend
npm run sample       # regenerate sample-data/*.csv
```

## Deploy to AWS

You need an AWS account with credentials set up locally (`aws configure` or `npx ampx configure profile`). Use region `ap-south-1`.

```bash
npm run sandbox      # deploys a personal backend from backend/ and writes frontend/amplify_outputs.json
npm run dev          # the app now solves on AWS Step Functions
```

For a public URL, either connect the repo in the AWS Amplify console (**Create new app → GitHub → this repo/branch**; `amplify.yml` then builds the backend and frontend on every push), or run `npm run build` and upload the contents of `frontend/dist` as a manual deployment. The live app above is a manual deployment of `frontend/dist`.

## Guest CSV format

Use **⋯ → Download CSV template** in the header (or **CSV template** in the Guests tab) to get a file with these columns and example rows.

| column | example | notes |
|---|---|---|
| `name` | Kamla Devi Sharma | required |
| `party_id` | SHARMA-1 | people with the same id sit together |
| `side` | bride / groom | |
| `age_group` | senior citizen | toddler (under 5), child (5–12), teenager (13–19), adult (20–39), middle-aged (40–64), senior citizen (65–79), elderly (80+). Plurals and an exact age (e.g. `82`) also work; blank = adult |
| `wheelchair` | yes / no | |
| `heater` (or `climate`) | prefer / neutral / avoid (also warm / cool) | prefer = warm spot, avoid = cool spot; blank = prefer for senior citizens and the elderly, otherwise neutral |
| `knows` | g012;g013 | ids or names, `;`-separated |
| `keep_apart_from` | Suresh Mathur | ids or names, `;`-separated |

See [sample-data/guests.csv](sample-data/guests.csv) for all 400 sample guests.

## Project layout

```
frontend/            React + Vite app
  src/               floor plan, panels, AWS/browser solve
backend/             AWS backend (run Amplify commands from here)
  amplify/           Amplify Gen 2: auth, data API, Lambda functions, Step Functions state machine
shared/              code used by both the frontend and the Lambdas
  solver/            types, climate model, units, annealing, report
  layout.ts          venue features, automatic zones, presets, auto-arrange
  csv.ts, sample.ts  CSV import/export, 400-guest sample wedding
docs/                project plan and hackathon writeup
tests/               vitest suite
scripts/             sample-data generator
sample-data/         sample guests.csv and tables.csv
```

Dependencies are installed once at the repository root.

## Credits

Built with React, Vite, three.js, AWS Amplify Gen 2, AWS CDK and Vitest (all MIT or Apache-2.0). AI tool used: Claude Code (Anthropic), for planning, code generation, debugging and testing. All code was written during the hackathon.

## License

MIT. See [LICENSE](LICENSE).
