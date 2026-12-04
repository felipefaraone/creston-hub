import { describe, expect, it } from 'vitest';
import { auMobile } from './phone.ts';

describe('Australian mobile', () => {
  it('stores the ways people write it as +614XXXXXXXX, the form the database checks', () => {
    expect(auMobile('0412 345 678')).toBe('+61412345678');
    expect(auMobile('+61 412 345 678')).toBe('+61412345678');
    expect(auMobile('(04) 1234-5678')).toBe('+61412345678');
  });
  it('refuses a landline or a short number', () => {
    expect(auMobile('02 9999 9999')).toBeNull();
    expect(auMobile('0412 345')).toBeNull();
  });
});
