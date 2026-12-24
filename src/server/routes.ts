import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { and, desc, eq, gte, inArray, lt, lte, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  aircraft,
  airports,
  auditEvents,
  bookings,
  cancellations,
  fares,
  flights,
  passengers,
  payments,
  routes,
  seatHolds,
  seats,
  users,
} from '../db/schema.ts';
import {
  getEmailAdapter,
  getIntegrationStatus,
  getPaymentAdapter,
  getStorageAdapter,
} from './adapters.ts';
import {
  calculateBookingTotals,
  calculateCancellationOutcome,
  getSeatHoldMinutes,
} from './domain.ts';
import {
  type AuthRequest,
  logAuditEvent,
  optionalAuth,
  requireAuth,
  requireRole,
} from './middleware.ts';
import { buildSeatSpecs } from './seat-generator.ts';
import {
  generateBookingReference,
  generateOpaqueToken,
  hashPassword,
  sanitizeUser,
  sha256Hex,
  signSessionToken,
  verifyPassword,
} from './security.ts';
import { AUDIO_SCRIPTS, generateProjectAudio } from './audio.ts';

export const apiRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.', code: 'RATE_LIMITED' },
});

const mutationLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 45,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded. Please pause briefly and retry.', code: 'RATE_LIMITED' },
});

function handleZodError(res: Response, parsed: z.ZodSafeParseError<unknown>) {
  res.status(400).json({
    error: 'Validation failed',
    code: 'VALIDATION_ERROR',
    message: parsed.error.issues[0]?.message || 'Invalid request data.',
    details: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  });
}

function parseIntId(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function purgeExpiredHolds(flightId?: number) {
  const now = new Date();
  if (flightId) {
    await db
      .delete(seatHolds)
      .where(and(eq(seatHolds.flightId, flightId), lte(seatHolds.expiresAt, now)));
  } else {
    await db.delete(seatHolds).where(lte(seatHolds.expiresAt, now));
  }
}

async function hydrateFlight(flightId: number) {
  const [flight] = await db.select().from(flights).where(eq(flights.id, flightId));
  if (!flight) return null;
  const [route] = await db.select().from(routes).where(eq(routes.id, flight.routeId));
  const [ac] = await db.select().from(aircraft).where(eq(aircraft.id, flight.aircraftId));
  const allAirports = await db.select().from(airports);
  const airportById = new Map(allAirports.map((a) => [a.id, a]));
  const flightFares = await db.select().from(fares).where(eq(fares.flightId, flightId));
  const flightSeats = await db.select().from(seats).where(eq(seats.flightId, flightId));
  const activeHolds = await db
    .select()
    .from(seatHolds)
    .where(and(eq(seatHolds.flightId, flightId), gte(seatHolds.expiresAt, new Date())));

  const heldSeatIds = new Set(activeHolds.map((h) => h.seatId));
  const availableSeats = flightSeats.filter(
    (s) => s.status === 'available' && !heldSeatIds.has(s.id),
  ).length;
  const durationMinutes = Math.round(
    (new Date(flight.arrivalTime).getTime() - new Date(flight.departureTime).getTime()) / 60000,
  );
  const sortedFares = [...flightFares].sort((a, b) => a.priceCents - b.priceCents);

  return {
    id: flight.id,
    flightNumber: flight.flightNumber,
    routeId: flight.routeId,
    aircraftId: flight.aircraftId,
    departureTime: flight.departureTime,
    arrivalTime: flight.arrivalTime,
    durationMinutes,
    status: flight.status,
    stops: flight.stops,
    stopoverAirport: flight.stopoverAirport,
    basePriceCents: flight.basePriceCents,
    lowestPriceCents: sortedFares[0]?.priceCents ?? flight.basePriceCents,
    gate: flight.gate,
    availableSeats,
    totalSeats: flightSeats.length,
    origin: route ? airportById.get(route.originAirportId) ?? null : null,
    destination: route ? airportById.get(route.destinationAirportId) ?? null : null,
    distanceKm: route?.distanceKm ?? 0,
    aircraft: ac
      ? {
          id: ac.id,
          code: ac.code,
          model: ac.model,
          manufacturer: ac.manufacturer,
          totalSeats: ac.totalSeats,
          businessRows: ac.businessRows,
          economyRows: ac.economyRows,
          seatMapConfig: ac.seatMapConfig,
        }
      : null,
    fares: sortedFares,
  };
}

async function hydrateBooking(bookingId: number) {
  const [bk] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!bk) return null;
  const [flightData, fareRows, paxRows, payRows, cancelRows] = await Promise.all([
    hydrateFlight(bk.flightId),
    db.select().from(fares).where(eq(fares.id, bk.fareId)),
    db.select().from(passengers).where(eq(passengers.bookingId, bk.id)),
    db.select().from(payments).where(eq(payments.bookingId, bk.id)).orderBy(desc(payments.createdAt)),
    db
      .select()
      .from(cancellations)
      .where(eq(cancellations.bookingId, bk.id))
      .orderBy(desc(cancellations.createdAt)),
  ]);

  return {
    ...bk,
    flight: flightData,
    fare: fareRows[0] ?? null,
    passengers: paxRows,
    payments: payRows,
    cancellations: cancelRows,
  };
}

// ============================================================
// System Health & AI Audio Project Guide
// ============================================================
apiRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'meridian-air-api',
    version: 'v1',
    timestamp: new Date().toISOString(),
    integrations: getIntegrationStatus(),
  });
});

const audioGuideSchema = z.object({
  mode: z.enum(['overview', 'architecture', 'podcast']).default('overview'),
  voice: z.enum(['Kore', 'Puck', 'Charon', 'Zephyr']).default('Kore'),
});

apiRouter.get('/audio-overview/scripts', (_req, res) => {
  res.json({
    data: Object.entries(AUDIO_SCRIPTS).map(([id, value]) => ({
      id,
      label: value.label,
      subtitle: value.subtitle,
      sections: value.sections,
    })),
  });
});

apiRouter.post('/audio-overview', mutationLimiter, async (req, res) => {
  const parsed = audioGuideSchema.safeParse(req.body ?? {});
  if (!parsed.success) return handleZodError(res, parsed);

  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({
      error: 'Audio generation requires GEMINI_API_KEY to be configured in Settings → Secrets.',
      code: 'MISSING_API_KEY',
    });
    return;
  }

  try {
    const result = await generateProjectAudio(parsed.data.mode, parsed.data.voice);
    res.json({ data: result });
  } catch (err: unknown) {
    console.error('Audio overview generation failed:', err);
    const status = (err as { status?: number })?.status;
    if (status === 403 || status === 400) {
      res.status(status).json({
        error: 'The speech service could not authenticate this request. Please check your GEMINI_API_KEY in Settings → Secrets.',
        code: 'API_KEY_INVALID',
      });
      return;
    }
    if (status === 429) {
      res.status(429).json({
        error: 'Speech generation quota reached. Please wait briefly or select a billing-enabled API key in Settings → Secrets.',
        code: 'RESOURCE_EXHAUSTED',
      });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to generate audio explanation right now.',
      code: 'AUDIO_GENERATION_FAILED',
    });
  }
});

// ============================================================
// Authentication Routes (Email/Password + Reset + Profile)
// ============================================================
const registerSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  fullName: z.string().trim().min(2, 'Enter your full name.').max(100),
  phone: z.string().trim().max(30).optional(),
});

apiRouter.post('/auth/register', authLimiter, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);

  const normalizedEmail = parsed.data.email.toLowerCase();
  try {
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, normalizedEmail));
    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.', code: 'EMAIL_EXISTS' });
      return;
    }

    const uid = `local-${generateOpaqueToken(12)}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        fullName: parsed.data.fullName,
        phone: parsed.data.phone ?? null,
        passwordHash: hashPassword(parsed.data.password),
        role: 'traveler',
        isActive: true,
      })
      .returning();

    const token = signSessionToken({ uid: created!.uid, email: created!.email, role: created!.role });
    await logAuditEvent({
      actorEmail: created!.email,
      action: 'auth.register',
      entityType: 'user',
      entityId: created!.id,
      details: { role: created!.role },
      ipAddress: req.ip,
    });

    res.status(201).json({ token, user: sanitizeUser(created!) });
  } catch (err) {
    console.error('Register failed:', err);
    res.status(500).json({ error: 'Unable to create account right now.', code: 'INTERNAL_ERROR' });
  }
});

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
});

apiRouter.post('/auth/login', authLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);

  const normalizedEmail = parsed.data.email.toLowerCase();
  try {
    const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail));
    if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.', code: 'INVALID_CREDENTIALS' });
      return;
    }
    if (!user.isActive) {
      res.status(403).json({ error: 'This account has been deactivated.', code: 'ACCOUNT_DISABLED' });
      return;
    }

    const token = signSessionToken({ uid: user.uid, email: user.email, role: user.role });
    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    console.error('Login failed:', err);
    res.status(500).json({ error: 'Unable to sign in right now.', code: 'INTERNAL_ERROR' });
  }
});

const resetRequestSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
});

apiRouter.post('/auth/password-reset/request', authLimiter, async (req, res) => {
  const parsed = resetRequestSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);

  const normalizedEmail = parsed.data.email.toLowerCase();
  try {
    const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail));
    let sandboxResetToken: string | undefined;

    if (user && user.isActive) {
      const rawToken = generateOpaqueToken(16);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
      await db
        .update(users)
        .set({
          passwordResetTokenHash: sha256Hex(rawToken),
          passwordResetExpiresAt: expiresAt,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));

      await getEmailAdapter().send({
        to: user.email,
        subject: 'Meridian Air password reset instructions',
        bodyText: `Use this reset code within 30 minutes: ${rawToken}`,
        tag: 'password_reset',
      });

      if (process.env['NODE_ENV'] !== 'production') {
        sandboxResetToken = rawToken;
      }
    }

    res.json({
      message: 'If an account matches that email, password reset instructions have been prepared.',
      emailProviderMode: 'sandbox',
      ...(sandboxResetToken ? { sandboxResetToken } : {}),
    });
  } catch (err) {
    console.error('Reset request failed:', err);
    res.status(500).json({ error: 'Unable to process reset request.', code: 'INTERNAL_ERROR' });
  }
});

const resetConfirmSchema = z.object({
  token: z.string().trim().min(10, 'Enter a valid reset code.'),
  newPassword: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

apiRouter.post('/auth/password-reset/confirm', authLimiter, async (req, res) => {
  const parsed = resetConfirmSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);

  try {
    const tokenHash = sha256Hex(parsed.data.token);
    const [user] = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.passwordResetTokenHash, tokenHash),
          gte(users.passwordResetExpiresAt, new Date()),
        ),
      );
    if (!user) {
      res.status(400).json({ error: 'Invalid or expired reset code.', code: 'INVALID_RESET_TOKEN' });
      return;
    }

    await db
      .update(users)
      .set({
        passwordHash: hashPassword(parsed.data.newPassword),
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    res.json({ message: 'Your password has been updated. You can now sign in.' });
  } catch (err) {
    console.error('Reset confirm failed:', err);
    res.status(500).json({ error: 'Unable to reset password.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
});

apiRouter.patch('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);
  try {
    const [updated] = await db
      .update(users)
      .set({
        ...(parsed.data.fullName !== undefined ? { fullName: parsed.data.fullName } : {}),
        ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, req.authUser!.id))
      .returning();
    res.json({ user: sanitizeUser(updated!) });
  } catch (err) {
    console.error('Profile update failed:', err);
    res.status(500).json({ error: 'Failed to update profile.', code: 'INTERNAL_ERROR' });
  }
});

// ============================================================
// Public Catalog: Airports, Aircraft, Routes, Flight Search
// ============================================================
apiRouter.get('/airports', async (_req, res) => {
  try {
    const list = await db.select().from(airports);
    res.json({ data: list.sort((a, b) => a.city.localeCompare(b.city)) });
  } catch (err) {
    console.error('Airports fetch failed:', err);
    res.status(500).json({ error: 'Unable to load airports.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/aircraft', async (_req, res) => {
  try {
    const list = await db.select().from(aircraft);
    res.json({ data: list });
  } catch (err) {
    console.error('Aircraft fetch failed:', err);
    res.status(500).json({ error: 'Unable to load aircraft.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/routes', async (_req, res) => {
  try {
    const [routeRows, airportRows] = await Promise.all([
      db.select().from(routes),
      db.select().from(airports),
    ]);
    const apMap = new Map(airportRows.map((a) => [a.id, a]));
    const data = routeRows.map((r) => ({
      ...r,
      origin: apMap.get(r.originAirportId) ?? null,
      destination: apMap.get(r.destinationAirportId) ?? null,
    }));
    res.json({ data });
  } catch (err) {
    console.error('Routes fetch failed:', err);
    res.status(500).json({ error: 'Unable to load routes.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/flights', async (req, res) => {
  try {
    await purgeExpiredHolds();

    const originCode = typeof req.query['origin'] === 'string' ? req.query['origin'].trim().toUpperCase() : '';
    const destCode = typeof req.query['destination'] === 'string' ? req.query['destination'].trim().toUpperCase() : '';
    const dateStr = typeof req.query['date'] === 'string' ? req.query['date'].trim() : '';
    const maxPrice = req.query['maxPrice'] ? Number(req.query['maxPrice']) : undefined;
    const stopsFilter = req.query['stops'] !== undefined && req.query['stops'] !== '' ? Number(req.query['stops']) : undefined;
    const maxDuration = req.query['maxDuration'] ? Number(req.query['maxDuration']) : undefined;
    const timeOfDay = typeof req.query['timeOfDay'] === 'string' ? req.query['timeOfDay'] : '';
    const sort = typeof req.query['sort'] === 'string' ? req.query['sort'] : 'departure_asc';
    const page = Math.max(1, Number(req.query['page'] || 1) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query['limit'] || 20) || 20));

    const [allFlights, allRoutes, allAirports, allAircraft, allFares, allSeats, activeHolds] = await Promise.all([
      db.select().from(flights),
      db.select().from(routes),
      db.select().from(airports),
      db.select().from(aircraft),
      db.select().from(fares),
      db.select({ id: seats.id, flightId: seats.flightId, status: seats.status }).from(seats),
      db.select({ flightId: seatHolds.flightId, seatId: seatHolds.seatId }).from(seatHolds).where(gte(seatHolds.expiresAt, new Date())),
    ]);

    const apById = new Map(allAirports.map((a) => [a.id, a]));
    const routeById = new Map(allRoutes.map((r) => [r.id, r]));
    const acById = new Map(allAircraft.map((a) => [a.id, a]));
    const faresByFlight = new Map<number, typeof allFares>();
    for (const f of allFares) {
      const arr = faresByFlight.get(f.flightId) ?? [];
      arr.push(f);
      faresByFlight.set(f.flightId, arr);
    }

    const heldByFlight = new Map<number, Set<number>>();
    for (const h of activeHolds) {
      const set = heldByFlight.get(h.flightId) ?? new Set<number>();
      set.add(h.seatId);
      heldByFlight.set(h.flightId, set);
    }

    const availSeatsByFlight = new Map<number, number>();
    const totalSeatsByFlight = new Map<number, number>();
    for (const s of allSeats) {
      totalSeatsByFlight.set(s.flightId, (totalSeatsByFlight.get(s.flightId) ?? 0) + 1);
      const heldSet = heldByFlight.get(s.flightId);
      if (s.status === 'available' && (!heldSet || !heldSet.has(s.id))) {
        availSeatsByFlight.set(s.flightId, (availSeatsByFlight.get(s.flightId) ?? 0) + 1);
      }
    }

    let results = allFlights
      .filter((f) => f.status !== 'cancelled' && f.status !== 'completed')
      .map((f) => {
        const route = routeById.get(f.routeId);
        const origin = route ? apById.get(route.originAirportId) ?? null : null;
        const destination = route ? apById.get(route.destinationAirportId) ?? null : null;
        const ac = acById.get(f.aircraftId) ?? null;
        const flightFares = (faresByFlight.get(f.id) ?? []).sort((a, b) => a.priceCents - b.priceCents);
        const dep = new Date(f.departureTime);
        const arr = new Date(f.arrivalTime);
        const durationMinutes = Math.round((arr.getTime() - dep.getTime()) / 60000);
        return {
          id: f.id,
          flightNumber: f.flightNumber,
          routeId: f.routeId,
          departureTime: f.departureTime,
          arrivalTime: f.arrivalTime,
          durationMinutes,
          status: f.status,
          stops: f.stops,
          stopoverAirport: f.stopoverAirport,
          gate: f.gate,
          basePriceCents: f.basePriceCents,
          lowestPriceCents: flightFares[0]?.priceCents ?? f.basePriceCents,
          availableSeats: availSeatsByFlight.get(f.id) ?? 0,
          totalSeats: totalSeatsByFlight.get(f.id) ?? 0,
          origin,
          destination,
          distanceKm: route?.distanceKm ?? 0,
          aircraft: ac ? { code: ac.code, model: ac.model, manufacturer: ac.manufacturer } : null,
          fares: flightFares,
        };
      });

    if (originCode) results = results.filter((f) => f.origin?.code === originCode);
    if (destCode) results = results.filter((f) => f.destination?.code === destCode);
    if (dateStr) {
      results = results.filter((f) => new Date(f.departureTime).toISOString().slice(0, 10) === dateStr);
    }
    if (maxPrice !== undefined && Number.isFinite(maxPrice)) {
      results = results.filter((f) => f.lowestPriceCents <= maxPrice);
    }
    if (stopsFilter !== undefined && Number.isFinite(stopsFilter)) {
      results = results.filter((f) => f.stops <= stopsFilter);
    }
    if (maxDuration !== undefined && Number.isFinite(maxDuration)) {
      results = results.filter((f) => f.durationMinutes <= maxDuration);
    }
    if (timeOfDay) {
      results = results.filter((f) => {
        const hour = new Date(f.departureTime).getUTCHours();
        if (timeOfDay === 'morning') return hour >= 5 && hour < 12;
        if (timeOfDay === 'afternoon') return hour >= 12 && hour < 17;
        if (timeOfDay === 'evening') return hour >= 17 && hour < 21;
        if (timeOfDay === 'night') return hour >= 21 || hour < 5;
        return true;
      });
    }

    if (sort === 'price_asc') results.sort((a, b) => a.lowestPriceCents - b.lowestPriceCents);
    else if (sort === 'price_desc') results.sort((a, b) => b.lowestPriceCents - a.lowestPriceCents);
    else if (sort === 'duration_asc') results.sort((a, b) => a.durationMinutes - b.durationMinutes);
    else results.sort((a, b) => new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime());

    const total = results.length;
    const offset = (page - 1) * limit;
    const data = results.slice(offset, offset + limit);

    res.json({
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    console.error('Flight search failed:', err);
    res.status(500).json({ error: 'Unable to search flights right now.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/flights/:id', async (req, res) => {
  const flightId = parseIntId(req.params['id']);
  if (!flightId) {
    res.status(400).json({ error: 'Invalid flight ID.', code: 'INVALID_ID' });
    return;
  }
  try {
    await purgeExpiredHolds(flightId);
    const data = await hydrateFlight(flightId);
    if (!data) {
      res.status(404).json({ error: 'Flight not found.', code: 'NOT_FOUND' });
      return;
    }

    // Fetch alternate flights on the same route for easy rebooking/changes
    const alternatesRaw = await db
      .select({ id: flights.id, flightNumber: flights.flightNumber, departureTime: flights.departureTime, arrivalTime: flights.arrivalTime, status: flights.status, basePriceCents: flights.basePriceCents })
      .from(flights)
      .where(
        and(
          eq(flights.routeId, data.routeId),
          ne(flights.id, flightId),
          eq(flights.status, 'scheduled'),
        ),
      );

    res.json({ data: { ...data, alternateFlights: alternatesRaw } });
  } catch (err) {
    console.error('Flight detail failed:', err);
    res.status(500).json({ error: 'Unable to load flight details.', code: 'INTERNAL_ERROR' });
  }
});

// ============================================================
// Seat Map & Expiring Seat Holds
// ============================================================
apiRouter.get('/flights/:id/seats', optionalAuth, async (req: AuthRequest, res) => {
  const flightId = parseIntId(req.params['id']);
  if (!flightId) {
    res.status(400).json({ error: 'Invalid flight ID.', code: 'INVALID_ID' });
    return;
  }
  try {
    await purgeExpiredHolds(flightId);
    const [flight] = await db.select().from(flights).where(eq(flights.id, flightId));
    if (!flight) {
      res.status(404).json({ error: 'Flight not found.', code: 'NOT_FOUND' });
      return;
    }
    const [ac] = await db.select().from(aircraft).where(eq(aircraft.id, flight.aircraftId));
    const flightSeats = await db.select().from(seats).where(eq(seats.flightId, flightId));
    const activeHolds = await db
      .select()
      .from(seatHolds)
      .where(and(eq(seatHolds.flightId, flightId), gte(seatHolds.expiresAt, new Date())));

    const holdBySeatId = new Map(activeHolds.map((h) => [h.seatId, h]));
    const callerId = req.authUser?.id;

    const mappedSeats = flightSeats
      .sort((a, b) => a.rowNum - b.rowNum || a.colLetter.localeCompare(b.colLetter))
      .map((s) => {
        const hold = holdBySeatId.get(s.id);
        let effectiveStatus: 'available' | 'occupied' | 'restricted' | 'held_by_me' | 'held_by_other' =
          s.status;
        if (s.status === 'available' && hold) {
          effectiveStatus = callerId && hold.userId === callerId ? 'held_by_me' : 'held_by_other';
        }
        return {
          id: s.id,
          seatNumber: s.seatNumber,
          rowNum: s.rowNum,
          colLetter: s.colLetter,
          cabin: s.cabin,
          seatType: s.seatType,
          priceCents: s.priceCents,
          status: s.status,
          effectiveStatus,
          restrictedReason: s.restrictedReason,
          holdExpiresAt: hold ? hold.expiresAt : null,
          holdToken: callerId && hold && hold.userId === callerId ? hold.holdToken : null,
        };
      });

    res.json({
      flightId,
      holdMinutes: getSeatHoldMinutes(),
      layout: ac
        ? {
            model: ac.model,
            businessRows: ac.businessRows,
            economyRows: ac.economyRows,
            businessCols: ac.seatMapConfig.businessCols,
            economyCols: ac.seatMapConfig.economyCols,
            exitRows: ac.seatMapConfig.exitRows,
          }
        : null,
      seats: mappedSeats,
    });
  } catch (err) {
    console.error('Seat map fetch failed:', err);
    res.status(500).json({ error: 'Unable to load seat map.', code: 'INTERNAL_ERROR' });
  }
});

const holdSeatsSchema = z.object({
  seatIds: z.array(z.number().int().positive()).min(1, 'Select at least one seat.').max(6, 'Maximum 6 seats per hold.'),
});

apiRouter.post('/flights/:id/holds', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const flightId = parseIntId(req.params['id']);
  if (!flightId) {
    res.status(400).json({ error: 'Invalid flight ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = holdSeatsSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);

  const uniqueSeatIds = [...new Set(parsed.data.seatIds)];
  const userId = req.authUser!.id;
  const holdMinutes = getSeatHoldMinutes();
  const expiresAt = new Date(Date.now() + holdMinutes * 60 * 1000);
  const holdToken = `hold_${generateOpaqueToken(12)}`;

  try {
    const result = await db.transaction(async (tx) => {
      const [flight] = await tx.select().from(flights).where(eq(flights.id, flightId));
      if (!flight || flight.status === 'cancelled' || flight.status === 'completed') {
        return { kind: 'error' as const, status: 400, error: 'Flight is unavailable for seat selection.' };
      }

      // Remove expired holds for this flight
      await tx
        .delete(seatHolds)
        .where(and(eq(seatHolds.flightId, flightId), lte(seatHolds.expiresAt, new Date())));

      // Release this user's previous uncommitted holds on this flight so they can switch seats freely
      await tx
        .delete(seatHolds)
        .where(and(eq(seatHolds.flightId, flightId), eq(seatHolds.userId, userId), sql`${seatHolds.bookingId} IS NULL`));

      const targetSeats = await tx
        .select()
        .from(seats)
        .where(and(eq(seats.flightId, flightId), inArray(seats.id, uniqueSeatIds)));

      if (targetSeats.length !== uniqueSeatIds.length) {
        return { kind: 'error' as const, status: 404, error: 'One or more selected seats do not exist on this flight.' };
      }

      const unavailable = targetSeats.filter((s) => s.status !== 'available');
      if (unavailable.length > 0) {
        return {
          kind: 'error' as const,
          status: 409,
          error: `Seat ${unavailable.map((s) => s.seatNumber).join(', ')} is already occupied or restricted.`,
        };
      }

      const existingHolds = await tx
        .select()
        .from(seatHolds)
        .where(
          and(
            eq(seatHolds.flightId, flightId),
            inArray(seatHolds.seatId, uniqueSeatIds),
            gte(seatHolds.expiresAt, new Date()),
          ),
        );

      const conflicts = existingHolds.filter((h) => h.userId !== userId);
      if (conflicts.length > 0) {
        return {
          kind: 'error' as const,
          status: 409,
          error: 'One or more selected seats are temporarily held by another traveler.',
        };
      }

      for (const s of targetSeats) {
        await tx
          .insert(seatHolds)
          .values({
            flightId,
            seatId: s.id,
            userId,
            holdToken,
            expiresAt,
          })
          .onConflictDoUpdate({
            target: [seatHolds.flightId, seatHolds.seatId],
            set: { userId, holdToken, expiresAt },
            where: or(eq(seatHolds.userId, userId), lte(seatHolds.expiresAt, new Date())),
          });
      }

      return {
        kind: 'ok' as const,
        holdToken,
        expiresAt,
        heldSeats: targetSeats.map((s) => ({
          id: s.id,
          seatNumber: s.seatNumber,
          cabin: s.cabin,
          seatType: s.seatType,
          priceCents: s.priceCents,
        })),
      };
    });

    if (result.kind === 'error') {
      res.status(result.status).json({ error: result.error, code: result.status === 409 ? 'SEAT_CONFLICT' : 'HOLD_FAILED' });
      return;
    }

    res.status(201).json({
      holdToken: result.holdToken,
      expiresAt: result.expiresAt,
      holdMinutes,
      seats: result.heldSeats,
    });
  } catch (err) {
    console.error('Seat hold failed:', err);
    res.status(409).json({
      error: 'Could not hold selected seats due to a concurrent reservation. Please refresh and retry.',
      code: 'SEAT_CONFLICT',
    });
  }
});

apiRouter.delete('/flights/:id/holds', requireAuth, async (req: AuthRequest, res) => {
  const flightId = parseIntId(req.params['id']);
  if (!flightId) {
    res.status(400).json({ error: 'Invalid flight ID.', code: 'INVALID_ID' });
    return;
  }
  try {
    await db
      .delete(seatHolds)
      .where(and(eq(seatHolds.flightId, flightId), eq(seatHolds.userId, req.authUser!.id)));
    res.json({ released: true });
  } catch (err) {
    console.error('Release hold failed:', err);
    res.status(500).json({ error: 'Unable to release seat holds.', code: 'INTERNAL_ERROR' });
  }
});

// ============================================================
// Traveler Bookings, Idempotent Payment & Cancellation
// ============================================================
const passengerSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required.').max(60),
  lastName: z.string().trim().min(1, 'Last name is required.').max(60),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format.'),
  passportLast4: z.string().trim().regex(/^[A-Za-z0-9]{0,4}$/, 'Enter up to last 4 passport characters only.').optional().nullable(),
  nationality: z.string().trim().min(2).max(40).default('US'),
  seatId: z.number().int().positive().nullable().optional(),
  specialRequest: z.string().trim().max(120).nullable().optional(),
});

const createBookingSchema = z.object({
  flightId: z.number().int().positive(),
  fareId: z.number().int().positive(),
  holdToken: z.string().optional(),
  idempotencyKey: z.string().trim().min(6).max(100).optional(),
  contactEmail: z.string().trim().email('Enter a valid contact email.'),
  contactPhone: z.string().trim().max(30).optional().nullable(),
  passengers: z.array(passengerSchema).min(1, 'Add at least one passenger.').max(6),
});

apiRouter.post('/bookings', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const parsed = createBookingSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);

  const user = req.authUser!;
  const input = parsed.data;

  try {
    // Idempotency replay check for booking creation
    if (input.idempotencyKey) {
      const [existing] = await db
        .select()
        .from(bookings)
        .where(and(eq(bookings.idempotencyKey, input.idempotencyKey), eq(bookings.userId, user.id)));
      if (existing) {
        const hydrated = await hydrateBooking(existing.id);
        res.status(200).json({ data: hydrated, idempotentReplay: true });
        return;
      }
    }

    const result = await db.transaction(async (tx) => {
      await tx
        .delete(seatHolds)
        .where(and(eq(seatHolds.flightId, input.flightId), lte(seatHolds.expiresAt, new Date())));

      const [flight] = await tx.select().from(flights).where(eq(flights.id, input.flightId));
      if (!flight || flight.status === 'cancelled' || flight.status === 'completed') {
        return { kind: 'error' as const, status: 400, error: 'Selected flight is not open for booking.' };
      }

      const [fare] = await tx
        .select()
        .from(fares)
        .where(and(eq(fares.id, input.fareId), eq(fares.flightId, input.flightId)));
      if (!fare) {
        return { kind: 'error' as const, status: 400, error: 'Selected fare does not belong to this flight.' };
      }

      const holdExpiresAt = new Date(Date.now() + getSeatHoldMinutes() * 60 * 1000);
      const seatIds = input.passengers.map((p) => p.seatId).filter((id): id is number => Boolean(id));
      const seatMap = new Map<number, typeof seats.$inferSelect>();

      if (seatIds.length > 0) {
        if (new Set(seatIds).size !== seatIds.length) {
          return { kind: 'error' as const, status: 400, error: 'Each passenger must have a unique seat.' };
        }
        const selectedSeats = await tx
          .select()
          .from(seats)
          .where(and(eq(seats.flightId, input.flightId), inArray(seats.id, seatIds)));

        if (selectedSeats.length !== seatIds.length) {
          return { kind: 'error' as const, status: 400, error: 'Invalid seat selection.' };
        }

        const activeHolds = await tx
          .select()
          .from(seatHolds)
          .where(
            and(
              eq(seatHolds.flightId, input.flightId),
              inArray(seatHolds.seatId, seatIds),
              gte(seatHolds.expiresAt, new Date()),
            ),
          );
        const holdBySeat = new Map(activeHolds.map((h) => [h.seatId, h]));

        for (const s of selectedSeats) {
          if (s.status !== 'available') {
            return { kind: 'error' as const, status: 409, error: `Seat ${s.seatNumber} is no longer available.` };
          }
          const h = holdBySeat.get(s.id);
          if (h && h.userId !== user.id) {
            return { kind: 'error' as const, status: 409, error: `Seat ${s.seatNumber} is held by another traveler.` };
          }
          seatMap.set(s.id, s);
        }
      }

      // Calculate authoritative price on the server (never trust client price)
      const seatPrices = input.passengers.map((p) => {
        if (!p.seatId) return 0;
        const s = seatMap.get(p.seatId);
        if (!s) return 0;
        // Standard seats are included with Classic/Flex/Business fares; extra legroom/exit always charge
        if (fare.seatSelectionIncluded && (s.seatType === 'window' || s.seatType === 'aisle' || s.seatType === 'standard' || s.seatType === 'middle')) {
          return 0;
        }
        return s.priceCents;
      });
      const totals = calculateBookingTotals(fare.priceCents, seatPrices);

      let reference = generateBookingReference();
      const existingRef = await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.reference, reference));
      if (existingRef.length > 0) reference = generateBookingReference();

      const [bk] = await tx
        .insert(bookings)
        .values({
          reference,
          userId: user.id,
          flightId: flight.id,
          fareId: fare.id,
          status: seatIds.length > 0 ? 'seat_held' : 'draft',
          baseAmountCents: totals.baseAmountCents,
          seatAmountCents: totals.seatAmountCents,
          taxAmountCents: totals.taxAmountCents,
          totalAmountCents: totals.totalAmountCents,
          currency: 'USD',
          holdExpiresAt: seatIds.length > 0 ? holdExpiresAt : null,
          idempotencyKey: input.idempotencyKey ?? null,
          contactEmail: input.contactEmail,
          contactPhone: input.contactPhone ?? null,
        })
        .returning();

      for (const p of input.passengers) {
        const s = p.seatId ? seatMap.get(p.seatId) : undefined;
        await tx.insert(passengers).values({
          bookingId: bk!.id,
          seatId: s?.id ?? null,
          seatNumber: s?.seatNumber ?? null,
          firstName: p.firstName,
          lastName: p.lastName,
          dateOfBirth: p.dateOfBirth,
          passportLast4: p.passportLast4 ? p.passportLast4.slice(-4).toUpperCase() : null,
          nationality: p.nationality,
          specialRequest: p.specialRequest ?? null,
        });
      }

      // Attach or create holds tied to this booking
      const holdTok = input.holdToken || `hold_${generateOpaqueToken(12)}`;
      for (const s of seatMap.values()) {
        await tx
          .insert(seatHolds)
          .values({
            flightId: flight.id,
            seatId: s.id,
            userId: user.id,
            bookingId: bk!.id,
            holdToken: holdTok,
            expiresAt: holdExpiresAt,
          })
          .onConflictDoUpdate({
            target: [seatHolds.flightId, seatHolds.seatId],
            set: { userId: user.id, bookingId: bk!.id, holdToken: holdTok, expiresAt: holdExpiresAt },
            where: or(eq(seatHolds.userId, user.id), lte(seatHolds.expiresAt, new Date())),
          });
      }

      return { kind: 'ok' as const, bookingId: bk!.id };
    });

    if (result.kind === 'error') {
      res.status(result.status).json({ error: result.error, code: result.status === 409 ? 'SEAT_CONFLICT' : 'BOOKING_ERROR' });
      return;
    }

    const hydrated = await hydrateBooking(result.bookingId);
    res.status(201).json({ data: hydrated });
  } catch (err) {
    console.error('Create booking failed:', err);
    res.status(500).json({ error: 'Unable to create booking right now.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/bookings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(eq(bookings.userId, req.authUser!.id))
      .orderBy(desc(bookings.createdAt));

    const data = (await Promise.all(rows.map((r) => hydrateBooking(r.id)))).filter(Boolean);
    res.json({ data });
  } catch (err) {
    console.error('List bookings failed:', err);
    res.status(500).json({ error: 'Unable to load bookings.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/bookings/:id', requireAuth, async (req: AuthRequest, res) => {
  const bookingId = parseIntId(req.params['id']);
  if (!bookingId) {
    res.status(400).json({ error: 'Invalid booking ID.', code: 'INVALID_ID' });
    return;
  }
  try {
    const bk = await hydrateBooking(bookingId);
    if (!bk) {
      res.status(404).json({ error: 'Booking not found.', code: 'NOT_FOUND' });
      return;
    }
    const isPrivileged = req.authUser!.role === 'staff' || req.authUser!.role === 'admin';
    if (bk.userId !== req.authUser!.id && !isPrivileged) {
      res.status(403).json({ error: 'Forbidden', code: 'FORBIDDEN' });
      return;
    }
    res.json({ data: bk });
  } catch (err) {
    console.error('Get booking failed:', err);
    res.status(500).json({ error: 'Unable to load booking.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/bookings/:id/ticket', requireAuth, async (req: AuthRequest, res) => {
  const bookingId = parseIntId(req.params['id']);
  if (!bookingId) {
    res.status(400).json({ error: 'Invalid booking ID.', code: 'INVALID_ID' });
    return;
  }
  try {
    const bk = await hydrateBooking(bookingId);
    if (!bk) {
      res.status(404).json({ error: 'Booking not found.', code: 'NOT_FOUND' });
      return;
    }
    const isPrivileged = req.authUser!.role === 'staff' || req.authUser!.role === 'admin';
    if (bk.userId !== req.authUser!.id && !isPrivileged) {
      res.status(403).json({ error: 'Forbidden', code: 'FORBIDDEN' });
      return;
    }
    res.json({
      data: {
        booking: bk,
        storage: getStorageAdapter().getTicketDownloadInfo(bk.reference),
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error('Ticket fetch failed:', err);
    res.status(500).json({ error: 'Unable to generate e-ticket.', code: 'INTERNAL_ERROR' });
  }
});

const payBookingSchema = z.object({
  idempotencyKey: z.string().trim().min(6, 'Idempotency key is required.').max(120),
  cardBrand: z.string().trim().max(30).default('Visa'),
  cardLast4: z.string().trim().regex(/^\d{4}$/, 'Provide last 4 digits only (never raw card numbers).').default('4242'),
  simulateOutcome: z.enum(['succeed', 'fail']).default('succeed'),
});

apiRouter.post('/bookings/:id/pay', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const bookingId = parseIntId(req.params['id']);
  if (!bookingId) {
    res.status(400).json({ error: 'Invalid booking ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = payBookingSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);

  const user = req.authUser!;
  const payInput = parsed.data;
  const adapter = getPaymentAdapter();

  try {
    // 1. Idempotency replay protection (safe retry without double charge or duplicate confirmation)
    const [existingPayment] = await db
      .select()
      .from(payments)
      .where(eq(payments.idempotencyKey, payInput.idempotencyKey));

    if (existingPayment) {
      if (existingPayment.bookingId !== bookingId) {
        res.status(409).json({ error: 'Idempotency key already used for a different booking.', code: 'IDEMPOTENCY_CONFLICT' });
        return;
      }
      const hydrated = await hydrateBooking(bookingId);
      if (hydrated && hydrated.userId !== user.id) {
        res.status(403).json({ error: 'Forbidden', code: 'FORBIDDEN' });
        return;
      }
      res.status(existingPayment.status === 'succeeded' ? 200 : 402).json({
        data: hydrated,
        payment: existingPayment,
        idempotentReplay: true,
        providerMode: 'sandbox',
      });
      return;
    }

    const result = await db.transaction(async (tx) => {
      await tx.delete(seatHolds).where(lte(seatHolds.expiresAt, new Date()));

      const [bk] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
      if (!bk) return { kind: 'error' as const, status: 404, error: 'Booking not found.' };
      if (bk.userId !== user.id) return { kind: 'error' as const, status: 403, error: 'Forbidden.' };
      if (bk.status === 'confirmed') {
        return { kind: 'already_confirmed' as const, bookingId: bk.id };
      }
      if (bk.status === 'cancelled' || bk.status === 'refunded') {
        return { kind: 'error' as const, status: 400, error: 'This booking has already been cancelled.' };
      }

      const [flight] = await tx.select().from(flights).where(eq(flights.id, bk.flightId));
      if (!flight || flight.status === 'cancelled' || flight.status === 'completed') {
        return { kind: 'error' as const, status: 409, error: 'This flight is no longer available for confirmation.' };
      }

      const paxRows = await tx.select().from(passengers).where(eq(passengers.bookingId, bk.id));
      const seatIds = paxRows.map((p) => p.seatId).filter((id): id is number => Boolean(id));

      // Authoritative server-side seat availability check
      if (seatIds.length > 0) {
        const seatRows = await tx.select().from(seats).where(inArray(seats.id, seatIds));
        const holdRows = await tx
          .select()
          .from(seatHolds)
          .where(and(eq(seatHolds.flightId, bk.flightId), inArray(seatHolds.seatId, seatIds)));
        const holdBySeat = new Map(holdRows.map((h) => [h.seatId, h]));

        for (const s of seatRows) {
          if (s.status !== 'available') {
            return {
              kind: 'error' as const,
              status: 409,
              error: `Seat ${s.seatNumber} was already confirmed by another traveler. Please select a new seat.`,
            };
          }
          const h = holdBySeat.get(s.id);
          if (h && h.userId !== user.id && new Date(h.expiresAt).getTime() > Date.now()) {
            return {
              kind: 'error' as const,
              status: 409,
              error: `Seat ${s.seatNumber} is currently held by another traveler.`,
            };
          }
        }
      }

      // Execute sandbox payment provider charge (never stores raw card PAN or CVV)
      const chargeResult = await adapter.charge({
        amountCents: bk.totalAmountCents,
        currency: bk.currency,
        idempotencyKey: payInput.idempotencyKey,
        bookingReference: bk.reference,
        simulateOutcome: payInput.simulateOutcome,
        cardBrand: payInput.cardBrand,
        cardLast4: payInput.cardLast4,
      });

      const [paymentRow] = await tx
        .insert(payments)
        .values({
          bookingId: bk.id,
          provider: chargeResult.provider,
          providerPaymentId: chargeResult.providerPaymentId,
          idempotencyKey: payInput.idempotencyKey,
          amountCents: bk.totalAmountCents,
          currency: bk.currency,
          status: chargeResult.status,
          cardBrand: chargeResult.cardBrand,
          cardLast4: chargeResult.cardLast4,
          failureReason: chargeResult.failureReason ?? null,
          metadata: { mode: chargeResult.mode, simulated: true },
        })
        .returning();

      if (chargeResult.status === 'failed') {
        await tx
          .update(bookings)
          .set({ status: 'payment_pending', updatedAt: new Date() })
          .where(eq(bookings.id, bk.id));
        return { kind: 'payment_failed' as const, payment: paymentRow!, error: chargeResult.failureReason || 'Payment declined.' };
      }

      // Atomic conditional update to occupy seats so two concurrent payments can NEVER claim the same seat
      if (seatIds.length > 0) {
        const updatedSeats = await tx
          .update(seats)
          .set({ status: 'occupied' })
          .where(and(inArray(seats.id, seatIds), eq(seats.status, 'available')))
          .returning({ id: seats.id });

        if (updatedSeats.length !== seatIds.length) {
          throw new Error('CONCURRENT_SEAT_CLAIM');
        }

        await tx
          .delete(seatHolds)
          .where(and(eq(seatHolds.flightId, bk.flightId), inArray(seatHolds.seatId, seatIds)));
      }

      await tx
        .update(bookings)
        .set({ status: 'confirmed', holdExpiresAt: null, updatedAt: new Date() })
        .where(eq(bookings.id, bk.id));

      return { kind: 'confirmed' as const, payment: paymentRow!, booking: bk };
    });

    if (result.kind === 'error') {
      res.status(result.status).json({ error: result.error, code: result.status === 409 ? 'SEAT_CONFLICT' : 'PAYMENT_ERROR' });
      return;
    }

    if (result.kind === 'already_confirmed') {
      const hydrated = await hydrateBooking(result.bookingId);
      res.status(200).json({ data: hydrated, alreadyConfirmed: true, providerMode: 'sandbox' });
      return;
    }

    if (result.kind === 'payment_failed') {
      const hydrated = await hydrateBooking(bookingId);
      res.status(402).json({
        error: result.error,
        code: 'PAYMENT_DECLINED',
        data: hydrated,
        payment: result.payment,
        providerMode: 'sandbox',
      });
      return;
    }

    await getEmailAdapter().send({
      to: result.booking.contactEmail,
      subject: `Meridian Air e-ticket confirmed (${result.booking.reference})`,
      bodyText: `Your reservation ${result.booking.reference} is confirmed. Total paid: $${(result.booking.totalAmountCents / 100).toFixed(2)}.`,
      tag: 'booking_confirmation',
    });

    await logAuditEvent({
      actor: user,
      action: 'booking.confirm',
      entityType: 'booking',
      entityId: result.booking.reference,
      details: { bookingId: result.booking.id, amountCents: result.booking.totalAmountCents, provider: adapter.name },
      ipAddress: req.ip,
    });

    const hydrated = await hydrateBooking(bookingId);
    res.status(200).json({
      data: hydrated,
      payment: result.payment,
      providerMode: 'sandbox',
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'CONCURRENT_SEAT_CLAIM') {
      res.status(409).json({
        error: 'A selected seat was claimed simultaneously by another traveler. Please pick another seat.',
        code: 'SEAT_CONFLICT',
      });
      return;
    }
    console.error('Payment failed:', err);
    res.status(500).json({ error: 'Payment processing encountered an error.', code: 'INTERNAL_ERROR' });
  }
});

const cancelBookingSchema = z.object({
  reason: z.string().trim().min(3, 'Please provide a brief reason.').max(250),
  changeType: z.enum(['cancellation', 'flight_change']).default('cancellation'),
  newFlightId: z.number().int().positive().nullable().optional(),
});

apiRouter.post('/bookings/:id/cancel', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const bookingId = parseIntId(req.params['id']);
  if (!bookingId) {
    res.status(400).json({ error: 'Invalid booking ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = cancelBookingSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);

  const user = req.authUser!;
  const adapter = getPaymentAdapter();

  try {
    const result = await db.transaction(async (tx) => {
      const [bk] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
      if (!bk) return { kind: 'error' as const, status: 404, error: 'Booking not found.' };
      const isPrivileged = user.role === 'staff' || user.role === 'admin';
      if (bk.userId !== user.id && !isPrivileged) {
        return { kind: 'error' as const, status: 403, error: 'Forbidden.' };
      }
      if (bk.status === 'cancelled' || bk.status === 'refunded') {
        return { kind: 'error' as const, status: 400, error: 'This booking is already cancelled.' };
      }

      const [flight] = await tx.select().from(flights).where(eq(flights.id, bk.flightId));
      const [fare] = await tx.select().from(fares).where(eq(fares.id, bk.fareId));
      if (!flight || !fare) {
        return { kind: 'error' as const, status: 404, error: 'Associated flight or fare not found.' };
      }

      // Compute refund/credit per fare rules
      const isUnpaid = bk.status === 'draft' || bk.status === 'seat_held' || bk.status === 'payment_pending';
      const outcome = isUnpaid
        ? {
            eligible: true,
            reason: 'Unpaid reservation released with no charge.',
            feeCents: 0,
            refundAmountCents: 0,
            creditAmountCents: 0,
            outcome: 'processed' as const,
          }
        : calculateCancellationOutcome(
            bk.totalAmountCents,
            fare.refundPercent,
            fare.changeFeeCents,
            new Date(flight.departureTime),
          );

      if (!outcome.eligible) {
        return { kind: 'error' as const, status: 400, error: outcome.reason };
      }

      // Release seats & holds
      const paxRows = await tx.select().from(passengers).where(eq(passengers.bookingId, bk.id));
      const seatIds = paxRows.map((p) => p.seatId).filter((id): id is number => Boolean(id));
      if (seatIds.length > 0) {
        await tx.update(seats).set({ status: 'available' }).where(inArray(seats.id, seatIds));
        await tx.delete(seatHolds).where(and(eq(seatHolds.flightId, bk.flightId), inArray(seatHolds.seatId, seatIds)));
      }

      // Handle refund in sandbox payment adapter
      let refundReference: string | null = null;
      const [lastPayment] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.bookingId, bk.id), eq(payments.status, 'succeeded')))
        .orderBy(desc(payments.createdAt));

      if (lastPayment && outcome.refundAmountCents > 0) {
        const refRes = await adapter.refund(lastPayment.providerPaymentId, outcome.refundAmountCents);
        refundReference = refRes.refundReference;
        await tx.update(payments).set({ status: 'refunded' }).where(eq(payments.id, lastPayment.id));
      }

      const nextStatus = outcome.refundAmountCents > 0 ? 'refunded' : 'cancelled';
      await tx.update(bookings).set({ status: nextStatus, holdExpiresAt: null, updatedAt: new Date() }).where(eq(bookings.id, bk.id));

      const [cancelRecord] = await tx
        .insert(cancellations)
        .values({
          bookingId: bk.id,
          requestedBy: user.id,
          reason: parsed.data.reason,
          changeType: parsed.data.changeType,
          originalAmountCents: bk.totalAmountCents,
          feeCents: outcome.feeCents,
          refundAmountCents: outcome.refundAmountCents,
          newFlightId: parsed.data.newFlightId ?? null,
          status: outcome.outcome,
          refundReference,
        })
        .returning();

      return { kind: 'ok' as const, bk, cancelRecord: cancelRecord!, outcome };
    });

    if (result.kind === 'error') {
      res.status(result.status).json({ error: result.error, code: 'CANCELLATION_DENIED' });
      return;
    }

    await getEmailAdapter().send({
      to: result.bk.contactEmail,
      subject: `Meridian Air booking ${result.bk.reference} updated`,
      bodyText: `Cancellation recorded. Refund: $${(result.outcome.refundAmountCents / 100).toFixed(2)}. Credit: $${(result.outcome.creditAmountCents / 100).toFixed(2)}.`,
      tag: 'cancellation',
    });

    await logAuditEvent({
      actor: user,
      action: parsed.data.changeType === 'flight_change' ? 'booking.change_request' : 'booking.cancel',
      entityType: 'booking',
      entityId: result.bk.reference,
      details: {
        reason: parsed.data.reason,
        refundAmountCents: result.outcome.refundAmountCents,
        creditAmountCents: result.outcome.creditAmountCents,
      },
      ipAddress: req.ip,
    });

    const hydrated = await hydrateBooking(bookingId);
    res.json({ data: hydrated, cancellation: result.cancelRecord, outcome: result.outcome });
  } catch (err) {
    console.error('Cancel booking failed:', err);
    res.status(500).json({ error: 'Unable to process cancellation.', code: 'INTERNAL_ERROR' });
  }
});

// ============================================================
// Staff Flight Management Console (staff | admin)
// ============================================================
apiRouter.get('/staff/flights', requireAuth, requireRole('staff', 'admin'), async (_req, res) => {
  try {
    const [allFlights, allRoutes, allAirports, allAircraft, allBookings, allSeats] = await Promise.all([
      db.select().from(flights).orderBy(desc(flights.departureTime)),
      db.select().from(routes),
      db.select().from(airports),
      db.select().from(aircraft),
      db.select().from(bookings),
      db.select({ flightId: seats.flightId, status: seats.status }).from(seats),
    ]);

    const apById = new Map(allAirports.map((a) => [a.id, a]));
    const routeById = new Map(allRoutes.map((r) => [r.id, r]));
    const acById = new Map(allAircraft.map((a) => [a.id, a]));

    const data = allFlights.map((f) => {
      const route = routeById.get(f.routeId);
      const flightBookings = allBookings.filter((b) => b.flightId === f.id);
      const activeBookings = flightBookings.filter((b) => b.status === 'confirmed' || b.status === 'seat_held' || b.status === 'payment_pending');
      const flightSeats = allSeats.filter((s) => s.flightId === f.id);
      const occupiedCount = flightSeats.filter((s) => s.status === 'occupied').length;
      const restrictedCount = flightSeats.filter((s) => s.status === 'restricted').length;
      const revenueCents = flightBookings
        .filter((b) => b.status === 'confirmed')
        .reduce((sum, b) => sum + b.totalAmountCents, 0);

      return {
        ...f,
        origin: route ? apById.get(route.originAirportId) ?? null : null,
        destination: route ? apById.get(route.destinationAirportId) ?? null : null,
        aircraft: acById.get(f.aircraftId) ?? null,
        totalSeats: flightSeats.length,
        occupiedSeats: occupiedCount,
        restrictedSeats: restrictedCount,
        availableSeats: Math.max(0, flightSeats.length - occupiedCount - restrictedCount),
        activeBookingsCount: activeBookings.length,
        confirmedBookingsCount: flightBookings.filter((b) => b.status === 'confirmed').length,
        revenueCents,
      };
    });

    res.json({ data });
  } catch (err) {
    console.error('Staff flights fetch failed:', err);
    res.status(500).json({ error: 'Unable to load flights.', code: 'INTERNAL_ERROR' });
  }
});

const createFlightSchema = z.object({
  flightNumber: z.string().trim().regex(/^[A-Z]{2}\d{2,4}$/i, 'Use format like MA810.').transform((s) => s.toUpperCase()),
  routeId: z.number().int().positive(),
  aircraftId: z.number().int().positive(),
  departureTime: z.string().datetime(),
  arrivalTime: z.string().datetime(),
  stops: z.number().int().min(0).max(2).default(0),
  stopoverAirport: z.string().trim().max(10).nullable().optional(),
  basePriceCents: z.number().int().min(5000, 'Minimum fare is $50.00.').max(2000000),
  gate: z.string().trim().max(16).optional(),
});

apiRouter.post('/staff/flights', requireAuth, requireRole('staff', 'admin'), async (req: AuthRequest, res) => {
  const parsed = createFlightSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);

  const d = parsed.data;
  const dep = new Date(d.departureTime);
  const arr = new Date(d.arrivalTime);
  if (arr.getTime() <= dep.getTime() + 20 * 60 * 1000) {
    res.status(400).json({ error: 'Arrival time must be at least 20 minutes after departure time.', code: 'INVALID_SCHEDULE' });
    return;
  }

  try {
    const [route] = await db.select().from(routes).where(eq(routes.id, d.routeId));
    const [ac] = await db.select().from(aircraft).where(eq(aircraft.id, d.aircraftId));
    if (!route || !ac) {
      res.status(404).json({ error: 'Selected route or aircraft does not exist.', code: 'NOT_FOUND' });
      return;
    }

    const createdId = await db.transaction(async (tx) => {
      const [flight] = await tx
        .insert(flights)
        .values({
          flightNumber: d.flightNumber,
          routeId: d.routeId,
          aircraftId: d.aircraftId,
          departureTime: dep,
          arrivalTime: arr,
          stops: d.stops,
          stopoverAirport: d.stopoverAirport ?? null,
          basePriceCents: d.basePriceCents,
          gate: d.gate || 'TBD',
          status: 'scheduled',
          createdBy: req.authUser!.id,
        })
        .returning();

      await tx.insert(fares).values([
        {
          flightId: flight!.id,
          tier: 'basic',
          name: 'Economy Light',
          priceCents: d.basePriceCents,
          carryOnKg: 7,
          checkedBagCount: 0,
          checkedBagKg: 0,
          changeFeeCents: 15000,
          refundPercent: 0,
          seatSelectionIncluded: false,
          seatsAllocated: 20,
          description: 'Essential carry-on fare with lowest price.',
        },
        {
          flightId: flight!.id,
          tier: 'standard',
          name: 'Economy Classic',
          priceCents: d.basePriceCents + 12000,
          carryOnKg: 10,
          checkedBagCount: 1,
          checkedBagKg: 23,
          changeFeeCents: 7500,
          refundPercent: 50,
          seatSelectionIncluded: true,
          seatsAllocated: 24,
          description: 'Includes 1 checked bag (23 kg) and standard seat selection.',
        },
        {
          flightId: flight!.id,
          tier: 'flex',
          name: 'Economy Flex',
          priceCents: d.basePriceCents + 26000,
          carryOnKg: 12,
          checkedBagCount: 2,
          checkedBagKg: 23,
          changeFeeCents: 0,
          refundPercent: 100,
          seatSelectionIncluded: true,
          seatsAllocated: 16,
          description: 'Free changes, 100% refundable, priority boarding.',
        },
        {
          flightId: flight!.id,
          tier: 'business',
          name: 'Business Suite',
          priceCents: d.basePriceCents * 2 + 45000,
          carryOnKg: 16,
          checkedBagCount: 2,
          checkedBagKg: 32,
          changeFeeCents: 0,
          refundPercent: 100,
          seatSelectionIncluded: true,
          seatsAllocated: 12,
          description: 'Lie-flat private suite, lounge access, fine dining.',
        },
      ]);

      const seatSpecs = buildSeatSpecs(ac.businessRows, ac.economyRows, ac.seatMapConfig);
      await tx.insert(seats).values(seatSpecs.map((s) => ({ ...s, flightId: flight!.id })));

      return flight!.id;
    });

    await logAuditEvent({
      actor: req.authUser!,
      action: 'flight.create',
      entityType: 'flight',
      entityId: createdId,
      details: { flightNumber: d.flightNumber, routeId: d.routeId, aircraftId: d.aircraftId, basePriceCents: d.basePriceCents },
      ipAddress: req.ip,
    });

    const hydrated = await hydrateFlight(createdId);
    res.status(201).json({ data: hydrated });
  } catch (err) {
    console.error('Create flight failed:', err);
    res.status(500).json({ error: 'Unable to create flight.', code: 'INTERNAL_ERROR' });
  }
});

const updateFlightSchema = z.object({
  departureTime: z.string().datetime().optional(),
  arrivalTime: z.string().datetime().optional(),
  status: z.enum(['scheduled', 'boarding', 'delayed', 'cancelled', 'completed']).optional(),
  gate: z.string().trim().max(16).optional(),
  basePriceCents: z.number().int().min(5000).max(2000000).optional(),
});

apiRouter.patch('/staff/flights/:id', requireAuth, requireRole('staff', 'admin'), async (req: AuthRequest, res) => {
  const flightId = parseIntId(req.params['id']);
  if (!flightId) {
    res.status(400).json({ error: 'Invalid flight ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = updateFlightSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);

  try {
    const [existing] = await db.select().from(flights).where(eq(flights.id, flightId));
    if (!existing) {
      res.status(404).json({ error: 'Flight not found.', code: 'NOT_FOUND' });
      return;
    }

    const nextDep = parsed.data.departureTime ? new Date(parsed.data.departureTime) : new Date(existing.departureTime);
    const nextArr = parsed.data.arrivalTime ? new Date(parsed.data.arrivalTime) : new Date(existing.arrivalTime);
    if (nextArr.getTime() <= nextDep.getTime() + 20 * 60 * 1000) {
      res.status(400).json({ error: 'Arrival must be at least 20 minutes after departure.', code: 'INVALID_SCHEDULE' });
      return;
    }

    const activeBookings = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.flightId, flightId),
          inArray(bookings.status, ['confirmed', 'seat_held', 'payment_pending']),
        ),
      );

    const [updated] = await db
      .update(flights)
      .set({
        departureTime: nextDep,
        arrivalTime: nextArr,
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        ...(parsed.data.gate !== undefined ? { gate: parsed.data.gate } : {}),
        ...(parsed.data.basePriceCents !== undefined ? { basePriceCents: parsed.data.basePriceCents } : {}),
        updatedAt: new Date(),
      })
      .where(eq(flights.id, flightId))
      .returning();

    await logAuditEvent({
      actor: req.authUser!,
      action: parsed.data.status === 'cancelled' ? 'flight.cancel' : 'flight.update',
      entityType: 'flight',
      entityId: existing.flightNumber,
      details: { flightId, changes: parsed.data, affectedBookingsCount: activeBookings.length },
      ipAddress: req.ip,
    });

    res.json({
      data: updated,
      affectedBookingsCount: activeBookings.length,
      warning:
        activeBookings.length > 0 && (parsed.data.status === 'cancelled' || parsed.data.status === 'delayed' || parsed.data.departureTime)
          ? `${activeBookings.length} active reservation(s) are affected by this change.`
          : null,
    });
  } catch (err) {
    console.error('Update flight failed:', err);
    res.status(500).json({ error: 'Unable to update flight.', code: 'INTERNAL_ERROR' });
  }
});

const createRouteSchema = z.object({
  originAirportId: z.number().int().positive(),
  destinationAirportId: z.number().int().positive(),
  distanceKm: z.number().int().min(100).max(20000),
  defaultDurationMin: z.number().int().min(30).max(1400),
});

apiRouter.post('/staff/routes', requireAuth, requireRole('staff', 'admin'), async (req: AuthRequest, res) => {
  const parsed = createRouteSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);
  if (parsed.data.originAirportId === parsed.data.destinationAirportId) {
    res.status(400).json({ error: 'Origin and destination must differ.', code: 'INVALID_ROUTE' });
    return;
  }
  try {
    const [created] = await db.insert(routes).values(parsed.data).returning();
    await logAuditEvent({
      actor: req.authUser!,
      action: 'route.create',
      entityType: 'route',
      entityId: created!.id,
      details: parsed.data,
      ipAddress: req.ip,
    });
    res.status(201).json({ data: created });
  } catch (err) {
    console.error('Create route failed:', err);
    res.status(409).json({ error: 'Route already exists or airports are invalid.', code: 'ROUTE_EXISTS' });
  }
});

const updateSeatSchema = z.object({
  status: z.enum(['available', 'restricted']).optional(),
  priceCents: z.number().int().min(0).max(100000).optional(),
  restrictedReason: z.string().trim().max(120).nullable().optional(),
});

apiRouter.patch('/staff/seats/:seatId', requireAuth, requireRole('staff', 'admin'), async (req: AuthRequest, res) => {
  const seatId = parseIntId(req.params['seatId']);
  if (!seatId) {
    res.status(400).json({ error: 'Invalid seat ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = updateSeatSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);
  try {
    const [existing] = await db.select().from(seats).where(eq(seats.id, seatId));
    if (!existing) {
      res.status(404).json({ error: 'Seat not found.', code: 'NOT_FOUND' });
      return;
    }
    if (existing.status === 'occupied' && parsed.data.status === 'restricted') {
      res.status(409).json({ error: 'Cannot restrict an occupied seat assigned to a confirmed passenger.', code: 'SEAT_OCCUPIED' });
      return;
    }
    const [updated] = await db
      .update(seats)
      .set({
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        ...(parsed.data.priceCents !== undefined ? { priceCents: parsed.data.priceCents } : {}),
        ...(parsed.data.restrictedReason !== undefined ? { restrictedReason: parsed.data.restrictedReason } : {}),
      })
      .where(eq(seats.id, seatId))
      .returning();

    await logAuditEvent({
      actor: req.authUser!,
      action: 'seat.update',
      entityType: 'seat',
      entityId: `${existing.flightId}-${existing.seatNumber}`,
      details: parsed.data,
      ipAddress: req.ip,
    });
    res.json({ data: updated });
  } catch (err) {
    console.error('Seat update failed:', err);
    res.status(500).json({ error: 'Unable to update seat.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/staff/bookings', requireAuth, requireRole('staff', 'admin'), async (req, res) => {
  try {
    const statusFilter = typeof req.query['status'] === 'string' ? req.query['status'] : '';
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';
    const page = Math.max(1, Number(req.query['page'] || 1) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query['limit'] || 20) || 20));

    const allRows = await db.select({ id: bookings.id, status: bookings.status, reference: bookings.reference, contactEmail: bookings.contactEmail }).from(bookings).orderBy(desc(bookings.createdAt));
    const filtered = allRows.filter((b) => {
      if (statusFilter && b.status !== statusFilter) return false;
      if (q && !b.reference.toLowerCase().includes(q) && !b.contactEmail.toLowerCase().includes(q)) return false;
      return true;
    });
    const total = filtered.length;
    const slice = filtered.slice((page - 1) * limit, page * limit);
    const data = (await Promise.all(slice.map((r) => hydrateBooking(r.id)))).filter(Boolean);

    res.json({
      data,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    console.error('Staff bookings fetch failed:', err);
    res.status(500).json({ error: 'Unable to load bookings.', code: 'INTERNAL_ERROR' });
  }
});

// ============================================================
// Administrator Dashboard (admin only)
// ============================================================
apiRouter.get('/admin/metrics', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const [allUsers, allFlights, allRoutes, allBookings, allCancellations, allSeats] = await Promise.all([
      db.select({ id: users.id, role: users.role }).from(users),
      db.select({ id: flights.id, status: flights.status }).from(flights),
      db.select({ id: routes.id, isActive: routes.isActive }).from(routes),
      db.select().from(bookings),
      db.select().from(cancellations),
      db.select({ status: seats.status }).from(seats),
    ]);

    const confirmed = allBookings.filter((b) => b.status === 'confirmed');
    const grossRevenueCents = confirmed.reduce((sum, b) => sum + b.totalAmountCents, 0);
    const totalRefundedCents = allCancellations.reduce((sum, c) => sum + c.refundAmountCents, 0);
    const occupiedSeats = allSeats.filter((s) => s.status === 'occupied').length;
    const totalSellableSeats = allSeats.filter((s) => s.status !== 'restricted').length;
    const loadFactorPercent = totalSellableSeats > 0 ? Math.round((occupiedSeats / totalSellableSeats) * 1000) / 10 : 0;

    res.json({
      data: {
        usersTotal: allUsers.length,
        usersByRole: {
          traveler: allUsers.filter((u) => u.role === 'traveler').length,
          staff: allUsers.filter((u) => u.role === 'staff').length,
          admin: allUsers.filter((u) => u.role === 'admin').length,
        },
        flightsActive: allFlights.filter((f) => f.status === 'scheduled' || f.status === 'boarding' || f.status === 'delayed').length,
        flightsCancelled: allFlights.filter((f) => f.status === 'cancelled').length,
        routesActive: allRoutes.filter((r) => r.isActive).length,
        bookingsTotal: allBookings.length,
        bookingsConfirmed: confirmed.length,
        bookingsCancelledOrRefunded: allBookings.filter((b) => b.status === 'cancelled' || b.status === 'refunded').length,
        grossRevenueCents,
        totalRefundedCents,
        netRevenueCents: Math.max(0, grossRevenueCents - totalRefundedCents),
        loadFactorPercent,
        integrations: getIntegrationStatus(),
      },
    });
  } catch (err) {
    console.error('Admin metrics failed:', err);
    res.status(500).json({ error: 'Unable to load operational metrics.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/admin/users', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';
    const roleFilter = typeof req.query['role'] === 'string' ? req.query['role'] : '';
    const page = Math.max(1, Number(req.query['page'] || 1) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query['limit'] || 15) || 15));

    const rows = await db.select().from(users).orderBy(desc(users.createdAt));
    const filtered = rows
      .filter((u) => {
        if (roleFilter && u.role !== roleFilter) return false;
        if (q && !u.email.toLowerCase().includes(q) && !u.fullName.toLowerCase().includes(q)) return false;
        return true;
      })
      .map((u) => sanitizeUser(u));

    const total = filtered.length;
    res.json({
      data: filtered.slice((page - 1) * limit, page * limit),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    console.error('Admin users failed:', err);
    res.status(500).json({ error: 'Unable to load users.', code: 'INTERNAL_ERROR' });
  }
});

const updateRoleSchema = z.object({
  role: z.enum(['traveler', 'staff', 'admin']).optional(),
  isActive: z.boolean().optional(),
});

apiRouter.patch('/admin/users/:id/role', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  const targetId = parseIntId(req.params['id']);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.', code: 'INVALID_ID' });
    return;
  }
  const parsed = updateRoleSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed);

  if (targetId === req.authUser!.id && (parsed.data.role && parsed.data.role !== 'admin')) {
    res.status(400).json({ error: 'Administrators cannot remove their own admin role.', code: 'SELF_DEMOTION_BLOCKED' });
    return;
  }
  if (targetId === req.authUser!.id && parsed.data.isActive === false) {
    res.status(400).json({ error: 'Administrators cannot deactivate their own account.', code: 'SELF_LOCKOUT_BLOCKED' });
    return;
  }

  try {
    const [existing] = await db.select().from(users).where(eq(users.id, targetId));
    if (!existing) {
      res.status(404).json({ error: 'User not found.', code: 'NOT_FOUND' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({
        ...(parsed.data.role !== undefined ? { role: parsed.data.role } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, targetId))
      .returning();

    await logAuditEvent({
      actor: req.authUser!,
      action: 'user.role_change',
      entityType: 'user',
      entityId: existing.email,
      details: { previousRole: existing.role, nextRole: updated!.role, isActive: updated!.isActive },
      ipAddress: req.ip,
    });

    res.json({ data: sanitizeUser(updated!) });
  } catch (err) {
    console.error('Role update failed:', err);
    res.status(500).json({ error: 'Unable to update user role.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/admin/cancellations', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query['page'] || 1) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query['limit'] || 20) || 20));
    const [cancelRows, bookingRows] = await Promise.all([
      db.select().from(cancellations).orderBy(desc(cancellations.createdAt)),
      db.select({ id: bookings.id, reference: bookings.reference, contactEmail: bookings.contactEmail }).from(bookings),
    ]);
    const bkMap = new Map(bookingRows.map((b) => [b.id, b]));
    const enriched = cancelRows.map((c) => ({
      ...c,
      bookingReference: bkMap.get(c.bookingId)?.reference ?? '—',
      contactEmail: bkMap.get(c.bookingId)?.contactEmail ?? '—',
    }));
    const total = enriched.length;
    res.json({
      data: enriched.slice((page - 1) * limit, page * limit),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    console.error('Admin cancellations failed:', err);
    res.status(500).json({ error: 'Unable to load cancellations.', code: 'INTERNAL_ERROR' });
  }
});

apiRouter.get('/admin/audit-events', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query['page'] || 1) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query['limit'] || 25) || 25));
    const rows = await db.select().from(auditEvents).orderBy(desc(auditEvents.createdAt));
    const total = rows.length;
    res.json({
      data: rows.slice((page - 1) * limit, page * limit),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    console.error('Audit events fetch failed:', err);
    res.status(500).json({ error: 'Unable to load audit log.', code: 'INTERNAL_ERROR' });
  }
});
