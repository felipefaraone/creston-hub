/** "0412 345 678" or "+61 412 345 678" to +61412345678; null when it is not an Australian mobile. */
export function auMobile(input: string): string | null {
  const digits = input.replace(/[\s()-]/g, '');
  const m = digits.match(/^(?:\+?61|0)(4\d{8})$/);
  return m ? `+61${m[1]}` : null;
}
