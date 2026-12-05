import type { ComponentType } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Me } from '../auth/me.ts';
import { Meals } from './resident/Meals.tsx';
import { Today } from './resident/Today.tsx';
import { HousekeepingMeals } from './staff/HousekeepingMeals.tsx';
import { CookToday, CookWeek } from './staff/Cook.tsx';
import { HouseCare, Schedule } from './staff/Schedule.tsx';
import { Requests } from './staff/Requests.tsx';
import { Help } from './resident/Help.tsx';
import { House } from './house/House.tsx';
import { Diary } from './house/Diary.tsx';
import { CommitteeBoard, CommitteeCalendar, CommitteeEvents } from './staff/office/Screens.tsx';
import { OfficeHouse } from './staff/office/OfficeHouse.tsx';
import { KeeperResidents, KitchenCalendar } from './staff/Kitchen.tsx';
import { Overview } from './staff/Overview.tsx';

/* Which screens exist, keyed "kind:tab". A tab appears only once its screen is listed here (G3). */

export type ScreenProps = { client: SupabaseClient; me: Me };

export const SCREENS: Record<string, ComponentType<ScreenProps>> = {
  'resident:today': Today,
  'resident:meals': Meals,
  'housekeeping:meals': HousekeepingMeals,
  'cook:today': CookToday,
  'cook:week': CookWeek,
  'resident:help': Help,
  'resident:house': House,
  'resident:diary': Diary,
  'admin:requests': Requests,
  'admin:schedule': Schedule,
  'admin:house': OfficeHouse,
  'admin:overview': Overview,
  'housekeeping:calendar': KitchenCalendar,
  'housekeeping:residents': KeeperResidents,
  'cook:calendar': KitchenCalendar,
  'committee:events': CommitteeEvents,
  'committee:board': CommitteeBoard,
  'committee:google-calendar': CommitteeCalendar,
  'housekeeping:requests': Requests,
  'housekeeping:house-care': HouseCare,
};
