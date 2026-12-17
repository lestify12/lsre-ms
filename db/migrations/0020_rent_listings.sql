-- Listings for rent as well as for sale. For a rent listing, asking_price is the yearly rent in AED, and
-- rent_cheques is how many cheques the landlord accepts (1 to 12). Furnished applies to either.
-- Website enquiries about rentals come in as a new lead type, tenant.
BEGIN;

CREATE TYPE listing_purpose AS ENUM ('sale', 'rent');

ALTER TABLE listings
  ADD COLUMN purpose      listing_purpose NOT NULL DEFAULT 'sale',
  ADD COLUMN rent_cheques smallint CHECK (rent_cheques BETWEEN 1 AND 12),
  ADD COLUMN furnished    boolean;

ALTER TABLE listings
  ADD CONSTRAINT cheques_only_for_rent CHECK (purpose = 'rent' OR rent_cheques IS NULL);

CREATE INDEX listings_purpose_idx ON listings (purpose, status);

ALTER TYPE lead_type ADD VALUE IF NOT EXISTS 'tenant';

COMMIT;
