import type { ComponentType } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Me } from '../auth/me.ts';
import { Meals } from './resident/Meals.tsx';
import { Today } from './resident/Today.tsx';
import { HousekeepingMeals } from './staff/HousekeepingMeals.tsx';
import { CookToday, CookWeek } from './staff/Cook.tsx';

/* Which screens exist, keyed "kind:tab". A tab appears only once its screen is listed here (G3). */

export type ScreenProps = { client: SupabaseClient; me: Me };

export const SCREENS: Record<string, ComponentType<ScreenProps>> = {
  'resident:today': Today,
  'resident:meals': Meals,
  'housekeeping:meals': HousekeepingMeals,
  'cook:today': CookToday,
  'cook:week': CookWeek,
};
