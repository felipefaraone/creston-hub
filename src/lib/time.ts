/** A time like 18:00, as staff type it into a field. */
export const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s.trim());
