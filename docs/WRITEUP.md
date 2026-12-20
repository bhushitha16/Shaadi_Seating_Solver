# Mehfil: Every guest has a place.

*Mehfil* means a gathering in Hindi and Urdu.

**Team Fury** · WeMakeDevs × AWS Builder Center Winter Hacks (Dec 17–20, 2026)

- Live app: https://main.d1dxxt7u975znw.amplifyapp.com
- Repository: https://github.com/bhushitha16/Shaadi_Seating_Solver
- Demo video: _link added on submission_

![Mehfil floor plan with a solved 400-guest wedding](screenshots/floor-plan.png)

## The problem

A December wedding in Jaipur: 400 guests, an open-sided *shamiana* and six rented heaters. Every *dadi* and *nana* wants the warm table. The young cousins want to sit away from the heaters, near the cooler and the dance floor. Wheelchair users need the tables by the ramp, and two uncles must not end up at the same table. The night before the wedding, one more family RSVPs: six people, one of them in a wheelchair.

Doing this seating chart by hand takes days of family negotiation, and every late change means starting again. The problem is worst in winter, because warmth is the scarce resource everyone competes for: in our sample wedding, 114 guests ask for a warm seat and only 80 exist.

## Who it is for

Whoever ends up with the seating chart: a wedding planner or a member of the family. They work from an Excel or Google Sheets guest list and are not technical.

## What we built

Mehfil is a web app that seats every guest automatically, explains each decision and repairs the plan when things change.

- **Guest list:** download a CSV template with the required columns, fill it in Excel or Google Sheets and import it, or load a 400-guest sample wedding. Each guest has an age group (toddler to elderly 80+), a climate preference (warm, no preference, or cool), and an optional wheelchair flag. Senior citizens and the elderly default to wanting a warm seat.
- **Venue editor:** set the venue size in metres, and drag and resize the stage, entrances, ramp, dance floor, buffet and pillars. Presets cover a lawn shamiana, a banquet hall and a rooftop terrace. A new size is checked before it is applied: realistic side lengths and proportions, enough floor area for the guests, and room for every table and feature.
- **Heaters and coolers:** place them on the plan. Each table's warmth is calculated from its distance to every device, and the plan shows each device's reach.
- **Solve:** zero hard-rule breaks. Table capacity is respected, with a wheelchair counting as 1.5 seats. Wheelchair users sit at accessible tables, and guests marked "keep apart" sit at different tables. Warm seats go first to wheelchair users and guests over 80, then to guests over 65, then to everyone else. Families stay together, and toddlers are kept off the table right beside a heater.
- **Explanations:** click any seat to see why the guest is there. A stats bar shows seats filled, rule violations, warm and cool requests met, and families kept together.
- **Late RSVP and Repair:** add a late family and press Repair plan. The new guests are seated while as few existing guests as possible move, so printed place cards stay valid. The app reports how many guests were added, moved and left unchanged.
- **Climate advisor:** suggests where one more rented heater or cooler would satisfy the most guests.
- **Interactive 3D view:** the solved plan as a 3D venue. Click a guest, table, heater or cooler to fly to it and see its details. Choose "Sit here" for a 360° view from any guest's seat.
- **Print and export:** a two-page print (floor plan, then table-by-table guest lists), and the guest list can be exported as CSV.
- **Works on any screen:** desktop, tablet and phone, in light and dark themes.

![3D view of the venue from above](screenshots/3d-overview.png)

![3D view zoomed in on one table, with its guest list](screenshots/3d-table.png)

## How the solver works

1. **Climate model:** each table gets a climate from −1 (right beside a cooler) to +1 (right beside a heater). Each device's effect fades to zero at the edge of its reach, and tables near an open entrance lose some warmth. A climate of 0.5 or more is a warm seat; −0.5 or less is a cool seat.
2. **Units:** each family is seated as one unit, and split across neighbouring tables only when it must be.
3. **Greedy start:** the hardest units are seated first (wheelchair users, the elderly, senior citizens, then the largest families). If a unit cannot fit anywhere, smaller units are moved to make room for it.
4. **Simulated annealing:** units are moved and swapped to minimise a weighted penalty. Unmet warm requests are weighted by priority, cool requests count, and so do elderly guests seated in a draught or by the speakers, toddlers beside a heater, and families split up. Any hard-rule break costs far more than all of these.
5. **Repair mode:** starts from the existing plan and adds a cost for every guest who moves.

## Where AWS fits

```
React app (AWS Amplify Hosting)
   │  Amazon Cognito identity pool: guest access, no sign-up
   ▼
AWS AppSync: solvePlan query ──► AWS Lambda start-solve ──► StartSyncExecution
   ▼
AWS Step Functions (Express) "SeatingSolver"
   Validate guest list ─► Can it be seated? ─┬─ no ─► Report the problems
                                             └─ yes ─► Map: 6 solver runs in parallel (Lambda solver-step)
                                                        ─► Pick the best plan, build explanations
   Execution logs ─► Amazon CloudWatch Logs
```

- **AWS Step Functions (Express):** the `SeatingSolver` state machine validates the guest list, then a **Map state runs six solver attempts in parallel**, each from a different random start, and keeps the best plan: fewest hard-rule breaks, then lowest penalty. If the guest list cannot be seated (for example, not enough accessible seats), a Choice state returns a clear explanation instead of a broken plan.
- **AWS Lambda:** `start-solve` is the API resolver that runs the state machine synchronously; `solver-step` runs each step of the workflow.
- **AWS AppSync:** the `solvePlan` GraphQL query.
- **Amazon Cognito:** an identity pool gives visitors guest access to the API, so no sign-up is needed.
- **Amazon CloudWatch:** logs every execution, so each solve can be inspected as a graph in the Step Functions console.
- **AWS Amplify Gen 2:** the whole backend (auth, API, functions and state machine) is defined as TypeScript code in `backend/amplify/`. Amplify Hosting serves the live app.

**Why Step Functions:** the parallel fan-out improves plan quality without making the user wait longer, since six attempts take about as long as one. It also gives built-in retries and a visual trace of every solve. The badge in the app's header shows "AWS Step Functions" when a plan came from AWS. If the backend is unavailable, the same solver code runs in a Web Worker in the browser, and the badge says so.

On the live app, a full solve of the 400-guest sample seats every guest with zero rule violations and runs six attempts on Step Functions in about five seconds.

## Challenges and what we learned

- **Scarcity has to be honest.** With 114 warm requests and 80 warm seats, not everyone can win. The app shows who missed out and why, instead of hiding it.
- **Some families cannot be seated by a single move.** A late family with a wheelchair user could get stuck, because no one move frees enough room. We added an ejection step that moves smaller families out of the way first.
- **Step Functions payloads are limited to 256 KB.** Seat assignments travel as compact maps, and explanations are built only in the final step.
- **Rendering 400 people in 3D in a browser.** Every chair, table and person is merged into a few meshes, so the 3D view stays smooth even on a phone.

## Tools used

- **AWS:** Amplify Gen 2, Amplify Hosting, AWS CDK, Step Functions, Lambda, AppSync, Cognito, CloudWatch
- **App:** React, Vite, TypeScript, three.js (3D view), Vitest (44 tests)
- **AI tool:** Claude Code (Anthropic), used for planning, code generation, debugging and testing.

## Team Fury

- Bhushitha Nagendra Kumar
- M S Vijay Vignesh

<img src="screenshots/phone.png" alt="Mehfil on a phone" width="300" />
