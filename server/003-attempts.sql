-- A lost acknowledgement leaves a fully charged reservation with unknown outcome.
-- Never infer a free attempt from absent provider usage.
ALTER TABLE studio.reservations
  ADD COLUMN outcome text CHECK (outcome IN ('returned','failed','cancelled')),
  ADD COLUMN input_tokens integer CHECK (input_tokens >= 0),
  ADD COLUMN output_tokens integer CHECK (output_tokens >= 0),
  ADD COLUMN finished_at timestamptz;
