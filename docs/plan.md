
# division of work

assignment was divided into 8 phases :

phase 1 - Project setup, technology selection, database configuration and initial authentication
phase 2 - User management, Organizer and Staff roles, and access control
Phase 3 - Event and session management
Phase 4 - Registration lifecycle, capacity management and reservation expiry
phase 5 - Staff assignment and advanced registration listing
phase 6 - CSV functionality
phase 7 - Dashboard, statistics and capacity alerts
phase 8 - Testing, deployment preparation and production deployment
final phase - Bug fixing, deployment verification and documentation 



# order of building

dependency approach is used hence the following : 
1.Foundation first: project configuration, database setup and authentication
2. User roles and permissions
3.Events and sessions
4.Registration management
5.Staff assignment and listing
5.CSV operations
6.esting and deployment


# estimate vs actual 
i expected a crud(create,read,write,update,delete) initially, but some features required more efforts than i thought of. 

1.project setup - expected simple config. but involve database,prisma and environment config.
2.registratio management - epected standard crud only , instead required state transitions,duplicacy prevention and concurrency handling
3.session capacity - expecyed simple seat counting  , required transactions and database row locking.
4.reservation expiry - expected as a basic scheduled task , it required reliable background processing and concurrency considerations.



# what i have cut
s the deadline approached, I focused on completing and stabilizing the mandatory assignment requirements rather than introducing additional features.

The following items were kept outside the implementation scope:

1. Online payment integration: Payment gateways were not necessary for the core registration and check-in workflow.
2. Email and SMS notifications: I prioritized in-application functionality instead of integrating additional notification services.
3. Advanced UI enhancements: I prioritized functional workflows, validation and reliability over additional animations and decorative interface improvements.