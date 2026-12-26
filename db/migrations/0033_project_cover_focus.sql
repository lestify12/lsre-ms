-- Which part of a project's cover photo stays in view when it is cropped: horizontal and vertical position,
-- 0-100 (CSS object-position percentages). NULL means the default, centred horizontally and at the bottom.
BEGIN;

ALTER TABLE projects
  ADD COLUMN cover_focus_x smallint CHECK (cover_focus_x BETWEEN 0 AND 100),
  ADD COLUMN cover_focus_y smallint CHECK (cover_focus_y BETWEEN 0 AND 100);

COMMIT;
