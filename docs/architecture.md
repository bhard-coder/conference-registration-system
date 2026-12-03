Architecture

Q1.What are the moving pieces, and how do they talk to each other and where does each run ?

Answer 1.

1.Frontend(react,vite)- provides users(organizer,staff) to manipulate attendee details and status. organizer can manipulate events whereas    staff can do some only  for session assigned to. runs on vercel ,hosts frontend, serves users through web browser

2.Backend(Node, Express)- handles logic,authentication,database operation by processing request from frontend and communicates(write,update) to database. runs on render (expiry scheduler is a part)

3 REST API - frontend communicates with the backend through REST API endpoints using HTTP requests. JSON is used to exchange data between these two layers.

4.JWT based authentication verifies user roles , so that role based access is granted.

5.Database(PostgreSQL with SupaBase)- PostgreSQL stores application data, including users, events, sessions, registrations, staff assignments, registration history, and capacity alerts. Supabase hosts the production database.

6.Prisma ORM: Prisma acts as the database access layer. It handles database queries, relationships, migrations, and transactions while providing type-safe database operations. runs within render

7.CSV Import and Export: The backend processes attendee CSV uploads, validates individual rows, reports import results .processing occurs on render


8.Dashboard and Reporting: The backend provides aggregated information about registrations, attendance, session capacity, and reservation statuses. The frontend displays this information through dashboard components and charts.

9.Deployment Infrastructure: The React frontend is deployed on Vercel, the Express backend runs on Render, and Supabase provides the hosted PostgreSQL database. The frontend communicates with the deployed backend using vercel API URL.


Q2. What is the request path for one representative user action, end to end?

Answer 2.

Request path: Creating an event (end to end)
1. User interaction: The Organizer logs in and opens the event creation form on the React frontend.

2. Form submission: The Organizer enters event details such as event name, description, start date, end date and venue, then clicks the Create Event button.

3. API request: The frontend sends an HTTP POST request containing the event details in JSON format to the backend REST API.

4. Authentication: The Express backend verifies the JWT token to identify the logged-in user.

5. Authorization: The backend checks whether the authenticated user has the Organizer role. Staff users are not allowed to create events.

6. Input validation: The backend validates the submitted data to ensure that required fields and event dates are valid.

7. Database operation: The backend uses Prisma ORM to execute the database operation and save the event record in Supabase PostgreSQL.

8. API response: After successful creation, the backend returns an appropriate HTTP response containing the newly created event details.

9. Frontend update: The React frontend receives the response, updates the event list and displays a success message to the Organizer.

10. Persistent storage: The event remains stored in Supabase and can be accessed later by authorized users.


Q3.What did you decide *not* to build, and why?

Answer 3. 

1.payment gateway having variuos tickets.
2.I have not considered reserve->confirm->check-in as 1 seat as stated in point 4 , instead reserved alone occupies a seat in session , because it would be unethiical for organizer to register more attendee by displaying reserved registered attendee.   
3. change password for both roles not there.
4.waiting list is not there hence cannot handle more attendees in list if more than capacity is there.  















