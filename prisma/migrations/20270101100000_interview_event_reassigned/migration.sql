-- Interview history can record a reassignment (HR interview handed to another HR at the same time).
-- Widens the allowed values only: every existing row still satisfies the new constraint.
ALTER TABLE "InterviewEvent" DROP CONSTRAINT interview_event_action_chk;
ALTER TABLE "InterviewEvent" ADD CONSTRAINT interview_event_action_chk CHECK ("action" IN ('Scheduled','Rescheduled','Reassigned','Cancelled','Completed','Feedback submitted','Meeting updated'));
