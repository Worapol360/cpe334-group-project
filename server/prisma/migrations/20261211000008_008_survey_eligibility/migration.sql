ALTER TABLE "surveys"
ADD COLUMN "eligibility_mode" VARCHAR(16) NOT NULL DEFAULT 'all';

ALTER TABLE "surveys"
ADD CONSTRAINT "surveys_eligibility_mode_check"
CHECK ("eligibility_mode" IN ('all', 'selected'));

CREATE TABLE "survey_eligibilities" (
  "survey_id" INTEGER NOT NULL,
  "respondent_id" INTEGER NOT NULL,
  CONSTRAINT "survey_eligibilities_pkey" PRIMARY KEY ("survey_id", "respondent_id"),
  CONSTRAINT "survey_eligibilities_survey_id_fkey"
    FOREIGN KEY ("survey_id") REFERENCES "surveys"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "survey_eligibilities_respondent_id_fkey"
    FOREIGN KEY ("respondent_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "survey_eligibilities_respondent_id_idx"
ON "survey_eligibilities"("respondent_id");

CREATE INDEX "responses_respondent_id_idx"
ON "responses"("respondent_id");
