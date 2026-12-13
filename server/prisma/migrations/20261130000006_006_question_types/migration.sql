-- Migration 006: free_text and multi_select question types (F-07)

ALTER TABLE "questions" DROP CONSTRAINT "questions_type_check";
ALTER TABLE "questions" ADD CONSTRAINT "questions_type_check" CHECK ("type" IN ('single_choice', 'rating', 'free_text', 'multi_select'));

ALTER TABLE "questions" ADD COLUMN "min_selections" INTEGER;
ALTER TABLE "questions" ADD COLUMN "max_selections" INTEGER;

ALTER TABLE "answers" ADD COLUMN "text_value" TEXT;

ALTER TABLE "answers" DROP CONSTRAINT "answers_value_check";
ALTER TABLE "answers" ADD CONSTRAINT "answers_value_check" CHECK ((("option_id" IS NOT NULL)::int + ("rating_value" IS NOT NULL)::int + ("text_value" IS NOT NULL)::int) = 1);

CREATE TABLE "answer_options" (
    "answer_id" INTEGER NOT NULL,
    "option_id" INTEGER NOT NULL,
    "response_id" INTEGER NOT NULL,

    CONSTRAINT "answer_options_pkey" PRIMARY KEY ("answer_id", "option_id")
);

ALTER TABLE "answer_options" ADD CONSTRAINT "answer_options_answer_id_fkey" FOREIGN KEY ("answer_id") REFERENCES "answers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "answer_options" ADD CONSTRAINT "answer_options_option_id_fkey" FOREIGN KEY ("option_id") REFERENCES "question_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "answer_options" ADD CONSTRAINT "answer_options_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "responses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "answer_options_response_id_idx" ON "answer_options"("response_id");
CREATE INDEX "answer_options_option_id_idx" ON "answer_options"("option_id");
