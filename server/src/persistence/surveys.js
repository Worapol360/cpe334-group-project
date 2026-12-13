/**
 * Surveys persistence layer (F-02, F-06, F-07)
 *
 * Implements atomic transactional creation of surveys with questions and options,
 * draft-only edits and duplicates, and scoped owner queries.
 */

const FULL_SURVEY_INCLUDE = {
  questions: {
    orderBy: { position: 'asc' },
    include: {
      options: {
        orderBy: { position: 'asc' },
      },
    },
  },
  eligibilities: {
    select: { respondentId: true },
    orderBy: { respondentId: 'asc' },
  },
};

const CHOICE_TYPES = ['single_choice', 'multi_select'];

async function createQuestions(tx, surveyId, questions) {
  for (const q of questions) {
    const createdQ = await tx.question.create({
      data: {
        surveyId,
        position: q.position,
        text: q.text,
        type: q.type,
        minSelections: q.minSelections ?? null,
        maxSelections: q.maxSelections ?? null,
      },
    });

    if (CHOICE_TYPES.includes(q.type) && Array.isArray(q.options) && q.options.length > 0) {
      for (const opt of q.options) {
        await tx.questionOption.create({
          data: {
            questionId: createdQ.id,
            position: opt.position,
            label: opt.label,
          },
        });
      }
    }
  }
}

export async function createSurveyWithQuestions(
  prisma,
  { ownerId, title, description, questions, mode = 'identified' },
) {
  return prisma.$transaction(async (tx) => {
    // 1. Create survey record (server controls status and ownerId)
    const survey = await tx.survey.create({
      data: {
        ownerId,
        title,
        description: description || null,
        status: 'draft',
        mode,
      },
    });

    // 2. Create questions and options
    await createQuestions(tx, survey.id, questions);

    // 3. Return full survey with questions and options ordered by position
    return tx.survey.findUnique({
      where: { id: survey.id },
      include: FULL_SURVEY_INCLUDE,
    });
  });
}

export async function updateSurveyMode(prisma, { surveyId, ownerId, mode }) {
  return prisma.$transaction(async (tx) => {
    const survey = await tx.survey.findUnique({
      where: { id: surveyId },
      select: { id: true, ownerId: true, status: true },
    });
    if (!survey || survey.ownerId !== ownerId) return { outcome: 'not_found' };
    if (survey.status !== 'draft') return { outcome: 'conflict' };

    const updated = await tx.survey.updateMany({
      where: { id: surveyId, ownerId, status: 'draft' },
      data: { mode },
    });
    if (updated.count !== 1) {
      const current = await tx.survey.findUnique({
        where: { id: surveyId },
        select: { id: true, ownerId: true, status: true },
      });
      if (!current || current.ownerId !== ownerId) return { outcome: 'not_found' };
      return { outcome: 'conflict' };
    }

    const result = await tx.survey.findUnique({
      where: { id: surveyId },
      select: { id: true, status: true, mode: true },
    });
    return { outcome: 'updated', survey: result };
  });
}

/**
 * F-06: replace the whole definition of a draft survey in one transaction.
 * The status guard is part of the transaction, so a concurrent publish makes
 * this edit a no-op (count 0 -> null) instead of a partial write.
 */
export async function replaceSurveyDefinition(
  prisma,
  { surveyId, ownerId, title, description, questions },
) {
  return prisma.$transaction(async (tx) => {
    const guard = await tx.survey.updateMany({
      where: { id: surveyId, ownerId, status: 'draft' },
      data: { title, description: description ?? null },
    });

    if (guard.count !== 1) {
      return null;
    }

    await tx.question.deleteMany({ where: { surveyId } });
    await createQuestions(tx, surveyId, questions);

    return tx.survey.findUnique({
      where: { id: surveyId },
      include: FULL_SURVEY_INCLUDE,
    });
  });
}

/**
 * F-06: copy a draft survey (new ids, no responses, no publishedAt).
 * The status guard and the copy run in the same transaction.
 */
export async function duplicateSurveyAsDraft(prisma, { surveyId, ownerId }) {
  return prisma.$transaction(async (tx) => {
    const source = await tx.survey.findUnique({
      where: { id: surveyId },
      include: FULL_SURVEY_INCLUDE,
    });

    if (!source || source.ownerId !== ownerId) {
      return { outcome: 'not_found' };
    }
    if (source.status !== 'draft') {
      return { outcome: 'conflict' };
    }

    const copy = await tx.survey.create({
      data: {
        ownerId,
        title: `${source.title} (copy)`.slice(0, 200),
        description: source.description,
        status: 'draft',
        mode: source.mode,
        publishedAt: null,
      },
    });

    await createQuestions(
      tx,
      copy.id,
      source.questions.map((q) => ({
        position: q.position,
        text: q.text,
        type: q.type,
        minSelections: q.minSelections,
        maxSelections: q.maxSelections,
        options: q.options.map((o) => ({ position: o.position, label: o.label })),
      })),
    );

    const created = await tx.survey.findUnique({
      where: { id: copy.id },
      include: FULL_SURVEY_INCLUDE,
    });

    return { outcome: 'created', survey: created };
  });
}

/**
 * F-06: delete a draft survey. The status guard makes this conditional, so a
 * concurrent publish turns the delete into a 409 instead of removing data.
 */
export async function deleteSurveyIfDraft(prisma, { surveyId, ownerId }) {
  const deleted = await prisma.survey.deleteMany({
    where: { id: surveyId, ownerId, status: 'draft' },
  });
  return deleted.count === 1;
}


export async function listSurveysByOwner(prisma, ownerId) {
  return prisma.survey.findMany({
    where: { ownerId },
    select: {
      id: true,
      title: true,
      status: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * F-06: cheap ownership probe. Runs before a write so an unknown or foreign
 * id resolves to a plain 404/403 without loading the definition, and doubles
 * as the witness that a survey existed before a concurrent delete landed.
 */
export async function findSurveyScope(prisma, id) {
  return prisma.survey.findUnique({
    where: { id },
    select: { id: true, ownerId: true },
  });
}

export async function findSurveyById(prisma, id) {
  return prisma.survey.findUnique({
    where: { id },
    include: {
      questions: {
        orderBy: { position: 'asc' },
        include: {
          options: {
            orderBy: { position: 'asc' },
          },
        },
      },
      eligibilities: {
        select: { respondentId: true },
        orderBy: { respondentId: 'asc' },
      },
    },
  });
}

export async function listPublishedSurveys(prisma, respondentId = null) {
  const surveys = await prisma.survey.findMany({
    where: {
      status: 'published',
      ...(respondentId !== null
        ? {
            OR: [
              { eligibilityMode: 'all' },
              {
                eligibilityMode: 'selected',
                eligibilities: { some: { respondentId } },
              },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      title: true,
      description: true,
      responses: respondentId
        ? {
            where: { respondentId },
            select: { id: true },
          }
        : false,
      participations: respondentId
        ? {
            where: { respondentId },
            select: { surveyId: true },
          }
        : false,
    },
    orderBy: { createdAt: 'desc' },
  });

  return surveys.map((s) => ({
    id: s.id,
    title: s.title,
    description: s.description,
    myResponseId: s.responses && s.responses.length > 0
      ? s.responses[0].id
      : s.participations && s.participations.length > 0
        ? true
        : null,
  }));
}

export async function findPublishedSurveyById(prisma, id, respondentId) {
  return prisma.survey.findFirst({
    where: {
      id,
      status: 'published',
      OR: [
        { eligibilityMode: 'all' },
        {
          eligibilityMode: 'selected',
          eligibilities: { some: { respondentId } },
        },
      ],
    },
    select: {
      id: true,
      title: true,
      description: true,
      mode: true,
      questions: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          position: true,
          text: true,
          type: true,
          minSelections: true,
          maxSelections: true,
          options: {
            orderBy: { position: 'asc' },
            select: { id: true, label: true },
          },
        },
      },
    },
  });
}

export async function publishSurveyIfDraft(prisma, id, publishedAt) {
  const result = await prisma.survey.updateMany({
    where: { id, status: 'draft' },
    data: { status: 'published', publishedAt },
  });
  return result.count === 1;
}

export async function closeSurveyIfPublished(prisma, { surveyId, ownerId }) {
  const updated = await prisma.survey.updateMany({
    where: { id: surveyId, ownerId, status: 'published' },
    data: { status: 'closed', closedAt: new Date() },
  });
  return updated.count === 1;
}
