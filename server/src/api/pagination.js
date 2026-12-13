export function parsePagination(query) {
  const fields = [];
  const values = {};
  const definitions = [
    { name: 'page', fallback: 1, minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
    { name: 'limit', fallback: 20, minimum: 1, maximum: 100 },
  ];

  for (const { name, fallback, minimum, maximum } of definitions) {
    const raw = query[name];
    if (raw === undefined) {
      values[name] = fallback;
      continue;
    }

    if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
      fields.push({ field: name, message: `${name} must be an integer` });
      continue;
    }

    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
      fields.push({
        field: name,
        message: `${name} must be between ${minimum} and ${maximum}`,
      });
      continue;
    }
    values[name] = parsed;
  }

  return fields.length > 0 ? { fields } : { page: values.page, limit: values.limit };
}
