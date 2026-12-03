 
 
 Schema
 
 # Tables 
 
Table 1:  event

  |   Column_name |   	Data_type |   	Is nullable |
   |-------------- |------------- |   ------------- |   
 |   Id	             |    Uuid	 |    |   
 |   Name	          |   text	 |    |   
 |   Description	   |      text	 |   
 |   Timezone	      |   text	 |    |   
 |   Start,end dates	 date	 |    |   
 |   Venue	         text	
 |   hived	 |     boolean	     |    yes |   
 |   vedat	timestamp	          |   
 |   ed at	 |   tamp	 |   
 |   ed at	 |   tamp	 |                  
  |   ------- |   ------ |   -------- |   


---------------------------------------------------------------




Table2: Registration

|Column_name	      |     Data_type |	 Is nullable   |
|---------------------|---------------|----------------|
|Id	Uuid	          |               |               |
|Session id	          | uuid	      |                 |
|Attendee name,email  |    text	      |                      |
|Status	              | User defined  |           |
|Reserved ,expires at |Time stamp	|                  |
|Confirm check cancel |Timestamp    |      yes |               |
|Expired at	          | Time stamp	|     yes|               |
|Created by id	      |     uuid	|              Yes|               |
|Created updated at	  | Time stamp	|                  |
|---------------------|-------------|------------------|


-----------------------------------------------------------------




  Table 3 : registration history
Column name	 |    type	 |  Is nullable |  
 |  -------- |  -------- |  ------------ |  
Id	           |  uuid	 |              |  
Reg id	      |   Uuid	 |               |  
Entry type	  |  User def	 |            |  
From ,tostatus |  er defined |  yes      |  
Note	       |    Text |   Yes        |  
Actor id	   |    Uuid	   |  yes  |  
Actor type |  User defined	 |           |  
Created at	  |  timestamp   |           |  
 |  --------- |  ------------- |  ------- |  


-------------------------------------------------------------------




Table 4 : session

Column name	      | ata type	      | s nullable   | 
   | -----------   | ---------------   | ------------   | 
Event id ,id	    | id	   |                           | 
title	             | xt	   |                        | 
Start time	       | me stamp	   |                       | 
duration	        |   Int	       |                        | 
location	         |  Text	    |                       | 
capacity	         | integer       |                    | 
Created , updated   | timestamp           |                    | 
Hold time minutes	     | int       | yes                      | 
   | ---------------------   | --------   |    --------------- |  




------------------------------------------------------------------


Table 5: SessionCapacityAlert

Col name	  |       Type	      |      Is nullable |
 |---------- |-------------------- | ----------------   | 
Id	             |   Uuid	   |                          | 
State	           | er defined	       |                  | 
Triggered,dismiss	Time	        |     yes              | 
Dismiss by id	     | id	       |      yes                | 
Updated at	        | time	   |                              | 
   | -------------   | ---------   | -----------------------   |  

-------------------------------------------------------------------



Table 6: SessionStaffAssignment

Col name	 |   Type	 |isullable |
 |--------- |----------- |---------- |
Id	            |uid	 | |
Sessionid	     |uid	 | |
User id	       |Uuid	 | |
Assigned byid  |uuid	 | |
Assigned at     | Time	 | |




Table 7: User
Col name	   |    Type	 |         Is nullable|
--------------|-------------|-------------------|
Id	           |    uuid	 | |
Email,name	    |   Text	 | |
passwordHash	 |  Text	 | |
Role	         |   User def	 | |
Isactive	      | boolean	 | |
Created updated at Time	 | |
 |---------------- |----- |--- |


----------------------------------------------------------------------------

Table8 : prisma migrations

Col name	     |     Type      |Is nullable|
|--------------|------------|---------------|
Id	           |       36	|             |
Checksum	      |    64	|            |
Finished at	      |    Time     |  	yes|
Migration name     |	Character|      |      
Logs	           |   Text	Yes|              |
Rolledback	      |    Time	yes|            |
Started at	      |    Time	|                |
Applied steps count	|   Int	|               |
|---------------|-----------|---------------|


-----------------------------------------------------------------------------------------------------------------




#One to many relationships


Parent table	   |           Child table	    |           Parent column |hild foreign key |
 |---------------- |--------------------------- |------------------------ |----------------- |
Event	               |    Session	                            Id	    |      eventide | 
Registration	        |   RegistrationHistory	          |     Id	      |    registrationId | 
Registration	        |   SessionWaitlistEntry	        |  Id	      |    promotedRegistrationId | 
Session	                 |  Registration	                 |  Id	      |    sessionId | 
Session	                 |  SessionCapacityAlert             |	Id	       |   sessionId | 
Session	                 |  SessionStaffAssignment	         |  Id	       |   sessionId | 
Session	                 |  SessionWaitlistEntry	         |  Id	       |   sessionId | 
User	                  | Registration	                 |  Id	        |  createdById | 
User	                 |  RegistrationHistory	            |   Id	        |  actorId | 
User	                |   SessionCapacityAlert             |	Id	        |  dismissedById | 
User	                |   SessionStaffAssignment	        |   Id	       |   userId | 
User	                |   SessionStaffAssignment	         |  Id	        |  assignedById | 
User	                |   SessionWaitlistEntry	         | id	        |  createdById | 
 | --------------------- | ------------------------------------ | ----------- | ----------- | 



--------------------------------------------------------------------------------------------------------------

#Many to many 

Junctioned table	   |       Referenced table count	  |         Connected tables|
 |--------------------- |--------------------------------- |------------------------ |
Registration         |          2	                  |            Session, User|
RegistrationHistory	         |       2	                   |       Registration, User|
SessionCapacityAlert	   |         2	                    |          Session, User|
SessionStaffAssignment      |      	 2	                 |            Session, User|
SessionWaitlistEntry	   |         3	                  |     Registration, Session, User|


-------------------------------------------------------------------------------------------------------------------------------


# Deliberatly normalized
  1.registeration histiory
  2.Session Capacity Alerts
  3.Dashboard Aggregations:
  4.taff Assignments:
--------------------------------------------------------------------------
  # what would reak id 100x data used
  1.database performance
  2.registeration concurrence
  3.dashboard reporting
  4.csv import
  5.scheduler and availabality of seats
  
                                      