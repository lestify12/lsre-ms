-- Call summaries written before formatting marks were taken out: drop the ** the AI added, on the call and the lead's timeline.
BEGIN;
UPDATE activities a SET body = replace(a.body, '**', '')
  FROM call_recordings c
  WHERE c.activity_id = a.id AND a.body LIKE '%**%';
UPDATE call_recordings SET summary = replace(summary, '**', '') WHERE summary LIKE '%**%';
COMMIT;
