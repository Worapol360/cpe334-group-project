-- F-12: anonymous answers have no respondent or participation relation.

ALTER TABLE "surveys" DROP CONSTRAINT "surveys_mode_check";
ALTER TABLE "surveys"
    ADD CONSTRAINT "surveys_mode_check" CHECK ("mode" IN ('identified', 'anonymous'));

CREATE TABLE "participations" (
    "survey_id" INTEGER NOT NULL,
    "respondent_id" INTEGER NOT NULL,
    "participated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "participations_pkey" PRIMARY KEY ("survey_id", "respondent_id")
);

ALTER TABLE "participations"
    ADD CONSTRAINT "participations_survey_id_fkey"
    FOREIGN KEY ("survey_id") REFERENCES "surveys"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "participations"
    ADD CONSTRAINT "participations_respondent_id_fkey"
    FOREIGN KEY ("respondent_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "participations_respondent_id_idx" ON "participations"("respondent_id");

CREATE TABLE "anonymous_responses" (
    "id" UUID NOT NULL,
    "survey_id" INTEGER NOT NULL,
    "display_order_key" UUID NOT NULL,

    CONSTRAINT "anonymous_responses_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "anonymous_responses"
    ADD CONSTRAINT "anonymous_responses_survey_id_fkey"
    FOREIGN KEY ("survey_id") REFERENCES "surveys"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "anonymous_responses_survey_id_display_order_key_idx"
    ON "anonymous_responses"("survey_id", "display_order_key");

CREATE TABLE "anonymous_answers" (
    "id" UUID NOT NULL,
    "anonymous_response_id" UUID NOT NULL,
    "question_id" INTEGER NOT NULL,
    "option_id" INTEGER,
    "rating_value" INTEGER,
    "text_value" TEXT,

    CONSTRAINT "anonymous_answers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "anonymous_answers_response_question_key"
    ON "anonymous_answers"("anonymous_response_id", "question_id");
ALTER TABLE "anonymous_answers"
    ADD CONSTRAINT "anonymous_answers_response_id_fkey"
    FOREIGN KEY ("anonymous_response_id") REFERENCES "anonymous_responses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "anonymous_answers"
    ADD CONSTRAINT "anonymous_answers_question_id_fkey"
    FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "anonymous_answers"
    ADD CONSTRAINT "anonymous_answers_option_id_fkey"
    FOREIGN KEY ("option_id") REFERENCES "question_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "anonymous_answers"
    ADD CONSTRAINT "anonymous_answers_value_check"
    CHECK ((("option_id" IS NOT NULL)::int + ("rating_value" IS NOT NULL)::int + ("text_value" IS NOT NULL)::int) = 1);
ALTER TABLE "anonymous_answers"
    ADD CONSTRAINT "anonymous_answers_rating_check"
    CHECK ("rating_value" IS NULL OR ("rating_value" >= 1 AND "rating_value" <= 5));

CREATE TABLE "anonymous_answer_options" (
    "anonymous_answer_id" UUID NOT NULL,
    "option_id" INTEGER NOT NULL,

    CONSTRAINT "anonymous_answer_options_pkey" PRIMARY KEY ("anonymous_answer_id", "option_id")
);

ALTER TABLE "anonymous_answer_options"
    ADD CONSTRAINT "anonymous_answer_options_answer_id_fkey"
    FOREIGN KEY ("anonymous_answer_id") REFERENCES "anonymous_answers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "anonymous_answer_options"
    ADD CONSTRAINT "anonymous_answer_options_option_id_fkey"
    FOREIGN KEY ("option_id") REFERENCES "question_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "anonymous_answer_options_option_id_idx"
    ON "anonymous_answer_options"("option_id");
