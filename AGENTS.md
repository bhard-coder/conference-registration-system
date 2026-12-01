
# Project Development Rules

Project: Conference Registration Management System

## General rules
- Follow the approved project architecture.
- Do not make major architectural decisions without approval.
- Do not install unnecessary dependencies.
- Keep frontend and backend code separate.
- Write modular, readable and maintainable code.
- Explain every significant change.

## Backend rules
- Enforce authentication and authorization on the server.
- Validate all incoming requests.
- Never trust frontend role checks.
- Use database transactions for capacity-sensitive operations.
- Prevent concurrent overbooking.
- Enforce registration state transitions centrally.
- Maintain append-only registration history.

## Frontend rules
- Create reusable React components.
- Implement loading, error and empty states.
- Provide role-appropriate interfaces.
- Make the interface responsive.

## Database rules
- Use Prisma migrations.
- Never silently delete important registration history.
- Maintain referential integrity.
- Use appropriate indexes and constraints.

## Development workflow
- Work on one feature at a time.
- Explain the implementation before major changes.
- Run tests after implementation.
- Report changed files and dependencies.
- Never claim a feature is complete without testing it.
- Ask before destructive database operations.


## Maintainability and Change Management

- Keep modules independent and maintain clear separation of concerns.
- Avoid duplicating business logic.
- Centralize registration lifecycle and capacity logic.
- Use database migrations for schema changes.
- Build reusable frontend components.
- Keep configuration in environment variables.
- Before implementing a new feature, identify affected modules.
- Explain potential breaking changes and migration requirements.
- Never silently modify existing business rules.
- Preserve all ten original assignment requirements.
- Run regression tests after changes.
- Ask for approval before high-impact architectural changes.
 -new functionalities may be added. 