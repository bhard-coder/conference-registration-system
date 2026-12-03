
## some AI Usage Log

# To chieve control over staff from menu bar :
prompt: "in the staff accounts section of organizer maintain name of sessions active/alloted for the staff also having control to assign/deassign from there."

issue was resolved and now we can see all staff details at one place.


#  prompt : " allow status to change from deactivated to active , allow button for activation of staff status for deactivated staff instead of just blank when deactivated "

staff account status can be changed by organizer now .

## Using consistent date format everywhere dd-mm-yyy
prompt - " change date formats to dd-mm-yyyy wherever dates used "

# Adding 3 tier tickets later reversed
prompt " add 3 tickets for a session: 
1. Re.100 for attending session.
2. Re.200 attending session with raising query with guest speaker
3. Re.300 includes food apart from above 2 "

# Waiting list feature - later reversed
prompt " if capacity for session is full , the attendee may be added to a waiting list , hence add waiting list feature "


# Deploying database 
prompt
"Inspect my existing Prisma configuration and report:
1. Which environment variables are used for PostgreSQL connections?
2. Does the schema use DATABASE_URL and DIRECT_URL?
3. Does the Prisma configuration support Supabase Session Pooler on port 5432?
4. What production migration command should I use?
5. Are any changes required for deployment on Render?

Do not modify any files. Do not display actual database credentials."

# Deploying backend
prompt " Prepare the backend for deployment on Render based on the inspection report.

Make only the following changes:

1. Fix the server/package.json start script to use the verified compiled entry point: node dist/src/index.js.
2. Update server/src/index.ts to bind the Express server to 0.0.0.0 and use the configured PORT.
3. Verify the production Organizer seed command works with the existing TypeScript seed script. Prefer using the existing tsx command if appropriate rather than unnecessarily changing seed logic.
4. Verify the backend build produces dist/src/index.js.
5. Verify Prisma Client generation and the production migration command.
6. Preserve the existing local development workflow.
7. Do not change the database schema, registration logic, capacity locking, cron scheduler, authentication or RBAC.
8. Do not expose or commit database credentials.

Run TypeScript checks, production build and automated tests.

Report every changed file and the exact build, start, migration and seed commands."
---------------------------------------------------------

### . Architecture & Development Plan Refinement
- Tool: Google Antigravity
- Purpose: Finalizing technical architecture, lock ordering, Event timezone handling, RBAC matrix, and Phase 1 checklist
- Prompt: User review & refinement instructions for `docs/architecture.md` and `docs/development-plan.md`
- AI contribution: Updated schema, endpoint inventory, lock hierarchy (`Session -> Registration -> SessionCapacityAlert`), and test plan
- My contribution: Reviewed and approved decisions, added `Event.timezone`, `DATE` event bounds, email normalization, organizer protection, and `GET /api/events/:eventId/sessions`

### . Phase 1 Scaffolding & Foundation Tests
- Tool: Google Antigravity
- Purpose: Implementing `server/` and `client/` TypeScript foundations, Prisma schema/migration, auth middleware, seed script, and Phase 1 tests
- Prompt: Phase 1 implementation scope with refinements
- AI contribution: Generated `server/` and `client/` scaffolds, Prisma migration SQL (with partial unique indexes & immutability trigger), auth middleware, reusable React components, and Vitest test suites
- My contribution: Approved Phase 1 scope, reviewed generated files, and verified test/migration status
