-- Daily discharges + readmissions (last 30 days) — surfaces the discharge wave.
-- @param catalog STRING = serverless_sandbox_acs_denied_catalog
-- @param schema STRING = cedar
SELECT
  discharge_date,
  CAST(COUNT(*) AS BIGINT) AS discharges,
  CAST(SUM(CASE WHEN is_readmission THEN 1 ELSE 0 END) AS BIGINT) AS readmissions
FROM IDENTIFIER(:catalog || '.' || :schema || '.silver_encounters')
WHERE discharge_date >= date_sub(current_date(), 30)
GROUP BY discharge_date
ORDER BY discharge_date
