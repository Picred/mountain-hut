# TEAM 3 RETROSPECTIVE SPRINT 3

The retrospective should include _at least_ the following
sections:

- [process measures](#process-measures)
- [quality measures](#quality-measures)
- [general assessment](#assessment)

## PROCESS MEASURES 

### Macro statistics

- Number of stories committed vs done : 6 / 6
- Total points committed vs done : 14 / 14
- Nr of hours planned vs spent (as a team): 96h planned vs 95h 50m spent

**Remember**  a story is done ONLY if it fits the Definition of Done:
 
- Unit Tests passing
- Code review completed
- Code present on VCS
- End-to-End tests performed
- Integration Tests performed
- Code on documentation

### Detailed statistics

| Story                        | # Tasks | Points | Hours est. | Hours actual |
| ---------------------------- | ------- | ------ | ---------- | ------------ |
| _#0_                         | 14      | -      | 37h 35m    | 36h 35m      |
| #24 Identify overdue hikers  | 6       | 5      | 13h 30m    | 12h 55m      |
| #23 Register party members   | 6       | 2      | 10h        | 10h 15m      |
| #13 Change a reservation     | 6       | 3      | 11h 20m    | 14h 30m      |
| #14 Receive Updates          | 5       | 1      | 6h 20m     | 6h 10m       |
| #25 Access emergency details | 6       | 2      | 7h 55m     | 7h 30m       |
| #15 Cancel a reservation     | 6       | 1      | 9h 20m     | 7h 55m       |
   


- Hours per task <span style="color:red">per person</span> (average, standard deviation):
  - Average: 1.22h
  - Standard deviation: 0.74h
- Total task estimation error ratio: sum of total hours estimation / sum of total hours spent -1: $\frac{\text{96h}} {\text{95h 50m}} - 1 = 0.001739$

- Velocity stability: 0.123 
  - mean velocity = 15.33 Story Points, std dev = 1.89 Story Points across Sprints 1–3; < 0.2 threshold, indicating a stable and predictable velocity
- Flow efficiency: 79.74% (avg active time in `In Progress`: 1d 5h 11m / avg cycle time: 1d 12h 36m across Sprint 3 tasks)

## QUALITY MEASURES 

- Unit Testing:
  - Total hours estimated: 10h 35m
  - Total hours spent: 10h 35m
  - Nr of automated unit test cases: 209
  - Coverage (if available):  87.88% Statements, 82.92% Branches, 84.5% Functions, 89.59% Lines
- Integration testing:
  - Total hours estimated: 9h 25m
  - Total hours spent: 9h 30m
- E2E testing:
  - Total hours estimated: 9h 35m
  - Total hours spent: 9h 25m
- Code review: 
  - Total hours estimated : 8h 55m
  - Total hours spent: 8h
- Technical Debt management:
  - Strategy adopted (summary): On every PR to main it is required new issues to be fixed before merging. Issues are prioritized by worst-rated metric, evaluating the following category order: Maintainability > Reliability > Security.
  - Total hours estimated at sprint planning: 12h
  - Total hours spent: 10h 25m
  


## ASSESSMENT

- What caused your errors in estimation (if any)?

  - The overoll error is small, we improved our estimation of code reviews.
  - We had some errors in estimation in user story 13 (Change a reservation) due to the fact that we had to wait for an answer by the product owner and in the meantime we started implementation leaving out some details (to avoid being extremely late) but eventually we had to go back and fix some parts to be compliant to the answer we got.
  - On the contrary, user story 15 (Cancel a reservation) demamnded less time because it was basically already implemented.
  - We also overestimated technical debt task because the severity seemed grave but eventually discovered we didn't have many issues to solve and not much time was needed.

- What lessons did you learn (both positive and negative) in this sprint?

  Positive:
  - We learned our pace and ability to solve different tasks to better estimate and assign them.

  Negative:
  - We should try to analyse what to ask the product owner in the beginning to avoid doubts that can cause stalling in development.

- Which improvement goals set in the previous retrospective were you able to achieve? 

  - Reserved time for frontend refactoring in story #0 and extended time in test tasks to account for old tests that may break after new functionalities are introduced.
  
- Which ones you were not able to achieve? Why?

  N/A

- Improvement goals for the next sprint and how to achieve them (technical tasks, team coordination, etc.)
  
  - Better manage the code shared among different stories and functionalities (validators, services, ...) to avoid having to solve repeated code issues. This can be achieved by checking better what the other members have done before us.
  - Take some time during or right after sprint planning to reflect on every issue we might have to ask to the product owner.

- One thing you are proud of as a Team!!

  We completed all the committed stories with an estimation error below 1% and most issues regarding technical debt were extinguished.