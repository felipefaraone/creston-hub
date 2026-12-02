import { describe, expect, it } from 'vitest';
import { cleanCode, friendlyError, isCompleteCode, looksLikeEmail, normaliseEmail } from './signIn.ts';

describe('sign in rules', () => {
  it('ignores capitals and spaces around an email', () => {
    expect(normaliseEmail('  Ana.Silva@Example.TEST ')).toBe('ana.silva@example.test');
  });

  it('accepts a normal email and refuses obvious mistakes', () => {
    expect(looksLikeEmail('ana@example.test')).toBe(true);
    expect(looksLikeEmail('ana@example')).toBe(false);
    expect(looksLikeEmail('ana example.test')).toBe(false);
    expect(looksLikeEmail('')).toBe(false);
  });

  it('keeps only the 6 digits of a pasted code', () => {
    expect(cleanCode(' 123 456 ')).toBe('123456');
    expect(cleanCode('12-34-56-78')).toBe('123456');
    expect(isCompleteCode('123 456')).toBe(true);
    expect(isCompleteCode('12345')).toBe(false);
  });

  it('tells someone not invited to ask the office', () => {
    expect(
      friendlyError('This email has not been invited to Creston Hub. Please ask the office.', 'email'),
    ).toBe('This email has not been invited to Creston Hub. Please ask the office.');
  });

  it('explains a wrong or expired code in plain words', () => {
    expect(friendlyError('Token has expired or is invalid', 'code')).toMatch(/wrong or has expired/);
  });

  it('asks her to wait when there have been too many tries', () => {
    expect(friendlyError('email rate limit exceeded', 'email')).toMatch(/Too many tries/);
  });
});
