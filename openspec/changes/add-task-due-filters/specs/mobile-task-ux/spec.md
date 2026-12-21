## ADDED Requirements

### Requirement: Filter Tasks by local due date
The Web App SHALL let users filter the current Tasks list by due date on desktop and mobile without requesting additional data. It SHALL use the device's local calendar date and preserve search, category, completion visibility and sorting.

#### Scenario: Review overdue work
- **WHEN** a user selects overdue while completed tasks are visible
- **THEN** only unfinished tasks with a valid due date before today appear
- **AND** all list views mark those tasks with visible overdue text beside the date

#### Scenario: Plan today or the next seven days
- **WHEN** the user selects today or the next seven days
- **THEN** today matches only the current local date and the seven-day range runs from today through the sixth following calendar day, inclusive
- **AND** returning to the app on a different local date refreshes the date-dependent view

#### Scenario: Find undated tasks and reset the filter
- **WHEN** the user selects no due date
- **THEN** only tasks with no due date appear
- **AND** choosing the default all-dates option removes only the date restriction

#### Scenario: Combined filters have no matches
- **WHEN** the selected due-date filter combined with the other filters excludes every task
- **THEN** the list indicates that no tasks match
