-- Open care gaps by primary condition across the at-risk cohort.
-- @param catalog STRING = serverless_sandbox_acs_denied_catalog
-- @param schema STRING = cedar
SELECT
  primary_condition,
  CAST(SUM(open_gap_count) AS BIGINT) AS open_gaps,
  CAST(COUNT(*) AS BIGINT) AS patients
FROM IDENTIFIER(:catalog || '.' || :schema || '.gold_open_atrisk')
GROUP BY primary_condition
ORDER BY open_gaps DESC
