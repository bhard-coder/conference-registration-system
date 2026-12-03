



# Decision 1: Choosing PostgreSQL over MongoDB

- Chose: PostgreSQL as the primary database, accessed through Prisma ORM.
- Rejected: MongoDB as a NoSQL database alternative.
- Why: The application contains highly related entities such as users, events, sessions, registrations and staff assignments. PostgreSQL provides relational constraints, foreign keys and transaction support, which are important for maintaining data consistency and preventing invalid registrations.

# Decision 2: allow organizer to create staff id/password and activate/deactivate staff account based on their work beahaviour

- Chose: staff is subjudice to organizer's views on him.
- Rejected: No control over the staff 
- Why: the organizer must have the authority to create staff accounts and activate/deactivate their accounts to maintain discipline at his event.

# Decision 3: Flexible Hold time window when attendee registered
- chose : allow organizer/staff to manually adjust the hold time window in minutes for a session , by default it is 30. 
- rejected : a default setting for all the session of all events. 
- why : it is not possible that al the organizer want same hold window time for the attendees.

# Decision 4: Choosing Separate Hosting Services
- Chose: Vercel for the React frontend, Render for the Express backend and Supabase for PostgreSQL.
- Rejected: Hosting the entire application on a single platform.
- Why: This separation allowed the frontend, backend and database to use hosting services suited to their respective responsibilities. It also kept the deployment architecture relatively simple and affordable for the assignment.

# decision 5 : waiting list/ 3-tier-ticketing (later reversed)
- decided to implement the waiting list option if more than capacity are registering but later dropped the idea due to complications and deadline.
- 3-tier included(1.attending session , 2.qna with speaker, 3, qna and meals) later dropped due to complications