const EMAIL_MAX = 254;
const PASSWORD_MAX = 128;

function validateText(value, name, label, maxLength) {
  if (value === undefined || value === null || value === '') {
    return `${label} is required`;
  }
  if (typeof value !== 'string') {
    return `${label} must be a string`;
  }
  if (name === 'email' && value.trim() === '') {
    return `${label} is required`;
  }
  if (value.length > maxLength) {
    return `${label} must be at most ${maxLength} characters`;
  }
  return null;
}

export function validateLoginInput(body) {
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const fields = [];

  const emailError = validateText(source.email, 'email', 'Email', EMAIL_MAX);
  if (emailError) fields.push({ field: 'email', message: emailError });

  const passwordError = validateText(source.password, 'password', 'Password', PASSWORD_MAX);
  if (passwordError) fields.push({ field: 'password', message: passwordError });

  return {
    valid: fields.length === 0,
    fields,
    email: typeof source.email === 'string' ? source.email : undefined,
    password: typeof source.password === 'string' ? source.password : undefined,
  };
}

export function validateSessionConfig({ sessionIdleMinutes, sessionAbsoluteMinutes }) {
  if (typeof sessionIdleMinutes !== 'number' || Number.isNaN(sessionIdleMinutes) || sessionIdleMinutes <= 0) {
    throw new Error(`SESSION_IDLE_MINUTES must be a positive integer, got "${sessionIdleMinutes}"`);
  }
  if (typeof sessionAbsoluteMinutes !== 'number' || Number.isNaN(sessionAbsoluteMinutes) || sessionAbsoluteMinutes <= 0) {
    throw new Error(`SESSION_ABSOLUTE_MINUTES must be a positive integer, got "${sessionAbsoluteMinutes}"`);
  }
  if (sessionIdleMinutes > sessionAbsoluteMinutes) {
    throw new Error(
      `SESSION_IDLE_MINUTES (${sessionIdleMinutes}) cannot be greater than SESSION_ABSOLUTE_MINUTES (${sessionAbsoluteMinutes})`,
    );
  }
}

export function isSessionExpired(
  session,
  { now = new Date(), idleMinutes = 30, absoluteMinutes = 480 } = {},
) {
  if (!session) return true;
  if (session.revokedAt !== null && session.revokedAt !== undefined) return true;

  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const createdMs =
    session.createdAt instanceof Date ? session.createdAt.getTime() : new Date(session.createdAt).getTime();
  const lastActivityMs =
    session.lastActivityAt instanceof Date
      ? session.lastActivityAt.getTime()
      : session.lastActivityAt
        ? new Date(session.lastActivityAt).getTime()
        : createdMs;

  // Idle timeout check: expired when now - last_activity_at >= idleMinutes * 60_000
  if (nowMs - lastActivityMs >= idleMinutes * 60_000) {
    return true;
  }

  // Absolute timeout check: expired when now - created_at >= absoluteMinutes * 60_000
  if (nowMs - createdMs >= absoluteMinutes * 60_000) {
    return true;
  }

  return false;
}
