export type Audit = {
  created_at: string | null;
  created_by: string | null;
  updated_at: string | null;
  updated_by: string | null;
  deleted_at: string | null;
};

export type Trip = Audit & {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  home_currency: string;
  invite_code: string | null;
  owner_id: string | null;
};

export type TripMember = Audit & { id: string; trip_id: string; user_id: string; user_name: string | null; role: string | null };

export type Currency = Audit & {
  id: string;
  trip_id: string;
  code: string;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  /** Units of this currency per 1 unit of the trip's home currency. */
  avg_rate: number | null;
  sort: number | null;
};

export type Location = Audit & {
  id: string;
  trip_id: string;
  name: string;
  currency_id: string | null;
  time_zone: string;
  color: string | null;
  sort: number | null;
};

export type TripStop = Audit & {
  id: string;
  trip_id: string;
  location_id: string;
  /** Local wall time in the stop's location, 'YYYY-MM-DDTHH:mm'. */
  arrival_local: string;
  departure_local: string | null;
  source: string | null;
  calendar_event_id: string | null;
};

export type SpendingType = Audit & { id: string; trip_id: string; name: string; sort: number | null };

export type Spending = Audit & {
  id: string;
  trip_id: string;
  quantity: number;
  currency_id: string | null;
  /** UTC instant, ISO string. */
  spent_at: string;
  location_id: string | null;
  spending_type_id: string | null;
  category: string | null;
  notes: string | null;
  created_by_name: string | null;
  updated_by_name: string | null;
};

export const CATEGORIES = ['Transport', 'Accommodation', 'Food & drinks', 'Shopping', 'Activities', 'Other'] as const;

export type TripData = {
  trip: Trip;
  currencies: Currency[];
  locations: Location[];
  stops: TripStop[];
  types: SpendingType[];
};
