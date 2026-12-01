
## AI Usage Log

### 1. Requirement Analysis
- Tool: Google Antigravity
- Purpose: Analysing the ten requirements
- Prompt: [Record the actual prompt]
- AI contribution: [What AI suggested]
- My contribution: [What I reviewed or changed]

### 2. Database Design
- Tool: Google Antigravity / ChatGPT
- Purpose: Schema suggestions and relationships
- Prompt: [Actual prompt]
- AI contribution: [Actual output used]
- My contribution: [Final decisions]


### 3. Architecture & Development Plan Refinement
- Tool: Google Antigravity
- Purpose: Finalizing technical architecture, lock ordering, Event timezone handling, RBAC matrix, and Phase 1 checklist
- Prompt: User review & refinement instructions for `docs/architecture.md` and `docs/development-plan.md`
- AI contribution: Updated schema, endpoint inventory, lock hierarchy (`Session -> Registration -> SessionCapacityAlert`), and test plan
- My contribution: Reviewed and approved decisions, added `Event.timezone`, `DATE` event bounds, email normalization, organizer protection, and `GET /api/events/:eventId/sessions`

### 4. Phase 1 Scaffolding & Foundation Tests
- Tool: Google Antigravity
- Purpose: Implementing `server/` and `client/` TypeScript foundations, Prisma schema/migration, auth middleware, seed script, and Phase 1 tests
- Prompt: Phase 1 implementation scope with refinements
- AI contribution: Generated `server/` and `client/` scaffolds, Prisma migration SQL (with partial unique indexes & immutability trigger), auth middleware, reusable React components, and Vitest test suites
- My contribution: Approved Phase 1 scope, reviewed generated files, and verified test/migration status
