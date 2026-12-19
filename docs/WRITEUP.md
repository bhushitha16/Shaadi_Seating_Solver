# Shaadi Seating Solver: writeup (draft)

> Fill in the TODOs (team, links, final numbers from the deployed run) before submitting.

## The problem
A December wedding in Jaipur: 400 guests, an open-sided *shamiana*, and six rented heaters. Every *dadi* and *nana* wants the warm table, the young cousins want to be far from the heaters and near the dance floor, wheelchair users need the tables by the ramp, and two uncles must not end up at the same table. The night before, the Gupta family RSVPs: six more people, one in a wheelchair. Doing the seating chart by hand takes days of family politics, and every late change means redoing it.

## Who it's for
Whoever got stuck with the seating chart: a wedding planner or a family member. They work from an Excel or Sheets guest list and aren't technical. The problem is at its worst in winter, because warmth is the scarce resource everyone competes for.

## What we built
- **Import a guest CSV** or load a 400-guest sample wedding with one click
- **Place heaters on the floor plan.** Table warmth is computed from distance to the heaters, so moving a heater changes it.
- **Heater preference per guest:** near, no preference, or away. Each guest has an age group (toddler, child, teenager, adult, middle-aged, senior citizen, elderly 80+); senior citizens and the elderly default to "near".
- **Solve:** zero hard-rule breaks (capacity with wheelchairs counted as 1.5 seats, accessible tables, keep-apart). Warm seats go first to wheelchair users and guests over 80, then over 65, then everyone else.
- **Explanations** for every seat, plus a stats bar (e.g. "🔥 66/114 heater wishes met · 80 warm seats")
- **Late RSVP → Repair:** seats the new family and moves only a handful of guests ("6 added · 5 moved · 395 unchanged")
- **Heater advisor:** "rent one more heater, put it *here*: 8 more guests who want warmth get it"
- **Export** a plan CSV and print table cards

TODO: add 2–3 screenshots.

## How it works
Families are grouped into units. The hardest units are seated first (wheelchair users, the elderly, senior citizens), and a unit that can't fit gets room made by moving smaller units elsewhere. Simulated annealing then moves and swaps units to minimise a weighted penalty: heater wishes weighted by priority, heater-avoiders kept cool, elders out of the draught, toddlers off the table beside a heater, families together. Repair mode starts from the previous plan and adds a cost for every guest moved.

## Where AWS fits
- **AWS Step Functions (Express):** the `SeatingSolver` state machine validates the guest list, then a **Map state runs 6 solver attempts in parallel** with different random starts and picks the best. If the input can't be seated (e.g. not enough accessible seats), a Choice state returns a clear explanation instead.
- **AWS Lambda:** `start-solve` is the API resolver that calls the state machine synchronously; `solver-step` runs each state.
- **AWS Amplify Gen 2:** all infrastructure as TypeScript code, plus hosting and CI/CD from GitHub.
- **AWS AppSync:** the `solvePlan` query. **Amazon Cognito** identity pool gives guest access, so no sign-up is needed. **Amazon CloudWatch** logs every execution, so each run appears as a graph in the console.

Why Step Functions: the parallel fan-out improves plan quality without making the user wait longer. It also gives retries for free and a visual trace of every solve.

## Challenges & what we learned
- Warm seats are scarce on purpose (114 want one, 80 exist), so the system has to be honest about who didn't get one, and why.
- A late family with a wheelchair could get stuck: there's no single move that fits them in. We added an "ejection" step that makes room first.
- Keeping each Step Functions payload under 256 KB: assignments are compact maps, and explanations are built only in the final step.

## Tools used
- AWS Amplify Gen 2, AWS CDK, Step Functions, Lambda, AppSync, Cognito, CloudWatch
- React, Vite, TypeScript, Vitest
- **AI coding tools:** Claude Code (Anthropic) was used for planning and code generation.

## Team
TODO: names and roles

## Links
- Live app: TODO (Amplify URL)
- Repo: https://github.com/bhushitha16/Shaadi_Seating_Solver
- Demo video: TODO (YouTube, unlisted)
