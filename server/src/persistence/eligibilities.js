import { validateEligibilityInput } from '../domain/survey.js';

export async function listRespondents(prisma) {
  return prisma.user.findMany({
    where: { role: 'respondent' },
    select: { id: true, displayName: true, email: true },
    orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
  });
}

export async function findSurveyEligibility(prisma, surveyId) {
  const survey = await prisma.survey.findUnique({
    where: { id: surveyId },
    select: {
      eligibilityMode: true,
      eligibilities: {
        select: { respondentId: true },
        orderBy: { respondentId: 'asc' },
      },
    },
  });

  if (!survey) return null;
  return {
    mode: survey.eligibilityMode,
    respondentIds: survey.eligibilities.map((entry) => entry.respondentId),
  };
}

export async function updateSurveyEligibility(prisma, { surveyId, ownerId, body }) {
  return prisma.$transaction(async (tx) => {
    const survey = await tx.survey.findFirst({
      where: { id: surveyId, ownerId },
      select: { id: true, status: true },
    });

    if (!survey) return { outcome: 'not_found' };
    if (survey.status !== 'draft') return { outcome: 'conflict' };

    const validation = validateEligibilityInput(body);
    if (!validation.valid) {
      return { outcome: 'invalid', fields: validation.fields };
    }

    const users = validation.respondentIds.length === 0
      ? []
      : await tx.user.findMany({
          where: { id: { in: validation.respondentIds } },
          select: { id: true, role: true },
        });
    const usersById = new Map(users.map((user) => [user.id, user]));
    const fields = [];

    validation.respondentIds.forEach((id, index) => {
      const user = usersById.get(id);
      if (!user) {
        fields.push({
          field: `respondentIds[${index}]`,
          message: 'Respondent account was not found',
        });
      } else if (user.role !== 'respondent') {
        fields.push({
          field: `respondentIds[${index}]`,
          message: 'User must have the respondent role',
        });
      }
    });

    if (fields.length > 0) return { outcome: 'invalid', fields };

    const updated = await tx.survey.updateMany({
      where: { id: surveyId, ownerId, status: 'draft' },
      data: { eligibilityMode: validation.mode },
    });
    if (updated.count !== 1) {
      const stillOwned = await tx.survey.findFirst({
        where: { id: surveyId, ownerId },
        select: { id: true },
      });
      return { outcome: stillOwned ? 'conflict' : 'not_found' };
    }

    await tx.surveyEligibility.deleteMany({ where: { surveyId } });
    if (validation.mode === 'selected') {
      await tx.surveyEligibility.createMany({
        data: validation.respondentIds.map((respondentId) => ({
          surveyId,
          respondentId,
        })),
      });
    }

    return {
      outcome: 'updated',
      eligibility: {
        mode: validation.mode,
        respondentIds: [...validation.respondentIds].sort((a, b) => a - b),
      },
    };
  });
}
