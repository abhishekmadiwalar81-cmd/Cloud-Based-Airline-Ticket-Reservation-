export type UserRole = 'traveler' | 'staff' | 'admin';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone?: string | null;
  role: UserRole;
  isActive: boolean;
  createdAt?: string;
}

export interface Airport {
  id: number;
  code: string;
  name: string;
  city: string;
  country: string;
  timezone: string;
  terminalCount: number;
}

export interface Aircraft {
  id: number;
  code: string;
  model: string;
  manufacturer: string;
  totalSeats: number;
  businessRows: number;
  economyRows: number;
  seatMapConfig: {
    businessCols: string[];
    economyCols: string[];
    exitRows: number[];
    extraLegroomRows: number[];
    restrictedSeats: string[];
    extraLegroomPriceCents: number;
    windowAislePriceCents: number;
    businessSeatPriceCents: number;
  };
}

export interface RouteItem {
  id: number;
  originAirportId: number;
  destinationAirportId: number;
  distanceKm: number;
  defaultDurationMin: number;
  isActive: boolean;
  origin: Airport | null;
  destination: Airport | null;
}

export interface Fare {
  id: number;
  flightId: number;
  tier: 'basic' | 'standard' | 'flex' | 'business';
  name: string;
  priceCents: number;
  carryOnKg: number;
  checkedBagCount: number;
  checkedBagKg: number;
  changeFeeCents: number;
  refundPercent: number;
  seatSelectionIncluded: boolean;
  seatsAllocated: number;
  description: string;
}

export interface FlightSummary {
  id: number;
  flightNumber: string;
  routeId: number;
  departureTime: string;
  arrivalTime: string;
  durationMinutes: number;
  status: 'scheduled' | 'boarding' | 'delayed' | 'cancelled' | 'completed';
  stops: number;
  stopoverAirport?: string | null;
  gate?: string | null;
  basePriceCents: number;
  lowestPriceCents: number;
  availableSeats: number;
  totalSeats: number;
  origin: Airport | null;
  destination: Airport | null;
  distanceKm: number;
  aircraft: { code: string; model: string; manufacturer: string } | null;
  fares: Fare[];
  alternateFlights?: Array<{
    id: number;
    flightNumber: string;
    departureTime: string;
    arrivalTime: string;
    status: string;
    basePriceCents: number;
  }>;
}

export interface SeatItem {
  id: number;
  seatNumber: string;
  rowNum: number;
  colLetter: string;
  cabin: 'business' | 'economy';
  seatType: 'standard' | 'window' | 'aisle' | 'middle' | 'extra_legroom' | 'exit_row';
  priceCents: number;
  status: 'available' | 'occupied' | 'restricted';
  effectiveStatus: 'available' | 'occupied' | 'restricted' | 'held_by_me' | 'held_by_other';
  restrictedReason?: string | null;
  holdExpiresAt?: string | null;
  holdToken?: string | null;
}

export interface SeatMapResponse {
  flightId: number;
  holdMinutes: number;
  layout: {
    model: string;
    businessRows: number;
    economyRows: number;
    businessCols: string[];
    economyCols: string[];
    exitRows: number[];
  } | null;
  seats: SeatItem[];
}

export interface PassengerItem {
  id?: number;
  seatId?: number | null;
  seatNumber?: string | null;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  passportLast4?: string | null;
  nationality: string;
  specialRequest?: string | null;
}

export interface PaymentRecord {
  id: number;
  bookingId: number;
  provider: string;
  providerPaymentId: string;
  idempotencyKey: string;
  amountCents: number;
  currency: string;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded';
  cardBrand?: string | null;
  cardLast4?: string | null;
  failureReason?: string | null;
  createdAt: string;
}

export interface CancellationRecord {
  id: number;
  bookingId: number;
  reason: string;
  changeType: 'cancellation' | 'flight_change';
  originalAmountCents: number;
  feeCents: number;
  refundAmountCents: number;
  newFlightId?: number | null;
  status: 'processed' | 'credit_issued' | 'refund_pending' | 'rejected';
  refundReference?: string | null;
  createdAt: string;
  bookingReference?: string;
  contactEmail?: string;
}

export interface BookingRecord {
  id: number;
  reference: string;
  userId: number;
  flightId: number;
  fareId: number;
  status: 'draft' | 'seat_held' | 'payment_pending' | 'confirmed' | 'cancelled' | 'refunded';
  baseAmountCents: number;
  seatAmountCents: number;
  taxAmountCents: number;
  totalAmountCents: number;
  currency: string;
  holdExpiresAt?: string | null;
  contactEmail: string;
  contactPhone?: string | null;
  createdAt: string;
  updatedAt: string;
  flight: FlightSummary | null;
  fare: Fare | null;
  passengers: PassengerItem[];
  payments: PaymentRecord[];
  cancellations: CancellationRecord[];
}

export interface SearchQuery {
  origin: string;
  destination: string;
  date: string;
  passengers: number;
}

export function formatMoney(cents: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m.toString().padStart(2, '0')}m`;
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  });
}

export function formatDateShort(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatDateLong(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}
