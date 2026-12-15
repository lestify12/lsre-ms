-- Marketing Center roles. New enum values must be committed before any table or row uses them,
-- so they get their own migration (0009 creates the marketing tables).
-- Director = management, Sales agent = agent, Administrator = admin (existing roles).
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'marketing_manager';
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'marketing_agent';
