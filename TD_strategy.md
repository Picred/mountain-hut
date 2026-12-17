# Technical debt management and strategy

## Code and quality checks inclusion within sprint activities

The code and quality checks are performed through the software SonarCloud, automatically linked to the repository, in order to do CI checks whenever a Pull Request is done towards the main branch. PR checks should be passed before merging a Pull Request in main: if a check fails, the new issues are fixed efficiently on a separate branch, which is then merged in main through a dedicated Pull Request. Moreover each time a Pull Request is merged the SonarCloud page of the project is updated, showing all the new issues related to the new version of the main branch. After each merge the SonarCloud dashboard is checked.

## Main metrics

Here are listed the main metrics taken into account for our project:

- Security (grade: A)
- Reliability (grade: A)
- Maintainability (grade: A)
- Duplication (<=3%)

Coverage is not tracked on SonarCloud because test reports are not uploaded.

## Technical Debt management

The technical debt is managed through a dedicated task in story #0, whose hours are estimated at sprint planning according to the open SonarCloud issues.

### Metrics priorities

Issues are fixed starting from the characteristic with the worst rating; with the same ratings, the following order applies:

1. Maintainability
2. Reliability
3. Security

Prioritising maintainability helps to decrease the effort of adding new features or modifying existing ones: due to our agile/scrum working style, we highlighted it as the main priority.

Reliability is in second place due to the demos for the project stakeholders: the application's functions must work properly.

Security is last because our project is still a draft and will not be put on the market, so it is not urgent to manage it.

### Issue priorities

Issues are handled based on the severity assigned by SonarCloud, from the most to the least severe:

1. Blocker
2. High
3. Medium
4. Low
5. Info

Blocker and High issues must be fixed within the current sprint. Any Blocker issue, including security ones, is fixed immediately and takes precedence over the priority order above. If the hours assigned are not enough, additional hours are allocated to the problem resolution.

Medium and Low issues are fixed during the technical debt hours, following the characteristic priority (Maintainability, Reliability, Security). Info issues are evaluated case by case and fixed only if time allows.

New issues introduced by a user story should be fixed in the same Pull Request before merging; otherwise they are fixed on a separate branch, merged in main through a dedicated Pull Request.

### Workflow and internal organization

All the members of the team take turns in managing technical debt, for as much time as it is allocated during the sprint: there is no fixed order, whoever is available to work can manage it.
Regarding the git workflow, in order not to create any problem for the user stories Pull Requests, the process is the following:

1. create a `fix` branch from `dev`;
2. after fixing the problem, merge the `fix` branch into `dev`;
3. merge `dev` into `QA`;
4. update tests in `QA`;
5. create a new branch from `main`;
6. merge ONLY the changes done in `QA` in the newly created branch with a cherry pick;
7. merge the newly created branch in `main` through a Pull Request.
