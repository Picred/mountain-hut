# TEAM 3 RETROSPECTIVE SPRINT 4

The retrospective should include _at least_ the following
sections:

- [process measures](#process-measures)
- [quality measures](#quality-measures)
- [general assessment](#assessment)

## PROCESS MEASURES

### Macro statistics

- Number of stories committed vs done : 7 / 7
- Total points committed vs done : 18 / 18
- Nr of hours planned vs spent (as a team): 96h planned vs 97h 10m spent

**Remember** a story is done ONLY if it fits the Definition of Done:

- Unit Tests passing
- Code review completed
- Code present on VCS
- End-to-End tests performed
- Integration Tests performed
- Code on documentation

### Detailed statistics

| Story                        | # Tasks | Points | Hours est. | Hours actual |
| ---------------------------- | ------- | ------ | ---------- | ------------ |
| _#0_                         | 11      | -      | 34h 5m     | 37h          |
| #16 Join a waiting list      | 6       | 5      | 15h        | 14h 35m      |
| #26 Notify late hiker        | 6       | 2      | 7h 45m     | 8h 15m       |
| #17 Close a slot             | 6       | 2      | 7h 15m     | 7h 5m        |
| #18 Handle affected bookings | 6       | 1      | 4h 40m     | 4h 55m       |
| #19 Modify a slot            | 6       | 3      | 11h 30m    | 10h 55m      |
| #27 Update hiking plans      | 6       | 2      | 6h 15m     | 5h 40m       |
| #28 Register a hiker's plan  | 6       | 3      | 9h 30m     | 8h 45m       |

- Hours per task <span style="color:red">per person</span> (average, standard deviation), team meetings and sprint planning excluded:

|            | Average | StDev |
| ---------- | ------- | ----- |
| Estimation | 1.64h   | 0.91h |
| Actual     | 1.66h   | 1.02h |

- Total task estimation error ratio: sum of total hours estimation / sum of total hours spent -1: $\frac{\text{96h}} {\text{97h 10m}} - 1 = -0.0120$

- Velocity stability: 0.125
  - mean velocity = 16 Story Points, std dev = 2 Story Points across Sprints 1–4; < 0.2 threshold, indicating a stable and predictable velocity

## QUALITY MEASURES

- Unit Testing:
  - Total hours estimated: 10h 20m
  - Total hours spent: 9h 20m
  - Nr of automated unit test cases: 273
  - Coverage (if available): 84.57% Statements, 74.95% Branches, 85.79% Functions, 86.87% Lines
- Integration testing:
  - Total hours estimated: 9h 30m
  - Total hours spent: 9h 25m
- E2E testing:
  - Total hours estimated: 10h 25m
  - Total hours spent: 10h 15m
- Code review:
  - Total hours estimated : 7h 55m
  - Total hours spent: 8h 5m
- Technical Debt management:
  - Strategy adopted (summary): Code quality is checked with SonarCloud on every PR to main. In some cases PRs were merged even if the SonarCloud check failed and additional PRs were opened to fix the new issues, which were all handled and solved as soon as possible. The remaining issues are prioritized by worst-rated metric (Maintainability > Reliability > Security) and by severity (Blocker and High fixed within the sprint). This sprint we also added a formatter and a lint check in CI.
  - Total hours estimated at sprint planning: 4h
  - Total hours spent: 3h 15m

## ASSESSMENT

- What caused your errors in estimation (if any)?

  - The overall error is small, but story #0 took longer than estimated, mainly because checking that the old user stories were still compliant required more fixes than expected: new features such as the waiting list and the slot closure changed the behaviour of stories already done.
  - On the contrary, technical debt took less than estimated, since most issues had already been fixed in the previous sprint and the remaining ones (mainly security hotspots on HTTP/TLS) were quick to solve, and most of the user stories took slightly less than estimated too, balancing the overall error.

- What lessons did you learn (both positive and negative) in this sprint?

  Positive:
  - Reserving explicit tasks in story #0 to refactor tests and check the old user stories helped us catch regressions before the demo instead of after it.

  Negative:
  - The refactoring of the test suite lowered the total coverage: only at the end of the sprint we added new tests, which brought it back almost to the previous level (84.57% statements compared to 87.88% in sprint 3).

- Which improvement goals set in the previous retrospective were you able to achieve?

  - Checking well our teammates' work, we managed to use effectively the shared code (between different stories or functionalities): as a consequence the few duplication issues were fixed within the sprint.

- Which ones you were not able to achieve? Why?

  - The goal about the questions to the product owner was partially achieved: we managed to reflect on the questions that had to be asked to the product owner during the sprint, however we did not think about the interaction between new and old features, and this slowed down our work.

- Improvement goals for the next sprint and how to achieve them (technical tasks, team coordination, etc.)

  - Reflect better on the interactions and possible doubts between the already present stories and the new ones.
  - When we refactor the code or the tests, check the coverage and fix any drop immediately, instead of waiting for the end of the sprint.

- One thing you are proud of as a Team!!

  We completed all the 7 committed stories with an estimation error below 2%, keeping a stable velocity across all four sprints.
