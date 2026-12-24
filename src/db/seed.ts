import 'dotenv/config';
import { eq, and } from 'drizzle-orm';
import { db, pool } from './index.ts';
import {
  airports,
  aircraft,
  auditEvents,
  bookings,
  cancellations,
  fares,
  flights,
  passengers,
  payments,
  routes,
  seats,
  users,
  type SeatMapConfig,
} from './schema.ts';
import { buildSeatSpecs } from '../server/seat-generator.ts';
import { calculateBookingTotals } from '../server/domain.ts';

function addDays(base: Date, days: number, hour: number, minute = 0): Date {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(hour, minute, 0, 0);
  return d;
}

const AIRPORTS_SEED = [
  { code: 'SFO', name: 'San Francisco International', city: 'San Francisco', country: 'United States', timezone: 'America/Los_Angeles', terminalCount: 4 },
  { code: 'JFK', name: 'John F. Kennedy International', city: 'New York', country: 'United States', timezone: 'America/New_York', terminalCount: 6 },
  { code: 'LHR', name: 'London Heathrow Airport', city: 'London', country: 'United Kingdom', timezone: 'Europe/London', terminalCount: 4 },
  { code: 'ZRH', name: 'Zurich Airport', city: 'Zurich', country: 'Switzerland', timezone: 'Europe/Zurich', terminalCount: 2 },
  { code: 'HND', name: 'Tokyo Haneda Airport', city: 'Tokyo', country: 'Japan', timezone: 'Asia/Tokyo', terminalCount: 3 },
  { code: 'SIN', name: 'Singapore Changi Airport', city: 'Singapore', country: 'Singapore', timezone: 'Asia/Singapore', terminalCount: 4 },
  { code: 'CDG', name: 'Paris Charles de Gaulle', city: 'Paris', country: 'France', timezone: 'Europe/Paris', terminalCount: 3 },
  { code: 'DXB', name: 'Dubai International Airport', city: 'Dubai', country: 'United Arab Emirates', timezone: 'Asia/Dubai', terminalCount: 3 },
];

const WIDEBODY_CONFIG: SeatMapConfig = {
  businessCols: ['A', 'C', 'D', 'F'],
  economyCols: ['A', 'B', 'C', 'D', 'E', 'F'],
  exitRows: [9],
  extraLegroomRows: [4, 5],
  restrictedSeats: ['1F', '13A', '13F'],
  extraLegroomPriceCents: 6500,
  windowAislePriceCents: 2500,
  businessSeatPriceCents: 0,
};

const NARROWBODY_CONFIG: SeatMapConfig = {
  businessCols: ['A', 'C', 'D', 'F'],
  economyCols: ['A', 'B', 'C', 'D', 'E', 'F'],
  exitRows: [8],
  extraLegroomRows: [4],
  restrictedSeats: ['12F'],
  extraLegroomPriceCents: 4500,
  windowAislePriceCents: 1900,
  businessSeatPriceCents: 0,
};

const AIRCRAFT_SEED = [
  { code: 'B789-01', model: 'Boeing 787-9 Dreamliner', manufacturer: 'Boeing', totalSeats: 72, businessRows: 3, economyRows: 10, seatMapConfig: WIDEBODY_CONFIG },
  { code: 'A359-02', model: 'Airbus A350-900', manufacturer: 'Airbus', totalSeats: 72, businessRows: 3, economyRows: 10, seatMapConfig: WIDEBODY_CONFIG },
  { code: 'A321-03', model: 'Airbus A321neo LR', manufacturer: 'Airbus', totalSeats: 60, businessRows: 3, economyRows: 8, seatMapConfig: NARROWBODY_CONFIG },
];

const ROUTES_SEED = [
  { origin: 'SFO', dest: 'HND', distanceKm: 8290, durationMin: 660, basePriceCents: 74000, flightNo: 'MA104', ac: 'B789-01', stops: 0, depHour: 11, depMin: 20, gate: 'G92' },
  { origin: 'SFO', dest: 'LHR', distanceKm: 8618, durationMin: 615, basePriceCents: 69000, flightNo: 'MA208', ac: 'A359-02', stops: 0, depHour: 16, depMin: 45, gate: 'G98' },
  { origin: 'SFO', dest: 'ZRH', distanceKm: 9380, durationMin: 690, basePriceCents: 78500, flightNo: 'MA312', ac: 'B789-01', stops: 0, depHour: 18, depMin: 10, gate: 'A11' },
  { origin: 'SFO', dest: 'SIN', distanceKm: 13593, durationMin: 1015, basePriceCents: 89000, flightNo: 'MA401', ac: 'A359-02', stops: 0, depHour: 22, depMin: 30, gate: 'G101' },
  { origin: 'JFK', dest: 'LHR', distanceKm: 5555, durationMin: 430, basePriceCents: 52000, flightNo: 'MA118', ac: 'A321-03', stops: 0, depHour: 19, depMin: 15, gate: 'B24' },
  { origin: 'JFK', dest: 'ZRH', distanceKm: 6320, durationMin: 485, basePriceCents: 59000, flightNo: 'MA318', ac: 'B789-01', stops: 0, depHour: 20, depMin: 40, gate: 'B28' },
  { origin: 'LHR', dest: 'SIN', distanceKm: 10885, durationMin: 790, basePriceCents: 81500, flightNo: 'MA502', ac: 'A359-02', stops: 0, depHour: 10, depMin: 55, gate: 'T3-14' },
  { origin: 'LHR', dest: 'HND', distanceKm: 9590, durationMin: 815, basePriceCents: 86000, flightNo: 'MA516', ac: 'B789-01', stops: 1, stopover: 'DXB', depHour: 13, depMin: 5, gate: 'T3-21' },
  { origin: 'ZRH', dest: 'SIN', distanceKm: 10290, durationMin: 745, basePriceCents: 77500, flightNo: 'MA608', ac: 'A359-02', stops: 0, depHour: 21, depMin: 50, gate: 'E42' },
  { origin: 'SIN', dest: 'HND', distanceKm: 5312, durationMin: 410, basePriceCents: 44500, flightNo: 'MA714', ac: 'A321-03', stops: 0, depHour: 8, depMin: 35, gate: 'C18' },
  { origin: 'CDG', dest: 'JFK', distanceKm: 5837, durationMin: 505, basePriceCents: 54500, flightNo: 'MA224', ac: 'A321-03', stops: 0, depHour: 14, depMin: 0, gate: '2E-K31' },
  { origin: 'SFO', dest: 'JFK', distanceKm: 4152, durationMin: 335, basePriceCents: 28900, flightNo: 'MA019', ac: 'A321-03', stops: 0, depHour: 7, depMin: 45, gate: 'D08' },
];

export async function seedDatabase() {
  console.log('Seeding Meridian Air PostgreSQL database...');

  // 1. Seed Airports
  for (const ap of AIRPORTS_SEED) {
    await db
      .insert(airports)
      .values(ap)
      .onConflictDoUpdate({
        target: airports.code,
        set: { name: ap.name, city: ap.city, country: ap.country, timezone: ap.timezone, terminalCount: ap.terminalCount },
      });
  }
  const allAirports = await db.select().from(airports);
  const airportByCode = new Map(allAirports.map((a) => [a.code, a]));

  // 2. Seed Aircraft
  for (const ac of AIRCRAFT_SEED) {
    await db
      .insert(aircraft)
      .values(ac)
      .onConflictDoUpdate({
        target: aircraft.code,
        set: { model: ac.model, totalSeats: ac.totalSeats, seatMapConfig: ac.seatMapConfig },
      });
  }
  const allAircraft = await db.select().from(aircraft);
  const aircraftByCode = new Map(allAircraft.map((a) => [a.code, a]));

  // 3. Seed Users (no hardcoded passwords — Google Auth / self-registration handles credentials)
  const sampleUsers = [
    { uid: 'seed-staff-clara', email: 'clara.bennett@meridianair.example', fullName: 'Clara Bennett', phone: '+1-415-555-0142', role: 'staff' as const },
    { uid: 'seed-traveler-elena', email: 'elena.rodriguez@example.com', fullName: 'Elena Rodriguez', phone: '+1-415-555-0189', role: 'traveler' as const },
    { uid: 'seed-traveler-kenji', email: 'kenji.takahashi@example.com', fullName: 'Kenji Takahashi', phone: '+81-3-5555-0194', role: 'traveler' as const },
  ];
  for (const u of sampleUsers) {
    await db
      .insert(users)
      .values({ ...u, isActive: true })
      .onConflictDoNothing();
  }
  const [staffUser] = await db.select().from(users).where(eq(users.email, 'clara.bennett@meridianair.example'));
  const [travelerUser] = await db.select().from(users).where(eq(users.email, 'elena.rodriguez@example.com'));

  // 4. Seed Routes & Flights (upcoming 14 days + 1 past flight for history)
  const now = new Date();
  const routeMap = new Map<string, number>();

  for (const r of ROUTES_SEED) {
    const origin = airportByCode.get(r.origin)!;
    const dest = airportByCode.get(r.dest)!;
    const existingRoutes = await db
      .select()
      .from(routes)
      .where(and(eq(routes.originAirportId, origin.id), eq(routes.destinationAirportId, dest.id)));
    let routeId: number;
    if (existingRoutes.length > 0) {
      routeId = existingRoutes[0]!.id;
    } else {
      const [inserted] = await db
        .insert(routes)
        .values({
          originAirportId: origin.id,
          destinationAirportId: dest.id,
          distanceKm: r.distanceKm,
          defaultDurationMin: r.durationMin,
          isActive: true,
        })
        .returning();
      routeId = inserted!.id;
    }
    routeMap.set(`${r.origin}-${r.dest}`, routeId);

    const ac = aircraftByCode.get(r.ac)!;
    const dayOffsets = [2, 5, 9];

    for (let i = 0; i < dayOffsets.length; i++) {
      const offset = dayOffsets[i]!;
      const dep = addDays(now, offset, r.depHour + (i === 1 ? 2 : 0), r.depMin);
      const arr = new Date(dep.getTime() + r.durationMin * 60 * 1000);
      const flightNo = i === 0 ? r.flightNo : `${r.flightNo.slice(0, 2)}${Number(r.flightNo.slice(2)) + i}`;

      const existingFlight = await db
        .select()
        .from(flights)
        .where(and(eq(flights.flightNumber, flightNo), eq(flights.departureTime, dep)));
      if (existingFlight.length > 0) continue;

      const priceVariance = i * 4500;
      const basePriceCents = r.basePriceCents + priceVariance;

      const [flightRow] = await db
        .insert(flights)
        .values({
          flightNumber: flightNo,
          routeId,
          aircraftId: ac.id,
          departureTime: dep,
          arrivalTime: arr,
          status: i === 2 && r.origin === 'SFO' && r.dest === 'LHR' ? 'delayed' : 'scheduled',
          stops: r.stops,
          stopoverAirport: 'stopover' in r ? r.stopover : null,
          basePriceCents,
          gate: r.gate,
          createdBy: staffUser?.id ?? null,
        })
        .returning();

      const flightId = flightRow!.id;

      // Seed 4 fare tiers
      await db.insert(fares).values([
        {
          flightId,
          tier: 'basic',
          name: 'Economy Light',
          priceCents: basePriceCents,
          carryOnKg: 7,
          checkedBagCount: 0,
          checkedBagKg: 0,
          changeFeeCents: 15000,
          refundPercent: 0,
          seatSelectionIncluded: false,
          seatsAllocated: 20,
          description: 'Essential carry-on fare with lowest price. Paid seat selection and no checked bag.',
        },
        {
          flightId,
          tier: 'standard',
          name: 'Economy Classic',
          priceCents: basePriceCents + 12000,
          carryOnKg: 10,
          checkedBagCount: 1,
          checkedBagKg: 23,
          changeFeeCents: 7500,
          refundPercent: 50,
          seatSelectionIncluded: true,
          seatsAllocated: 24,
          description: 'Includes 1 checked bag (23 kg), standard seat selection, and 50% refund eligibility.',
        },
        {
          flightId,
          tier: 'flex',
          name: 'Economy Flex',
          priceCents: basePriceCents + 26000,
          carryOnKg: 12,
          checkedBagCount: 2,
          checkedBagKg: 23,
          changeFeeCents: 0,
          refundPercent: 100,
          seatSelectionIncluded: true,
          seatsAllocated: 16,
          description: 'Full flexibility with free date changes, 100% refundable ticket, and priority boarding.',
        },
        {
          flightId,
          tier: 'business',
          name: 'Business Suite',
          priceCents: basePriceCents * 2 + 45000,
          carryOnKg: 16,
          checkedBagCount: 2,
          checkedBagKg: 32,
          changeFeeCents: 0,
          refundPercent: 100,
          seatSelectionIncluded: true,
          seatsAllocated: 12,
          description: 'Lie-flat private suite, lounge access, fine dining service, and complimentary seat selection.',
        },
      ]);

      // Pre-occupy deterministic seats for realism
      const preOccupied = new Set(['2A', '2D', '4B', '5C', '5D', '6A', '6F', '7B', '7C', '10E']);
      const seatSpecs = buildSeatSpecs(ac.businessRows, ac.economyRows, ac.seatMapConfig, preOccupied);
      await db.insert(seats).values(seatSpecs.map((s) => ({ ...s, flightId })));
    }
  }

  // 5. Seed one completed past flight + sample bookings for dashboard realism
  const existingBookings = await db.select().from(bookings);
  if (existingBookings.length === 0 && travelerUser) {
    const sfoJfkRouteId = routeMap.get('SFO-JFK');
    const a321 = aircraftByCode.get('A321-03')!;
    if (sfoJfkRouteId) {
      const pastDep = addDays(now, -12, 8, 30);
      const pastArr = new Date(pastDep.getTime() + 335 * 60 * 1000);
      const [pastFlight] = await db
        .insert(flights)
        .values({
          flightNumber: 'MA018',
          routeId: sfoJfkRouteId,
          aircraftId: a321.id,
          departureTime: pastDep,
          arrivalTime: pastArr,
          status: 'completed',
          stops: 0,
          basePriceCents: 31000,
          gate: 'D12',
          createdBy: staffUser?.id ?? null,
        })
        .returning();

      const [pastFare] = await db
        .insert(fares)
        .values({
          flightId: pastFlight!.id,
          tier: 'standard',
          name: 'Economy Classic',
          priceCents: 43000,
          carryOnKg: 10,
          checkedBagCount: 1,
          checkedBagKg: 23,
          changeFeeCents: 7500,
          refundPercent: 50,
          seatSelectionIncluded: true,
          seatsAllocated: 24,
          description: 'Includes 1 checked bag (23 kg) and standard seat selection.',
        })
        .returning();

      const pastSeats = buildSeatSpecs(a321.businessRows, a321.economyRows, a321.seatMapConfig, new Set(['6A']));
      const insertedSeats = await db
        .insert(seats)
        .values(pastSeats.map((s) => ({ ...s, flightId: pastFlight!.id })))
        .returning();
      const seat6A = insertedSeats.find((s) => s.seatNumber === '6A');

      const totals = calculateBookingTotals(pastFare!.priceCents, [seat6A?.priceCents ?? 0]);
      const [pastBooking] = await db
        .insert(bookings)
        .values({
          reference: 'MA4P9K',
          userId: travelerUser.id,
          flightId: pastFlight!.id,
          fareId: pastFare!.id,
          status: 'confirmed',
          baseAmountCents: totals.baseAmountCents,
          seatAmountCents: totals.seatAmountCents,
          taxAmountCents: totals.taxAmountCents,
          totalAmountCents: totals.totalAmountCents,
          currency: 'USD',
          contactEmail: travelerUser.email,
          contactPhone: travelerUser.phone,
        })
        .returning();

      await db.insert(passengers).values({
        bookingId: pastBooking!.id,
        seatId: seat6A?.id ?? null,
        seatNumber: '6A',
        firstName: 'Elena',
        lastName: 'Rodriguez',
        dateOfBirth: '1991-06-14',
        passportLast4: '8421',
        nationality: 'US',
      });

      await db.insert(payments).values({
        bookingId: pastBooking!.id,
        provider: 'mock',
        providerPaymentId: 'mock_pi_seed_completed_01',
        idempotencyKey: 'seed-idem-completed-01',
        amountCents: totals.totalAmountCents,
        currency: 'USD',
        status: 'succeeded',
        cardBrand: 'Visa',
        cardLast4: '4242',
        metadata: { mode: 'sandbox', seeded: true },
      });
    }

    // Seed one upcoming confirmed booking & one cancelled/refunded booking for admin metrics
    const upcomingFlights = await db.select().from(flights);
    const futureFlight = upcomingFlights.find((f) => f.status === 'scheduled' && f.flightNumber === 'MA104');
    if (futureFlight) {
      const flightFares = await db.select().from(fares).where(eq(fares.flightId, futureFlight.id));
      const flexFare = flightFares.find((f) => f.tier === 'flex') ?? flightFares[0]!;
      const flightSeats = await db.select().from(seats).where(eq(seats.flightId, futureFlight.id));
      const seat4A = flightSeats.find((s) => s.seatNumber === '4A' && s.status === 'available');
      const seat8C = flightSeats.find((s) => s.seatNumber === '8C' && s.status === 'available');

      if (seat4A) {
        const totals = calculateBookingTotals(flexFare.priceCents, [seat4A.priceCents]);
        const [b1] = await db
          .insert(bookings)
          .values({
            reference: 'MA8R2T',
            userId: travelerUser.id,
            flightId: futureFlight.id,
            fareId: flexFare.id,
            status: 'confirmed',
            baseAmountCents: totals.baseAmountCents,
            seatAmountCents: totals.seatAmountCents,
            taxAmountCents: totals.taxAmountCents,
            totalAmountCents: totals.totalAmountCents,
            currency: 'USD',
            contactEmail: travelerUser.email,
            contactPhone: travelerUser.phone,
          })
          .returning();
        await db.update(seats).set({ status: 'occupied' }).where(eq(seats.id, seat4A.id));
        await db.insert(passengers).values({
          bookingId: b1!.id,
          seatId: seat4A.id,
          seatNumber: seat4A.seatNumber,
          firstName: 'Elena',
          lastName: 'Rodriguez',
          dateOfBirth: '1991-06-14',
          passportLast4: '8421',
          nationality: 'US',
        });
        await db.insert(payments).values({
          bookingId: b1!.id,
          provider: 'mock',
          providerPaymentId: 'mock_pi_seed_upcoming_02',
          idempotencyKey: 'seed-idem-upcoming-02',
          amountCents: totals.totalAmountCents,
          currency: 'USD',
          status: 'succeeded',
          cardBrand: 'Mastercard',
          cardLast4: '5511',
          metadata: { mode: 'sandbox', seeded: true },
        });
      }

      if (seat8C) {
        const basicFare = flightFares.find((f) => f.tier === 'standard') ?? flexFare;
        const totals = calculateBookingTotals(basicFare.priceCents, [seat8C.priceCents]);
        const [b2] = await db
          .insert(bookings)
          .values({
            reference: 'MA3V7N',
            userId: travelerUser.id,
            flightId: futureFlight.id,
            fareId: basicFare.id,
            status: 'refunded',
            baseAmountCents: totals.baseAmountCents,
            seatAmountCents: totals.seatAmountCents,
            taxAmountCents: totals.taxAmountCents,
            totalAmountCents: totals.totalAmountCents,
            currency: 'USD',
            contactEmail: travelerUser.email,
          })
          .returning();
        await db.insert(passengers).values({
          bookingId: b2!.id,
          seatId: seat8C.id,
          seatNumber: seat8C.seatNumber,
          firstName: 'Kenji',
          lastName: 'Takahashi',
          dateOfBirth: '1988-11-03',
          passportLast4: '3109',
          nationality: 'JP',
        });
        await db.insert(payments).values({
          bookingId: b2!.id,
          provider: 'mock',
          providerPaymentId: 'mock_pi_seed_refunded_03',
          idempotencyKey: 'seed-idem-refunded-03',
          amountCents: totals.totalAmountCents,
          currency: 'USD',
          status: 'refunded',
          cardBrand: 'Visa',
          cardLast4: '4242',
          metadata: { mode: 'sandbox', seeded: true },
        });
        const refundAmt = Math.round(totals.totalAmountCents * 0.5);
        await db.insert(cancellations).values({
          bookingId: b2!.id,
          requestedBy: travelerUser.id,
          reason: 'Schedule conflict with client summit.',
          changeType: 'cancellation',
          originalAmountCents: totals.totalAmountCents,
          feeCents: totals.totalAmountCents - refundAmt,
          refundAmountCents: refundAmt,
          status: 'processed',
          refundReference: 'mock_re_seed003',
        });
      }
    }

    await db.insert(auditEvents).values([
      {
        actorUserId: staffUser?.id ?? null,
        actorEmail: staffUser?.email ?? 'system@meridianair.example',
        action: 'flight.seed',
        entityType: 'flight',
        entityId: 'fleet-initial',
        details: { note: 'Seeded initial Meridian Air routes, schedules, fares, and seat maps.' },
      },
      {
        actorUserId: travelerUser.id,
        actorEmail: travelerUser.email,
        action: 'booking.confirm',
        entityType: 'booking',
        entityId: 'MA8R2T',
        details: { flightNumber: 'MA104', seat: '4A', provider: 'mock' },
      },
    ]);
  }

  console.log('Seed completed successfully.');
}

// Run when executed directly via `tsx src/db/seed.ts`
const isDirectRun = process.argv[1]?.includes('seed.ts');
if (isDirectRun) {
  seedDatabase()
    .then(() => pool.end())
    .catch((err) => {
      console.error('Seed failed:', err);
      pool.end().finally(() => process.exit(1));
    });
}
