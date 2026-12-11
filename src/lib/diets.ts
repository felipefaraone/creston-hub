/* Dietary codes: a closed list, the label only, never a reason (doc 12 S2). Residents' codes are
   set by the office; a guest's is given by the resident who brings her (change record 007). */
export type Diet = 'gluten_free' | 'no_beef' | 'no_meat' | 'no_pork' | 'halal';
export const DIET_LABEL: Record<Diet, string> = {
  gluten_free: 'Gluten free',
  no_beef: 'No beef',
  no_meat: 'No meat',
  no_pork: 'No pork',
  halal: 'Halal',
};
export const DIETS = Object.keys(DIET_LABEL) as Diet[];
