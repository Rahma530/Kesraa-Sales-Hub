-- Add the "platform" column to Meeting, recording which video-call
-- platform (Google Meet or Microsoft Teams) the meetingLink belongs to.
-- Existing rows all predate this feature and were always Google Meet, so
-- they default (and backfill) to 'GOOGLE_MEET'.
ALTER TABLE "Meeting" ADD COLUMN "platform" TEXT NOT NULL DEFAULT 'GOOGLE_MEET';
