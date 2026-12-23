/** Shared by the DLD projects import (server) and the upload form, which keeps only these columns before sending. */

/** Column names in the DLD file (and close variants), as csvRecords turns them into keys. */
export const DLD_COLUMNS = {
  number: ["project_number", "project_no", "project_id"],
  name: ["project_name_en", "project_name", "english_name", "project_en"],
  nameAr: ["project_name_ar", "arabic_name", "project_ar"],
  developer: ["developer_name_en", "developer_name", "developer_en", "developer"],
  developerAr: ["developer_name_ar", "developer_ar"],
  status: ["project_status", "status"],
  percent: ["percent_completed", "percent_complete", "completion_percentage", "percentage_completed", "progress"],
  start: ["project_start_date", "start_date"],
  end: ["project_end_date", "end_date", "completion_date"],
  escrow: ["escrow_account_number", "escrow_account"],
  area: ["area_name_en", "area_name", "area_en", "area"],
  areaId: ["area_id", "area_code"],
} as const;
export const DLD_COLUMN_NAMES = Object.values(DLD_COLUMNS).flat();
