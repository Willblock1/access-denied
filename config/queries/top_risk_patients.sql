-- Highest-risk at-risk patients by readmission risk score.
-- @param catalog STRING = serverless_sandbox_acs_denied_catalog
-- @param schema STRING = cedar
SELECT
  patient_id,
  patient_display_name,
  primary_condition,
  risk_band,
  CAST(ROUND(readmission_risk_score, 3) AS DOUBLE) AS readmission_risk_score,
  CAST(days_since_discharge AS BIGINT) AS days_since_discharge,
  CAST(open_gap_count AS BIGINT) AS open_gap_count,
  CAST(ROUND(readmission_exposure_usd, 0) AS DOUBLE) AS readmission_exposure_usd
FROM IDENTIFIER(:catalog || '.' || :schema || '.gold_open_atrisk')
ORDER BY readmission_risk_score DESC
LIMIT 20
