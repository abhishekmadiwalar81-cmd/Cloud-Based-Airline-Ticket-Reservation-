import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', ['traveler', 'staff', 'admin']);
export const flightStatusEnum = pgEnum('flight_status', [
  'scheduled',
  'boarding',
  'delayed',
  'cancelled',
  'completed',
]);
export const fareTierEnum = pgEnum('fare_tier', [
  'basic',
  'standard',
  'flex',
  'business',
]);
export const seatCabinEnum = pgEnum('seat_cabin', ['business', 'economy']);
export const seatTypeEnum = pgEnum('seat_type', [
  'standard',
  'window',
  'aisle',
  'middle',
  'extra_legroom',
  'exit_row',
]);
export const seatStatusEnum = pgEnum('seat_status', [
  'available',
  'occupied',
  'restricted',
]);
export const bookingStatusEnum = pgEnum('booking_status', [
  'draft',
  'seat_held',
  'payment_pending',
  'confirmed',
  'cancelled',
  'refunded',
]);
export const paymentStatusEnum = pgEnum('payment_status', [
  'pending',
  'succeeded',
  'failed',
  'refunded',
]);
export const cancellationTypeEnum = pgEnum('cancellation_type', [
  'cancellation',
  'flight_change',
]);
export const cancellationStatusEnum = pgEnum('cancellation_status', [
  'processed',
  'credit_issued',
  'refund_pending',
  'rejected',
]);

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull().default('Traveler'),
    phone: text('phone'),
    passwordHash: text('password_hash'),
    passwordResetTokenHash: text('password_reset_token_hash'),
    passwordResetExpiresAt: timestamp('password_reset_expires_at', { withTimezone: true }),
    role: userRoleEnum('role').notNull().default('traveler'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_users_role').on(t.role)],
);

export const airports = pgTable('airports', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  city: text('city').notNull(),
  country: text('country').notNull(),
  timezone: text('timezone').notNull(),
  terminalCount: integer('terminal_count').notNull().default(1),
});

export interface SeatMapConfig {
  businessCols: string[];
  economyCols: string[];
  exitRows: number[];
  extraLegroomRows: number[];
  restrictedSeats: string[];
  extraLegroomPriceCents: number;
  windowAislePriceCents: number;
  businessSeatPriceCents: number;
}

export const aircraft = pgTable('aircraft', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  model: text('model').notNull(),
  manufacturer: text('manufacturer').notNull(),
  totalSeats: integer('total_seats').notNull(),
  businessRows: integer('business_rows').notNull().default(3),
  economyRows: integer('economy_rows').notNull().default(12),
  seatMapConfig: jsonb('seat_map_config').$type<SeatMapConfig>().notNull(),
});

export const routes = pgTable(
  'routes',
  {
    id: serial('id').primaryKey(),
    originAirportId: integer('origin_airport_id')
      .notNull()
      .references(() => airports.id),
    destinationAirportId: integer('destination_airport_id')
      .notNull()
      .references(() => airports.id),
    distanceKm: integer('distance_km').notNull(),
    defaultDurationMin: integer('default_duration_min').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('idx_routes_origin_dest').on(t.originAirportId, t.destinationAirportId),
  ],
);

export const flights = pgTable(
  'flights',
  {
    id: serial('id').primaryKey(),
    flightNumber: text('flight_number').notNull(),
    routeId: integer('route_id')
      .notNull()
      .references(() => routes.id),
    aircraftId: integer('aircraft_id')
      .notNull()
      .references(() => aircraft.id),
    departureTime: timestamp('departure_time', { withTimezone: true }).notNull(),
    arrivalTime: timestamp('arrival_time', { withTimezone: true }).notNull(),
    status: flightStatusEnum('status').notNull().default('scheduled'),
    stops: integer('stops').notNull().default(0),
    stopoverAirport: text('stopover_airport'),
    basePriceCents: integer('base_price_cents').notNull(),
    gate: text('gate'),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_flights_route_dep').on(t.routeId, t.departureTime),
    index('idx_flights_status').on(t.status),
  ],
);

export const fares = pgTable(
  'fares',
  {
    id: serial('id').primaryKey(),
    flightId: integer('flight_id')
      .notNull()
      .references(() => flights.id, { onDelete: 'cascade' }),
    tier: fareTierEnum('tier').notNull(),
    name: text('name').notNull(),
    priceCents: integer('price_cents').notNull(),
    carryOnKg: integer('carry_on_kg').notNull().default(7),
    checkedBagCount: integer('checked_bag_count').notNull().default(0),
    checkedBagKg: integer('checked_bag_kg').notNull().default(23),
    changeFeeCents: integer('change_fee_cents').notNull().default(7500),
    refundPercent: integer('refund_percent').notNull().default(0),
    seatSelectionIncluded: boolean('seat_selection_included').notNull().default(false),
    seatsAllocated: integer('seats_allocated').notNull().default(20),
    description: text('description').notNull(),
  },
  (t) => [uniqueIndex('idx_fares_flight_tier').on(t.flightId, t.tier)],
);

export const seats = pgTable(
  'seats',
  {
    id: serial('id').primaryKey(),
    flightId: integer('flight_id')
      .notNull()
      .references(() => flights.id, { onDelete: 'cascade' }),
    seatNumber: text('seat_number').notNull(),
    rowNum: integer('row_num').notNull(),
    colLetter: text('col_letter').notNull(),
    cabin: seatCabinEnum('cabin').notNull(),
    seatType: seatTypeEnum('seat_type').notNull().default('standard'),
    priceCents: integer('price_cents').notNull().default(0),
    status: seatStatusEnum('status').notNull().default('available'),
    restrictedReason: text('restricted_reason'),
  },
  (t) => [
    uniqueIndex('idx_seats_flight_number').on(t.flightId, t.seatNumber),
    index('idx_seats_flight_status').on(t.flightId, t.status),
  ],
);

export const bookings = pgTable(
  'bookings',
  {
    id: serial('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    flightId: integer('flight_id')
      .notNull()
      .references(() => flights.id),
    fareId: integer('fare_id')
      .notNull()
      .references(() => fares.id),
    status: bookingStatusEnum('status').notNull().default('draft'),
    baseAmountCents: integer('base_amount_cents').notNull().default(0),
    seatAmountCents: integer('seat_amount_cents').notNull().default(0),
    taxAmountCents: integer('tax_amount_cents').notNull().default(0),
    totalAmountCents: integer('total_amount_cents').notNull().default(0),
    currency: text('currency').notNull().default('USD'),
    holdExpiresAt: timestamp('hold_expires_at', { withTimezone: true }),
    idempotencyKey: text('idempotency_key').unique(),
    contactEmail: text('contact_email').notNull(),
    contactPhone: text('contact_phone'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_bookings_user').on(t.userId),
    index('idx_bookings_flight').on(t.flightId),
    index('idx_bookings_status').on(t.status),
  ],
);

export const seatHolds = pgTable(
  'seat_holds',
  {
    id: serial('id').primaryKey(),
    flightId: integer('flight_id')
      .notNull()
      .references(() => flights.id, { onDelete: 'cascade' }),
    seatId: integer('seat_id')
      .notNull()
      .references(() => seats.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    bookingId: integer('booking_id').references(() => bookings.id, {
      onDelete: 'set null',
    }),
    holdToken: text('hold_token').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('idx_seat_holds_flight_seat').on(t.flightId, t.seatId),
    index('idx_seat_holds_expires').on(t.expiresAt),
  ],
);

export const passengers = pgTable(
  'passengers',
  {
    id: serial('id').primaryKey(),
    bookingId: integer('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    seatId: integer('seat_id').references(() => seats.id),
    seatNumber: text('seat_number'),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    dateOfBirth: text('date_of_birth').notNull(),
    passportLast4: text('passport_last4'),
    nationality: text('nationality').notNull().default('US'),
    specialRequest: text('special_request'),
  },
  (t) => [index('idx_passengers_booking').on(t.bookingId)],
);

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    bookingId: integer('booking_id')
      .notNull()
      .references(() => bookings.id),
    provider: text('provider').notNull().default('mock'),
    providerPaymentId: text('provider_payment_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    status: paymentStatusEnum('status').notNull().default('pending'),
    cardBrand: text('card_brand'),
    cardLast4: text('card_last4'),
    failureReason: text('failure_reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_payments_booking').on(t.bookingId)],
);

export const cancellations = pgTable(
  'cancellations',
  {
    id: serial('id').primaryKey(),
    bookingId: integer('booking_id')
      .notNull()
      .references(() => bookings.id),
    requestedBy: integer('requested_by')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    changeType: cancellationTypeEnum('change_type').notNull().default('cancellation'),
    originalAmountCents: integer('original_amount_cents').notNull(),
    feeCents: integer('fee_cents').notNull().default(0),
    refundAmountCents: integer('refund_amount_cents').notNull().default(0),
    newFlightId: integer('new_flight_id').references(() => flights.id),
    status: cancellationStatusEnum('status').notNull().default('processed'),
    refundReference: text('refund_reference'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_cancellations_booking').on(t.bookingId)],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id),
    actorEmail: text('actor_email').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>(),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_audit_entity').on(t.entityType, t.entityId),
    index('idx_audit_created').on(t.createdAt),
  ],
);

export const routesRelations = relations(routes, ({ one, many }) => ({
  originAirport: one(airports, {
    fields: [routes.originAirportId],
    references: [airports.id],
    relationName: 'origin',
  }),
  destinationAirport: one(airports, {
    fields: [routes.destinationAirportId],
    references: [airports.id],
    relationName: 'destination',
  }),
  flights: many(flights),
}));

export const flightsRelations = relations(flights, ({ one, many }) => ({
  route: one(routes, { fields: [flights.routeId], references: [routes.id] }),
  aircraft: one(aircraft, { fields: [flights.aircraftId], references: [aircraft.id] }),
  fares: many(fares),
  seats: many(seats),
  bookings: many(bookings),
}));

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  user: one(users, { fields: [bookings.userId], references: [users.id] }),
  flight: one(flights, { fields: [bookings.flightId], references: [flights.id] }),
  fare: one(fares, { fields: [bookings.fareId], references: [fares.id] }),
  passengers: many(passengers),
  payments: many(payments),
  cancellations: many(cancellations),
}));
