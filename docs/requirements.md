## The scenario

Picture an organization running multi-day conferences and workshops — a handful of sessions each
with a fixed room capacity, spread across one or more events a year. Right now sign-ups happen over
email, a shared spreadsheet gets updated by whoever answers the message first, and how many seats
are actually left in a popular session is whatever the last person to edit the sheet believes.

The result is predictable. Two people register around the same time for a session with one seat
left, the spreadsheet gets updated twice, and the room ends up with more attendees than chairs. A
seat gets reserved by someone who never follows through, and because nobody frees it, that seat stays
lost to everyone else who wanted it. On the day itself, front-of-house has no reliable way to tell who
has actually walked in versus who merely signed up weeks ago and forgot.

They want one system: organizers set up events and their sessions with a real seat capacity,
check-in staff manage the door on the day, and a reservation nobody confirms in time frees itself
back up automatically instead of sitting on the books forever. Anyone should be able to trust that a
session marked full really is full. That is the system you are building.

## What it must do

Everything below is required. Several of the ten spell out exact rules — what happens on an illegal
move, what a bulk action must report back, when a dismissed alert is allowed to reappear — and those
specifics are the actual ask, not just the bold headline in front of them.

1. **Accounts and roles.** People sign in with an email and password, and there are at least two
roles — an organizer role and a check-in staff role. Organizers create and archive events, create
sessions within an event and set each session's capacity, and can create, confirm, cancel and check
in registrations for any session. Check-in staff can do the same only for sessions they are assigned
to, and cannot create events, create sessions, or change a session's capacity. The difference must be
enforced on the server, not just hidden in the interface.

2. **Events.** Organizers create events with a name, a description, a start date, an end date, and a
venue, and can edit them later. Events can be archived and restored. Archiving hides an event from
the default views without destroying its sessions or registrations.

3. **Sessions inside events.** Every session belongs to exactly one event and carries a title, a
start time, a duration, a location within the venue, and a seat capacity. Sessions can be created,
edited, and deleted by organizers. Opening an event shows its sessions.

4. **A registration lifecycle with rules.** Each registration records an attendee's name and email
address for one session, and moves through *Reserved → Confirmed → Checked In*. Reserving a seat
requires room left in the session's capacity, counted as its Reserved, Confirmed and Checked In
registrations together; once that count reaches capacity, the server refuses any further reservation
rather than overselling the session. A reservation left Reserved for longer than a set holding window
is automatically marked *Expired*, freeing the seat it held. A registration can be marked *Cancelled*
from Reserved or Confirmed, which also frees the seat, but not once it is Checked In. Any other move
must be rejected by the server with a message explaining why.

5. **Assignment.** Any number of check-in staff can be assigned to a session, and a staff member can
be assigned to any number of sessions across any event. Only an organizer can add or remove a staff
assignment. Every check-in staff member can see one list of every session they are assigned to.

6. **Finding registrations.** One list shows registrations across every session the viewer can see,
with a text search over attendee name and email, filters for event, session and status, sorting by
reserved time, status or session, and pagination showing the total number of matches. All of this
must happen on the server — do not load every registration into the browser and filter there.

7. **Acting on many attendees at once.** Organizers can bulk-import an attendee list from a CSV file
into a session's registrations. The result is a per-row report: a row is created as a new
reservation, counted as a duplicate if that email is already registered for the session, or rejected
as invalid with a reason, and valid rows are still created even when others in the same file are
rejected. Separately, export a session's check-in sheet — every registered attendee and their status
— as a CSV file.

8. **A dashboard.** A landing view shows headline numbers — sessions today, attendees checked in
today, registrations expired this week, and sessions currently at capacity. It also breaks
registrations down by status and by session, and charts check-ins per day over the last fourteen
days.

9. **History you cannot rewrite.** Every registration has a timeline showing when it was created,
every status change with the old and new status and who made it, and any notes staff leave about it.
Nothing in this timeline can be edited or deleted after the fact, including by organizers.

10. **At-capacity alerts.** A session that reaches its full seat capacity appears in an alerts area,
with a count badge visible in the navigation. An organizer can dismiss the alert for that session. If
a later cancellation or expiry frees a seat and the session then fills back up to capacity, the alert
returns.