
### Links 

GitHub Repo -  https://github.com/bhard-coder/event_management_systemBUSY_Infotech 
Live application -  https://conference-registration-system-plum.vercel.app/ 

### Notes for reviewer
 sign in may take some time , kindly be patient
1.creating events/sessions may take time and page may reload.
2. on assigning staff/searching via filters page may reload. 
3. host may sleep if left idle for 10-15 minutes.
4.  while importing csv file (name,email) column is mandatory.
5. if same entries are imported , 1st is considered to register.

## Demo Credentials 

|          Role        |            Email           | Password   |
|----------------------|----------------------------|------------|
|     Organizer        | organizer@conference.local | organizer  |
| Staff 1 (Ajay Kumar) |     ajay@gmail.com         | ajay1234   |
| staff 2 (Dheeraj)    |     dheeraj@gmail.com      |  dheeraj12 |
| staff 3 (Aman)       |     aman@gmail.com         | aman1234   | 
| staff 4 (Lalit)      |     lalit@gmail.com        | lalit1234  |

-------------------------------------------------------------------------------

## Stack

|     Layer  | What you used                     | Why |
|------------|-----------------------------------|-----|
| Frontend   |React,vite,TypeScript              | To build a responsive, component-based user interface with fast development and type safety.|
| Backend    | Node.js,Express.js,TypeScript     |To build REST APIs, handle business logic, authentication, role-based access control, and registration workflows. |
| Database   |PostgreSQL (Supabase), Prisma ORM  | To store relational application data reliably and enforce data integrity, transactions, and capacity constraints.|
| Hosting    | Vercel (Frontend),Render(Backend),Supabase(Database)| To deploy frontend,host API,and manage PostgreSQL database using separate cloud services. |


## Goal checklist

Mark each honestly. Partial is fine — say what is partial.

| Goal || Status      |                  Notes                                      |
|------||-------------|-------------------------------------------------------------|
| 1    ||    Done     | Organizers can create and change staff account status       |
| 2    ||    Done     |                                                             |
| 3    ||    Done     |                                                             |
| 4    ||    Done     | flexible time window added, reserved = 1 seat               |
| 5    ||    Done     |                                                             |
| 6    ||    Done     |                                                             |
| 7    ||   Partial   |                                                             |
| 8    ||    Done     |                                                             |
| 9    ||    Done     |                                                             |
| 10   ||    Done     |                                                             |
---------------------------------------------------------------------------------------
### Time spent on the assignment

 i spent approximately 15 hours spent over 3 days.

 ## Things i will do in next 12 hours are:

 add a waiting list.
 add sponsor's section.
 add  e-mail.js to send notifications to all.
 add forgot password feature.

 # Least happy with 

 could have done more comprehensive integrtion and end to end tests for concurrent registerations , capacity , reservation , csv and role based restrictions.Given more time, I would improve automated test coverage, add more concurrency-focused tests, and introduce browser-based end-to-end testing. This would make the application more reliable and easier to maintain as it grows.